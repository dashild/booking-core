import type {
  Booking,
  Prisma,
  Resource,
} from "@prisma/client";

import { prisma } from "../lib/prisma";
import { enqueueBookingNotification } from "../lib/booking-notifications";
import {
  AUDIT_EVENT_TYPES,
  writeAuditEvent,
  type AuditActorInput,
} from "./audit";
import { BookingError } from "./booking-error";
import { assertQuoteAvailability, buildBookingQuote, changeBookingTerms } from "./booking-quote";
import { deriveBookingDisplayStatus } from "./booking-status-view";
import { primaryBookingStaffId, uniqueBookingStaffIds } from "./booking-occupancy";
import { fitsSharedCapacity } from "./capacity";
import { isExclusionViolation } from "./db-errors";
import { resolveStaffService } from "./effective-service";
import { expireExpiredHolds } from "./holds";
import { loadEffectiveScheduleWindows } from "./h3-schedules";
import { lockOccupancyScopes } from "./locks";
import {
  allocateResourcesForBookingItem,
  candidateResourcesForRequirement,
  loadRequirementsForService,
  releaseResourcesForBooking,
} from "./resources";
import { dateInTimeZone, nextLocalDate } from "./time";
import { notifyWaitlistBestEffort } from "./waitlist";

export interface CalendarBookingMutationOutcome {
  booking: Booking;
  itemId?: string;
  resourceId?: string;
  previousResourceId?: string | null;
  noop: boolean;
}

export interface RescheduleCalendarBookingInput {
  bookingId: string;
  startsAt: Date;
  staffId?: string | null;
  actor: AuditActorInput;
  now?: Date;
  idempotencyKey?: string | null;
}

export interface ChangeCalendarBookingStaffInput {
  bookingId: string;
  staffId: string;
  actor: AuditActorInput;
  now?: Date;
}

export interface ResizeBookingItemInput {
  bookingId: string;
  itemId?: string | null;
  durationMinutes: number;
  actor: AuditActorInput;
  now?: Date;
}

export interface ChangeCalendarBookingResourceInput {
  bookingId: string;
  resourceId: string;
  itemId?: string | null;
  actor: AuditActorInput;
  now?: Date;
}

function itemOccupiedRange(item: {
  startsAt: Date;
  endsAt: Date;
  bufferBeforeMinutes: number;
  bufferAfterMinutes: number;
  gapMinutes: number;
}) {
  return {
    occupiedFrom: new Date(
      item.startsAt.getTime() - item.bufferBeforeMinutes * 60_000,
    ),
    allocationUntil: new Date(
      item.endsAt.getTime() + item.bufferAfterMinutes * 60_000,
    ),
    occupiedUntil: new Date(
      item.endsAt.getTime() +
        (item.bufferAfterMinutes + item.gapMinutes) * 60_000,
    ),
  };
}

async function assertResourceSchedule(
  tx: Prisma.TransactionClient,
  resourceId: string,
  timezone: string,
  from: Date,
  to: Date,
): Promise<void> {
  let date = dateInTimeZone(from, timezone);
  const lastDate = dateInTimeZone(new Date(to.getTime() - 1), timezone);
  const collected: Array<{ start: number; end: number }> = [];
  for (let guard = 0; guard < 14; guard += 1) {
    const windows = await loadEffectiveScheduleWindows(tx, {
      date,
      timezone,
      resourceId,
    });
    collected.push(
      ...windows.map((window) => ({
        start: window.start.getTime(),
        end: window.end.getTime(),
      })),
    );
    if (date >= lastDate) break;
    date = nextLocalDate(date);
  }
  if (
    !collected.some(
      (window) =>
        window.start <= from.getTime() && window.end >= to.getTime(),
    )
  ) {
    throw new BookingError(
      "El recurso no tiene horario efectivo para ese intervalo.",
      "unavailable",
    );
  }
}

async function lockBookingRowTx(
  tx: Prisma.TransactionClient,
  bookingId: string,
): Promise<void> {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "Booking" WHERE "id" = ${bookingId} FOR UPDATE
  `;
  if (rows.length === 0) {
    throw new BookingError("Reserva no encontrada.", "invalid");
  }
}

type LoadedBookingWithItems = Prisma.BookingGetPayload<{
  include: { items: true };
}>;
type LoadedBookingItem = LoadedBookingWithItems["items"][number];

async function lockBookingWithResourceCandidates(
  tx: Prisma.TransactionClient,
  input: {
    bookingId: string;
    itemId?: string | null;
    now: Date;
  },
): Promise<{
  booking: LoadedBookingWithItems;
  item: LoadedBookingItem;
  items: LoadedBookingItem[];
  staffId: string | null;
}> {
  const initial = await loadBookingWithItems(tx, input.bookingId);
  if (!initial || initial.items.length === 0) {
    throw new BookingError("Reserva no encontrada.", "invalid");
  }
  const initialStatus = deriveBookingDisplayStatus({
    commercialStatus: initial.commercialStatus,
    fulfillmentStatus: initial.fulfillmentStatus,
  });
  if (initialStatus !== "pending" && initialStatus !== "confirmed") {
    throw new BookingError(
      "Solo se pueden modificar reservas pendientes o confirmadas.",
      "unavailable",
    );
  }
  const initialActive = initial.items.filter((item) => item.fulfillment !== "cancelled");
  // A previous mutation in the same UI batch (e.g. move then resize) may
  // re-quote the booking and recreate item ids. When the booking has exactly
  // one active item the target is unambiguous; multi-item bookings still
  // require an explicit matching itemId.
  const initialItem =
    initialActive.length === 1
      ? initialActive[0]
      : input.itemId
        ? initialActive.find((item) => item.id === input.itemId)
        : undefined;
  if (!initialItem) {
    if (input.itemId) throw new BookingError("Item de reserva no encontrado.", "invalid");
    throw new BookingError(
      "Indica el item de la reserva a modificar.",
      "invalid",
    );
  }
  const initialStaffIds = uniqueBookingStaffIds(initialActive);
  const initialStaffId = initialItem.staffId ?? primaryBookingStaffId(initialActive) ?? null;
  const requirements = await loadRequirementsForService(tx, {
    serviceId: initialItem.serviceId,
    variantId: initialItem.variantId ?? null,
  });
  const candidateIds = new Set<string>();
  for (const requirement of requirements) {
    const candidates = await candidateResourcesForRequirement(tx, requirement);
    for (const candidate of candidates) candidateIds.add(candidate.id);
  }
  const activeExclusive = await tx.resourceExclusiveAllocation.findMany({
    where: { bookingId: input.bookingId, releasedAt: null },
    select: { resourceId: true },
  });
  const activeShared = await tx.resourceSharedUsage.findMany({
    where: { bookingId: input.bookingId, releasedAt: null },
    select: { resourceId: true },
  });
  for (const row of [...activeExclusive, ...activeShared]) {
    candidateIds.add(row.resourceId);
  }
  const scopes = [
    ...initialStaffIds.map((id) => ({ type: "Staff" as const, id })),
    ...(initialStaffId && !initialStaffIds.includes(initialStaffId)
      ? [{ type: "Staff" as const, id: initialStaffId }]
      : []),
    ...[...candidateIds].map((id) => ({ type: "Resource" as const, id })),
  ];
  if (scopes.length > 0) await lockOccupancyScopes(tx, scopes);
  await expireExpiredHolds(tx, input.now);
  await lockBookingRowTx(tx, input.bookingId);
  const locked = await loadBookingWithItems(tx, input.bookingId);
  if (!locked || locked.items.length === 0) {
    throw new BookingError("Reserva no encontrada.", "invalid");
  }
  const lockedStatus = deriveBookingDisplayStatus({
    commercialStatus: locked.commercialStatus,
    fulfillmentStatus: locked.fulfillmentStatus,
  });
  if (lockedStatus !== "pending" && lockedStatus !== "confirmed") {
    throw new BookingError(
      "Solo se pueden modificar reservas pendientes o confirmadas.",
      "unavailable",
    );
  }
  const activeItems = locked.items.filter((item) => item.fulfillment !== "cancelled");
  const item =
    activeItems.length === 1
      ? activeItems[0]
      : input.itemId
        ? activeItems.find((entry) => entry.id === input.itemId)
        : undefined;
  if (!item) {
    if (input.itemId) throw new BookingError("Item de reserva no encontrado.", "invalid");
    throw new BookingError(
      "Indica el item de la reserva a modificar.",
      "invalid",
    );
  }
  const staffId = item.staffId ?? primaryBookingStaffId(activeItems) ?? null;
  return { booking: locked, item, items: locked.items, staffId };
}

async function loadBookingWithItems(
  tx: Prisma.TransactionClient,
  bookingId: string,
) {
  return tx.booking.findUnique({
    where: { id: bookingId },
    include: {
      items: {
        orderBy: [{ order: "asc" }, { id: "asc" }],
      },
    },
  });
}

export async function rescheduleCalendarBooking(
  input: RescheduleCalendarBookingInput,
): Promise<CalendarBookingMutationOutcome> {
  if (Number.isNaN(input.startsAt.getTime())) {
    throw new BookingError("La nueva fecha u hora no es válida.", "invalid");
  }
  const now = input.now ?? new Date();
  const current = await prisma.booking.findUnique({
    where: { id: input.bookingId },
    select: {
      id: true,
      commercialStatus: true,
      fulfillmentStatus: true,
      items: {
        orderBy: [{ order: "asc" }, { id: "asc" }],
        select: { staffId: true, startsAt: true, fulfillment: true },
      },
    },
  });
  if (!current) throw new BookingError("Reserva no encontrada.", "invalid");
  const currentStatus = deriveBookingDisplayStatus({
    commercialStatus: current.commercialStatus,
    fulfillmentStatus: current.fulfillmentStatus,
  });
  if (currentStatus !== "pending" && currentStatus !== "confirmed") {
    throw new BookingError(
      "Solo se pueden mover reservas pendientes o confirmadas.",
      "unavailable",
    );
  }
  const currentItems = current.items.filter(
    (item) => item.fulfillment !== "cancelled",
  );
  const currentItem = currentItems[0] ?? current.items[0];
  if (!currentItem) {
    throw new BookingError("La reserva no tiene items activos.", "unavailable");
  }
  const currentStaffId =
    primaryBookingStaffId(currentItems) ?? currentItem.staffId ?? null;
  const currentStartsAt = currentItem.startsAt;
  const targetStaffId = input.staffId ?? currentStaffId;
  if (!targetStaffId) {
    throw new BookingError(
      "La reserva necesita un profesional para poder moverla.",
      "unavailable",
    );
  }
  if (
    currentStartsAt.getTime() === input.startsAt.getTime() &&
    targetStaffId === currentStaffId
  ) {
    return {
      booking: await prisma.booking.findUniqueOrThrow({
        where: { id: current.id },
      }),
      noop: true,
    };
  }
  // El calendario mueve el inicio visible del servicio; changeBookingTerms
  // recibe el inicio de ocupación, así que descontamos el margen previo efectivo.
  const firstItem = await prisma.bookingItem.findFirst({
    where: { bookingId: input.bookingId, fulfillment: { not: "cancelled" } },
    orderBy: [{ order: "asc" }, { id: "asc" }],
    select: { serviceId: true, variantId: true },
  });
  const resolved = firstItem
    ? await resolveStaffService(prisma, {
        staffId: targetStaffId,
        serviceId: firstItem.serviceId,
        variantId: firstItem.variantId ?? null,
      })
    : null;
  const bufferBeforeMinutes = resolved?.effective.bufferBeforeMinutes ?? 0;
  const termsStartsAt = new Date(
    input.startsAt.getTime() - bufferBeforeMinutes * 60_000,
  );
  const updated = await changeBookingTerms({
    bookingId: input.bookingId,
    actor: input.actor,
    startsAt: termsStartsAt,
    staffId: targetStaffId,
    now,
    idempotencyKey: input.idempotencyKey ?? null,
  });
  return { booking: updated, noop: false };
}

export async function changeCalendarBookingStaff(
  input: ChangeCalendarBookingStaffInput,
): Promise<CalendarBookingMutationOutcome> {
  const now = input.now ?? new Date();
  const current = await prisma.booking.findUnique({
    where: { id: input.bookingId },
    select: {
      id: true,
      commercialStatus: true,
      fulfillmentStatus: true,
      items: {
        orderBy: [{ order: "asc" }, { id: "asc" }],
        select: { staffId: true, startsAt: true, fulfillment: true },
      },
    },
  });
  if (!current) throw new BookingError("Reserva no encontrada.", "invalid");
  const currentStatus = deriveBookingDisplayStatus({
    commercialStatus: current.commercialStatus,
    fulfillmentStatus: current.fulfillmentStatus,
  });
  if (currentStatus !== "pending" && currentStatus !== "confirmed") {
    throw new BookingError(
      "Solo se pueden modificar reservas pendientes o confirmadas.",
      "unavailable",
    );
  }
  const currentItems = current.items.filter(
    (item) => item.fulfillment !== "cancelled",
  );
  const currentItem = currentItems[0] ?? current.items[0];
  if (!currentItem) {
    throw new BookingError("La reserva no tiene items activos.", "unavailable");
  }
  const currentStaffId =
    primaryBookingStaffId(currentItems) ?? currentItem.staffId ?? null;
  const currentStartsAt = currentItem.startsAt;
  if (currentStaffId === input.staffId) {
    return {
      booking: await prisma.booking.findUniqueOrThrow({
        where: { id: current.id },
      }),
      noop: true,
    };
  }
  const staff = await prisma.staff.findUnique({
    where: { id: input.staffId },
    select: { id: true, active: true, archivedAt: true },
  });
  if (!staff || !staff.active || staff.archivedAt) {
    throw new BookingError("El profesional seleccionado no está disponible.", "unavailable");
  }
  const items = await prisma.bookingItem.findMany({
    where: { bookingId: input.bookingId, fulfillment: { not: "cancelled" } },
    orderBy: [{ order: "asc" }, { id: "asc" }],
    select: { serviceId: true, variantId: true },
  });
  let firstBufferBefore = 0;
  for (const [index, item] of items.entries()) {
    const resolved = await resolveStaffService(prisma, {
      staffId: input.staffId,
      serviceId: item.serviceId,
      variantId: item.variantId ?? null,
    });
    if (!resolved || !resolved.staffService || !resolved.effective.enabled) {
      throw new BookingError(
        "El profesional seleccionado no puede realizar este servicio.",
        "unavailable",
      );
    }
    if (index === 0) firstBufferBefore = resolved.effective.bufferBeforeMinutes;
  }
  const updated = await changeBookingTerms({
    bookingId: input.bookingId,
    actor: input.actor,
    staffId: input.staffId,
    startsAt: new Date(
      currentStartsAt.getTime() - firstBufferBefore * 60_000,
    ),
    now,
  });
  return { booking: updated, noop: false };
}

export async function resizeBookingItem(
  input: ResizeBookingItemInput,
): Promise<CalendarBookingMutationOutcome> {
  if (
    !Number.isInteger(input.durationMinutes) ||
    input.durationMinutes < 1 ||
    input.durationMinutes > 1440
  ) {
    throw new BookingError(
      "La duración debe estar entre 1 y 1440 minutos.",
      "invalid",
    );
  }
  const now = input.now ?? new Date();
  try {
    return await prisma.$transaction(async (tx) => {
      const { booking, item, items, staffId } = await lockBookingWithResourceCandidates(
        tx,
        {
          bookingId: input.bookingId,
          itemId: input.itemId ?? null,
          now,
        },
      );
      if (items.filter((entry) => entry.fulfillment !== "cancelled").length !== 1) {
        throw new BookingError(
          "Solo se puede cambiar la duración de reservas con un único item activo.",
          "unavailable",
        );
      }
      if (booking.packId) {
        throw new BookingError(
          "Los packs tienen duración fija; cambia el servicio o la variante.",
          "unavailable",
        );
      }
      if (item.durationMinutes === input.durationMinutes) {
        return { booking, itemId: item.id, noop: true };
      }
      const startsAt = item.startsAt;
      const endsAt = new Date(
        startsAt.getTime() + input.durationMinutes * 60_000,
      );
      const occupiedFrom = new Date(
        startsAt.getTime() - item.bufferBeforeMinutes * 60_000,
      );
      const allocationUntil = new Date(
        endsAt.getTime() + item.bufferAfterMinutes * 60_000,
      );
      const occupiedUntil = new Date(
        allocationUntil.getTime() + item.gapMinutes * 60_000,
      );
      if (staffId) {
        // Reutiliza la validación canónica de agenda/ausencias/bloqueos/cierres
        // con una cotización ajustada a la duración solicitada.
        const baseQuote = await buildBookingQuote(tx, {
          customerId: booking.customerId,
          staffId,
          items: [
            {
              serviceId: item.serviceId,
              variantId: item.variantId ?? null,
              quantity: 1,
            },
          ],
          startsAt: startsAt.toISOString(),
          source: booking.source,
          customerNotes: booking.customerNotes,
          internalNotes: booking.internalNotes,
        });
        const baseLine = baseQuote.lines[0];
        if (!baseLine) throw new BookingError("Reserva no válida.", "invalid");
        const adjustedLine = {
          ...baseLine,
          durationMinutes: input.durationMinutes,
          startsAt: startsAt.toISOString(),
          endsAt: endsAt.toISOString(),
          occupiedFrom: occupiedFrom.toISOString(),
          allocationUntil: allocationUntil.toISOString(),
        };
        await assertQuoteAvailability(
          tx,
          {
            ...baseQuote,
            startsAt: startsAt.toISOString(),
            endsAt: endsAt.toISOString(),
            occupiedUntil: occupiedUntil.toISOString(),
            durationMinutes: input.durationMinutes,
            lines: [adjustedLine],
          },
          now,
          booking.id,
        );
      }
      const settings = await tx.businessSettings.findUnique({
        where: { id: 1 },
        select: { timezone: true },
      });
      const timezone = settings?.timezone ?? "Europe/Madrid";
      const oldResourceRows = await tx.resourceExclusiveAllocation.findMany({
        where: { bookingId: booking.id, bookingItemId: item.id, releasedAt: null },
        select: { resourceId: true },
      });
      const oldSharedRows = await tx.resourceSharedUsage.findMany({
        where: { bookingId: booking.id, bookingItemId: item.id, releasedAt: null },
        select: { resourceId: true },
      });
      const oldResourceIds = [
        ...new Set([
          ...oldResourceRows.map((row) => row.resourceId),
          ...oldSharedRows.map((row) => row.resourceId),
        ]),
      ];
      await releaseResourcesForBooking(tx, {
        bookingId: booking.id,
        bookingItemId: item.id,
        now,
        reason: "Duración modificada",
      });
      await allocateResourcesForBookingItem(tx, {
        bookingId: booking.id,
        bookingItemId: item.id,
        serviceId: item.serviceId,
        variantId: item.variantId ?? null,
        occupiedFrom,
        occupiedUntil: allocationUntil,
        timezone,
        actor: input.actor,
      });
      const activeAllocation = await tx.staffAllocation.findFirst({
        where: {
          bookingId: booking.id,
          bookingItemId: item.id,
          releasedAt: null,
        },
        select: { id: true },
      });
      if (staffId) {
        if (activeAllocation) {
          await tx.staffAllocation.update({
            where: { id: activeAllocation.id },
            data: {
              occupiedFrom,
              occupiedUntil: allocationUntil,
              updatedAt: now,
            },
          });
        } else {
          await tx.staffAllocation.create({
            data: {
              bookingId: booking.id,
              bookingItemId: item.id,
              staffId,
              occupiedFrom,
              occupiedUntil: allocationUntil,
              createdAt: now,
              updatedAt: now,
            },
          });
        }
      }
      await tx.bookingEnvelope.upsert({
        where: { bookingId: booking.id },
        update: {
          staffId: item.staffId ?? null,
          envelopeFrom: occupiedFrom,
          envelopeUntil: occupiedUntil,
          gapMinutes: item.gapMinutes,
        },
        create: {
          bookingId: booking.id,
          staffId: item.staffId ?? null,
          envelopeFrom: occupiedFrom,
          envelopeUntil: occupiedUntil,
          gapMinutes: item.gapMinutes,
          createdAt: now,
          updatedAt: now,
        },
      });
      await tx.bookingItem.update({
        where: { id: item.id },
        data: {
          endsAt,
          durationMinutes: input.durationMinutes,
          version: { increment: 1 },
          updatedAt: now,
        },
      });
      const updated = await tx.booking.update({
        where: { id: booking.id },
        data: {
          quoteHash: null,
          quoteVersion: { increment: 1 },
          version: { increment: 1 },
          updatedAt: now,
        },
      });
      await tx.bookingEvent.create({
        data: {
          bookingId: booking.id,
          type: "modified",
          actor: input.actor.type,
          actorUserId: input.actor.userId ?? null,
          fromStartsAt: startsAt,
          toStartsAt: startsAt,
          reason: "Duración modificada",
          createdAt: now,
        },
      });
      await writeAuditEvent(tx, {
        eventType: AUDIT_EVENT_TYPES.bookingTermsChanged,
        entityType: "Booking",
        entityId: booking.id,
        bookingId: booking.id,
        actor: input.actor,
        reason: "Duración de la reserva modificada",
        oldValues: {
          durationMinutes: item.durationMinutes,
          startsAt: item.startsAt,
          endsAt: item.endsAt,
          occupiedUntil: itemOccupiedRange(item).occupiedUntil,
          version: booking.version,
        },
        newValues: {
          durationMinutes: input.durationMinutes,
          startsAt,
          endsAt,
          occupiedUntil,
          version: updated.version,
        },
        customerVisible: true,
        createdAt: now,
      });
      await notifyWaitlistBestEffort(tx, {
        startsAt: item.startsAt,
        endsAt: itemOccupiedRange(item).occupiedUntil,
        staffId,
        serviceId: item.serviceId,
        resourceIds: oldResourceIds,
        now,
        actorUserId: input.actor.userId ?? null,
      });
      await enqueueBookingNotification(tx, booking.id, "booking_modified", { now });
      return { booking: updated, itemId: item.id, noop: false };
    });
  } catch (error) {
    if (error instanceof BookingError) throw error;
    if (isExclusionViolation(error)) {
      throw new BookingError(
        "La nueva duración se solapa con otra ocupación.",
        "conflict",
      );
    }
    throw error;
  }
}

export async function changeCalendarBookingResource(
  input: ChangeCalendarBookingResourceInput,
): Promise<CalendarBookingMutationOutcome> {
  const now = input.now ?? new Date();
  try {
    return await prisma.$transaction(async (tx) => {
      const { booking, item, staffId } = await lockBookingWithResourceCandidates(
        tx,
        {
          bookingId: input.bookingId,
          itemId: input.itemId ?? null,
          now,
        },
      );
      const requirements = await loadRequirementsForService(tx, {
        serviceId: item.serviceId,
        variantId: item.variantId ?? null,
      });
      let requirementMatch:
        | {
            requirement: (typeof requirements)[number];
            candidates: Resource[];
            target: Resource;
          }
        | null = null;
      for (const requirement of requirements) {
        const candidates = await candidateResourcesForRequirement(tx, requirement);
        const target = candidates.find((resource) => resource.id === input.resourceId);
        if (target) {
          requirementMatch = { requirement, candidates, target };
          break;
        }
      }
      if (!requirementMatch) {
        throw new BookingError(
          "El recurso seleccionado no es válido para este servicio.",
          "invalid",
        );
      }
      const { candidates, target } = requirementMatch;
      const activeItemExclusive = await tx.resourceExclusiveAllocation.findMany({
        where: {
          bookingId: booking.id,
          OR: [
            { bookingItemId: item.id },
            ...(booking.items.length === 1 ? [{ bookingItemId: null }] : []),
          ],
          releasedAt: null,
        },
        select: { id: true, resourceId: true },
      });
      const activeItemShared = await tx.resourceSharedUsage.findMany({
        where: {
          bookingId: booking.id,
          OR: [
            { bookingItemId: item.id },
            ...(booking.items.length === 1 ? [{ bookingItemId: null }] : []),
          ],
          releasedAt: null,
        },
        select: { id: true, resourceId: true },
      });
      const candidateIds = new Set(candidates.map((resource) => resource.id));
      const currentForRequirement = [
        ...activeItemExclusive
          .filter((row) => candidateIds.has(row.resourceId))
          .map((row) => ({ kind: "exclusive" as const, id: row.id, resourceId: row.resourceId })),
        ...activeItemShared
          .filter((row) => candidateIds.has(row.resourceId))
          .map((row) => ({ kind: "shared" as const, id: row.id, resourceId: row.resourceId })),
      ];
      if (currentForRequirement.some((row) => row.resourceId === target.id)) {
        return {
          booking,
          itemId: item.id,
          resourceId: target.id,
          previousResourceId: target.id,
          noop: true,
        };
      }
      const replaced = currentForRequirement[0];
      if (!replaced) {
        throw new BookingError(
          "El item no tiene una asignación de recurso activa que reemplazar.",
          "unavailable",
        );
      }
      if (replaced.kind === "exclusive") {
        await tx.resourceExclusiveAllocation.update({
          where: { id: replaced.id },
          data: {
            releasedAt: now,
            releaseReason: "Recurso cambiado",
            updatedAt: now,
          },
        });
      } else {
        await tx.resourceSharedUsage.update({
          where: { id: replaced.id },
          data: {
            releasedAt: now,
            releaseReason: "Recurso cambiado",
            updatedAt: now,
          },
        });
      }
      const resourceRange = itemOccupiedRange(item);
      const rangeStart = resourceRange.occupiedFrom;
      const rangeEnd = resourceRange.allocationUntil;
      const settings = await tx.businessSettings.findUnique({
        where: { id: 1 },
        select: { timezone: true },
      });
      const timezone = settings?.timezone ?? "Europe/Madrid";
      const blocked = await tx.resourceBlock.findFirst({
        where: {
          resourceId: target.id,
          startsAt: { lt: rangeEnd },
          endsAt: { gt: rangeStart },
        },
        select: { id: true },
      });
      if (blocked) {
        throw new BookingError(
          "El recurso está bloqueado en ese horario.",
          "unavailable",
        );
      }
      await assertResourceSchedule(tx, target.id, timezone, rangeStart, rangeEnd);
      if (target.kind === "exclusive") {
        const exclusiveBusy = await tx.resourceExclusiveAllocation.findFirst({
          where: {
            resourceId: target.id,
            releasedAt: null,
            occupiedFrom: { lt: rangeEnd },
            occupiedUntil: { gt: rangeStart },
          },
          select: { id: true },
        });
        if (exclusiveBusy) {
          throw new BookingError(
            "El recurso exclusivo está ocupado en ese horario.",
            "unavailable",
          );
        }
        const sharedBusy = await tx.resourceSharedUsage.findFirst({
          where: {
            resourceId: target.id,
            releasedAt: null,
            startsAt: { lt: rangeEnd },
            endsAt: { gt: rangeStart },
          },
          select: { id: true },
        });
        if (sharedBusy) {
          throw new BookingError(
            "El recurso exclusivo está ocupado por un uso compartido.",
            "unavailable",
          );
        }
        await tx.resourceExclusiveAllocation.create({
          data: {
            resourceId: target.id,
            bookingId: booking.id,
            bookingItemId: item.id,
            occupiedFrom: rangeStart,
            occupiedUntil: rangeEnd,
            createdAt: now,
            updatedAt: now,
          },
        });
      } else {
        const exclusiveBusy = await tx.resourceExclusiveAllocation.findFirst({
          where: {
            resourceId: target.id,
            releasedAt: null,
            occupiedFrom: { lt: rangeEnd },
            occupiedUntil: { gt: rangeStart },
          },
          select: { id: true },
        });
        if (exclusiveBusy) {
          throw new BookingError(
            "El recurso compartido está ocupado por un uso exclusivo.",
            "unavailable",
          );
        }
        const usages = await tx.resourceSharedUsage.findMany({
          where: {
            resourceId: target.id,
            releasedAt: null,
            startsAt: { lt: rangeEnd },
            endsAt: { gt: rangeStart },
          },
          select: { startsAt: true, endsAt: true, quantity: true },
        });
        const fits = fitsSharedCapacity({
          existing: usages.map((usage) => ({
            start: usage.startsAt,
            end: usage.endsAt,
            quantity: usage.quantity,
          })),
          candidate: {
            start: rangeStart,
            end: rangeEnd,
            quantity: 1,
          },
          capacity: target.capacity,
        });
        if (!fits) {
          throw new BookingError(
            "La capacidad compartida del recurso está llena.",
            "unavailable",
          );
        }
        await tx.resourceSharedUsage.create({
          data: {
            resourceId: target.id,
            bookingId: booking.id,
            bookingItemId: item.id,
            startsAt: rangeStart,
            endsAt: rangeEnd,
            quantity: 1,
            createdAt: now,
            updatedAt: now,
          },
        });
      }
      await tx.bookingEvent.create({
        data: {
          bookingId: booking.id,
          type: "modified",
          actor: input.actor.type,
          actorUserId: input.actor.userId ?? null,
          fromStartsAt: item.startsAt,
          toStartsAt: item.startsAt,
          reason: "Recurso cambiado",
          createdAt: now,
        },
      });
      await writeAuditEvent(tx, {
        eventType: AUDIT_EVENT_TYPES.resourceAllocated,
        entityType: "Booking",
        entityId: booking.id,
        bookingId: booking.id,
        actor: input.actor,
        reason: "Recurso de la reserva cambiado",
        oldValues: {
          resourceId: replaced.resourceId,
        },
        newValues: {
          resourceId: target.id,
          resourceIds: [target.id],
          resourceKind: target.kind,
        },
        customerVisible: true,
        createdAt: now,
      });
      if (replaced.resourceId) {
        await notifyWaitlistBestEffort(tx, {
          startsAt: rangeStart,
          endsAt: rangeEnd,
          staffId: null,
          serviceId: item.serviceId,
          resourceIds: [replaced.resourceId],
          now,
          actorUserId: input.actor.userId ?? null,
        });
      }
      void staffId;
      return {
        booking,
        itemId: item.id,
        resourceId: target.id,
        previousResourceId: replaced.resourceId,
        noop: false,
      };
    });
  } catch (error) {
    if (error instanceof BookingError) throw error;
    if (isExclusionViolation(error)) {
      throw new BookingError(
        "El recurso acaba de ocuparse. Vuelve a intentarlo.",
        "conflict",
      );
    }
    throw error;
  }
}
