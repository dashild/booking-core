import { Temporal } from "@js-temporal/polyfill";
import type {
  Booking,
  BookingCommercialStatus,
  BookingFulfillmentStatus,
} from "@prisma/client";

import { enqueueBookingNotification } from "../lib/booking-notifications";
import { prisma } from "../lib/prisma";
import {
  AUDIT_EVENT_TYPES,
  resolveAuditActor,
  writeAuditEvent,
} from "./audit";
import { dateInTimeZone, type Slot } from "./availability";
import {
  readBookingPolicySnapshot,
  resolveBookingPolicy,
} from "./booking-policy";
import { updateBookingFoundationTime } from "./booking-foundation";
import {
  itemOccupiedRange,
  primaryBookingStaffId,
  uniqueBookingStaffIds,
} from "./booking-occupancy";
import { deriveBookingDisplayStatus } from "./booking-status-view";
import {
  BookingError,
  availabilitySettingsFrom,
  calculateSlotsForStaff,
} from "./bookings";
import { isExclusionViolation } from "./db-errors";
import { rescheduleQuoteBooking } from "./booking-quote";
import { resolveStaffService } from "./effective-service";
import {
  cancelCustomerBookingLifecycle,
  type LockedBookingState,
} from "./booking-lifecycle";
import { expireExpiredHolds } from "./holds";
import { lockOccupancyScopes } from "./locks";
import { requireUserPermission } from "./rbac";
import {
  allocateResourcesForBookingItem,
  releaseResourcesForBooking,
} from "./resources";
import { notifyWaitlistBestEffort } from "./waitlist";

export interface CustomerBookingPolicySettings {
  allowCancellation: boolean;
  allowRescheduling: boolean;
  cancellationMinutes: number;
  reschedulingMinutes: number;
}

export interface CustomerBookingActions {
  canCancel: boolean;
  canReschedule: boolean;
  cancelBlockedReason: string | null;
  rescheduleBlockedReason: string | null;
}

export function describeLeadMinutes(minutes: number): string {
  if (minutes <= 0) return "sin antelación mínima";
  if (minutes % 1440 === 0) {
    const days = minutes / 1440;
    return `${days} ${days === 1 ? "día" : "días"}`;
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return `${hours} ${hours === 1 ? "hora" : "horas"}`;
  }
  return `${minutes} minutos`;
}

function activeBookingStatus(
  commercialStatus: BookingCommercialStatus,
  fulfillmentStatus: BookingFulfillmentStatus,
): boolean {
  const status = deriveBookingDisplayStatus({
    commercialStatus,
    fulfillmentStatus,
  });
  return status === "pending" || status === "confirmed";
}

function basePolicy(settings: {
  allowCancellation?: boolean | null;
  allowRescheduling?: boolean | null;
  cancellationMinutes?: number | null;
  reschedulingMinutes?: number | null;
} | null): CustomerBookingPolicySettings {
  return {
    allowCancellation: settings?.allowCancellation ?? false,
    allowRescheduling: settings?.allowRescheduling ?? false,
    cancellationMinutes: settings?.cancellationMinutes ?? 1440,
    reschedulingMinutes: settings?.reschedulingMinutes ?? 1440,
  };
}

function resolvedPolicy(
  settings: Parameters<typeof basePolicy>[0],
  resolved: Awaited<ReturnType<typeof resolveStaffService>>,
): CustomerBookingPolicySettings {
  return resolveBookingPolicy({
    settings: basePolicy(settings),
    overrides: [
      resolved?.service.policyOverrides,
      resolved?.staffService?.policyOverrides,
    ],
  });
}

function storedOrResolvedPolicy(
  settings: Parameters<typeof basePolicy>[0],
  resolved: Awaited<ReturnType<typeof resolveStaffService>> | null,
  policySnapshot: unknown,
  itemPolicySnapshot?: unknown,
): CustomerBookingPolicySettings {
  const stored =
    readBookingPolicySnapshot(policySnapshot) ??
    readBookingPolicySnapshot(itemPolicySnapshot);
  if (stored) return stored;
  return resolved
    ? resolvedPolicy(settings, resolved)
    : basePolicy(settings);
}

export function getCustomerBookingActions(
  booking: {
    commercialStatus: BookingCommercialStatus;
    fulfillmentStatus: BookingFulfillmentStatus;
    startsAt: Date;
  },
  settings: CustomerBookingPolicySettings,
  now = new Date(),
): CustomerBookingActions {
  const active = activeBookingStatus(
    booking.commercialStatus,
    booking.fulfillmentStatus,
  );
  const msUntil = booking.startsAt.getTime() - now.getTime();

  let cancelBlockedReason: string | null = null;
  if (!active) cancelBlockedReason = "Esta cita ya no se puede cancelar.";
  else if (!settings.allowCancellation) cancelBlockedReason = "El negocio no permite cancelar citas online.";
  else if (msUntil < settings.cancellationMinutes * 60_000) {
    cancelBlockedReason = `Ya no se puede cancelar online: el plazo mínimo es de ${describeLeadMinutes(settings.cancellationMinutes)} antes de la cita.`;
  }

  let rescheduleBlockedReason: string | null = null;
  if (!active) rescheduleBlockedReason = "Esta cita ya no se puede reprogramar.";
  else if (!settings.allowRescheduling) rescheduleBlockedReason = "El negocio no permite reprogramar citas online.";
  else if (msUntil < settings.reschedulingMinutes * 60_000) {
    rescheduleBlockedReason = `Ya no se puede reprogramar online: el plazo mínimo es de ${describeLeadMinutes(settings.reschedulingMinutes)} antes de la cita.`;
  }

  return {
    canCancel: cancelBlockedReason === null,
    canReschedule: rescheduleBlockedReason === null,
    cancelBlockedReason,
    rescheduleBlockedReason,
  };
}

export async function cancelCustomerBooking(input: {
  bookingId: string;
  customerId: string;
  reason?: string | null;
  actorUserId?: string | null;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  const reason = input.reason?.trim().slice(0, 1000) || "Cancelada por el cliente";
  const booking = await cancelCustomerBookingLifecycle({
    bookingId: input.bookingId,
    customerId: input.customerId,
    reason,
    actorUserId: input.actorUserId ?? null,
    now,
    validatePolicy: async (tx, state: LockedBookingState) => {
      const settings = await tx.businessSettings.findUnique({ where: { id: 1 } });
      const staffId = state.item.staffId ?? primaryBookingStaffId(state.items);
      const resolved =
        state.item.policySnapshot || !staffId
          ? null
          : await resolveStaffService(tx, {
              staffId,
              serviceId: state.item.serviceId,
            });
      const policy = storedOrResolvedPolicy(
        settings,
        resolved,
        state.booking.policySnapshot,
        state.item.policySnapshot,
      );
      const actions = getCustomerBookingActions(
        {
          commercialStatus: state.booking.commercialStatus,
          fulfillmentStatus: state.booking.fulfillmentStatus,
          startsAt: state.item.startsAt,
        },
        policy,
        now,
      );
      if (!actions.canCancel) {
        throw new BookingError(
          actions.cancelBlockedReason ?? "No se puede cancelar esta cita.",
          "unavailable",
        );
      }
    },
  });
  return { id: booking.id };
}

async function rescheduleBookingCore(input: {
  bookingId: string;
  customerId?: string;
  startsAt: Date;
  actor: "customer" | "admin";
  actorUserId?: string | null;
  actorRole?: string | null;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  if (Number.isNaN(input.startsAt.getTime())) {
    throw new BookingError("La nueva fecha u hora no es válida.", "invalid");
  }
  // Multi-item: se reprograma por la cotización completa (secuencia, precios,
  // política combinada, recursos e idempotencia de condiciones).
  const activeItemCount = await prisma.bookingItem.count({
    where: { bookingId: input.bookingId, fulfillment: { not: "cancelled" } },
  });
  if (activeItemCount > 1) {
    const initial = await prisma.booking.findUnique({
      where: { id: input.bookingId },
      select: {
        id: true,
        customerId: true,
        commercialStatus: true,
        fulfillmentStatus: true,
        policySnapshot: true,
        items: {
          orderBy: [{ order: "asc" }, { id: "asc" }],
          select: {
            serviceId: true,
            staffId: true,
            startsAt: true,
            fulfillment: true,
            policySnapshot: true,
          },
        },
      },
    });
    if (!initial) throw new BookingError("Reserva no encontrada.", "invalid");
    if (input.customerId && initial.customerId !== input.customerId) {
      throw new BookingError("Reserva no encontrada.", "invalid");
    }
    const activeItems = initial.items.filter(
      (item) => item.fulfillment !== "cancelled",
    );
    if (activeItems.length === 0) {
      throw new BookingError("La reserva no tiene items activos.", "unavailable");
    }
    const staffId = primaryBookingStaffId(activeItems);
    if (!staffId) {
      throw new BookingError(
        "La reserva no tiene profesional asignado para reprogramar.",
        "unavailable",
      );
    }
    const status = deriveBookingDisplayStatus({
      commercialStatus: initial.commercialStatus,
      fulfillmentStatus: initial.fulfillmentStatus,
    });
    if (status !== "pending" && status !== "confirmed") {
      throw new BookingError(
        "Solo se pueden reprogramar reservas pendientes o confirmadas.",
        "unavailable",
      );
    }
    const initialStartsAt = activeItems[0]!.startsAt;
    if (initialStartsAt.getTime() === input.startsAt.getTime()) {
      throw new BookingError("Elige un horario distinto al actual.", "invalid");
    }
    if (input.actor === "customer") {
      const settings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
      const resolved = await resolveStaffService(prisma, {
        staffId,
        serviceId: activeItems[0]!.serviceId,
      });
      const actions = getCustomerBookingActions(
        {
          commercialStatus: initial.commercialStatus,
          fulfillmentStatus: initial.fulfillmentStatus,
          startsAt: initialStartsAt,
        },
        storedOrResolvedPolicy(
          settings,
          resolved,
          initial.policySnapshot ?? undefined,
          activeItems[0]?.policySnapshot,
        ),
        now,
      );
      if (!actions.canReschedule) {
        throw new BookingError(
          actions.rescheduleBlockedReason ?? "No se puede reprogramar esta cita.",
          "unavailable",
        );
      }
    }
    if (input.actor === "admin" && input.actorUserId) {
      await requireUserPermission(prisma, input.actorUserId, "booking.reschedule");
    }
    const actor = await resolveAuditActor(prisma, {
      actorUserId: input.actorUserId ?? null,
      actorType: input.actor === "admin" ? "admin" : "customer",
      actorRole: input.actor === "customer" ? "customer" : input.actorRole ?? null,
      channel: input.actor === "admin" ? "panel" : "web",
    });
    try {
      return await rescheduleQuoteBooking({
        bookingId: initial.id,
        startsAt: input.startsAt,
        actor,
        now,
      });
    } catch (error) {
      if (error instanceof BookingError) throw error;
      if (isExclusionViolation(error)) {
        throw new BookingError("La franja acaba de ocuparse. Elige otra hora.", "conflict");
      }
      throw error;
    }
  }

  let updated: Booking;
  try {
    updated = await prisma.$transaction(async (tx) => {
      if (input.actor === "admin" && input.actorUserId) {
        await requireUserPermission(tx, input.actorUserId, "booking.reschedule");
      }
      const initial = await tx.booking.findUnique({
        where: { id: input.bookingId },
        select: {
          id: true,
          customerId: true,
          commercialStatus: true,
          fulfillmentStatus: true,
          policySnapshot: true,
          items: {
            orderBy: [{ order: "asc" }, { id: "asc" }],
            select: {
              id: true,
              serviceId: true,
              variantId: true,
              staffId: true,
              startsAt: true,
              endsAt: true,
              fulfillment: true,
              policySnapshot: true,
            },
          },
        },
      });
      if (!initial || (input.customerId && initial.customerId !== input.customerId)) {
        throw new BookingError("Reserva no encontrada.", "invalid");
      }
      const initialActive = initial.items.filter(
        (item) => item.fulfillment !== "cancelled",
      );
      const initialItem = initialActive[0] ?? initial.items[0];
      if (!initialItem) {
        throw new BookingError(
          "La reserva no tiene items.",
          "invalid",
        );
      }
      // Canonical lock order: scopes (Staff derivados de items) before
      // Booking/Item/Allocation.
      const staffScopeIds = uniqueBookingStaffIds(initialActive);
      if (staffScopeIds.length > 0) {
        await lockOccupancyScopes(
          tx,
          staffScopeIds.map((id) => ({ type: "Staff" as const, id })),
        );
      }
      await expireExpiredHolds(tx, now);
      const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Booking" WHERE "id" = ${input.bookingId} FOR UPDATE
      `;
      if (lockedRows.length === 0) {
        throw new BookingError("Reserva no encontrada.", "invalid");
      }
      const booking = await tx.booking.findUniqueOrThrow({
        where: { id: input.bookingId },
        select: {
          id: true,
          customerId: true,
          commercialStatus: true,
          fulfillmentStatus: true,
          version: true,
          priceCents: true,
          policySnapshot: true,
          items: {
            orderBy: [{ order: "asc" }, { id: "asc" }],
            select: {
              id: true,
              serviceId: true,
              variantId: true,
              staffId: true,
              startsAt: true,
              endsAt: true,
              durationMinutes: true,
              bufferBeforeMinutes: true,
              bufferAfterMinutes: true,
              gapMinutes: true,
              fulfillment: true,
              policySnapshot: true,
            },
          },
        },
      });
      const lockedActive = booking.items.filter(
        (item) => item.fulfillment !== "cancelled",
      );
      const lockedItem = lockedActive[0] ?? booking.items[0];
      if (!lockedItem) {
        throw new BookingError(
          "La reserva no tiene items.",
          "invalid",
        );
      }
      if (
        booking.customerId !== initial.customerId ||
        booking.commercialStatus !== initial.commercialStatus ||
        booking.fulfillmentStatus !== initial.fulfillmentStatus ||
        lockedItem.staffId !== initialItem.staffId ||
        lockedItem.serviceId !== initialItem.serviceId ||
        lockedItem.startsAt.getTime() !== initialItem.startsAt.getTime()
      ) {
        throw new BookingError(
          "La reserva cambió mientras se reprogramaba. Recarga e inténtalo de nuevo.",
          "conflict",
        );
      }
      if (!lockedItem.staffId) {
        throw new BookingError(
          "La reserva no tiene profesional asignado para reprogramar.",
          "unavailable",
        );
      }
      const staffId = lockedItem.staffId;
      const settings = await tx.businessSettings.findUnique({ where: { id: 1 } });
      const resolved = await resolveStaffService(tx, {
        staffId,
        serviceId: lockedItem.serviceId,
      });
      if (
        !resolved ||
        !resolved.staff ||
        !resolved.staff.active ||
        resolved.staff.archivedAt
      ) {
        throw new BookingError("El profesional ya no está disponible.", "unavailable");
      }
      const status = deriveBookingDisplayStatus({
        commercialStatus: booking.commercialStatus,
        fulfillmentStatus: booking.fulfillmentStatus,
      });
      if (input.actor === "customer") {
        const actions = getCustomerBookingActions(
          {
            commercialStatus: booking.commercialStatus,
            fulfillmentStatus: booking.fulfillmentStatus,
            startsAt: lockedItem.startsAt,
          },
          storedOrResolvedPolicy(
            settings,
            resolved,
            booking.policySnapshot ?? undefined,
            lockedItem.policySnapshot,
          ),
          now,
        );
        if (!actions.canReschedule) {
          throw new BookingError(actions.rescheduleBlockedReason ?? "No se puede reprogramar esta cita.", "unavailable");
        }
      } else if (status !== "pending" && status !== "confirmed") {
        throw new BookingError(
          "Solo se pueden reprogramar reservas pendientes o confirmadas.",
          "unavailable",
        );
      }
      if (lockedActive.length === 0) {
        throw new BookingError(
          "La reserva no tiene items activos.",
          "unavailable",
        );
      }
      if (lockedItem.startsAt.getTime() === input.startsAt.getTime()) {
        throw new BookingError("Elige un horario distinto al actual.", "invalid");
      }

      const availabilitySettings = availabilitySettingsFrom(settings);
      const date = dateInTimeZone(input.startsAt, availabilitySettings.timezone);
      const slots = await calculateSlotsForStaff(tx, {
        date,
        service: {
          id: resolved.service.id,
          durationMinutes: resolved.effective.durationMinutes,
          bufferBeforeMinutes: resolved.effective.bufferBeforeMinutes,
          bufferAfterMinutes: resolved.effective.bufferAfterMinutes,
        },
        staffId,
        settings: availabilitySettings,
        now,
        excludeBookingId: booking.id,
      });
      const slot = slots.find(
        (entry) => entry.startsAt.getTime() === input.startsAt.getTime(),
      );
      if (!slot) {
        throw new BookingError("La franja seleccionada ya no está disponible.", "unavailable");
      }

      const result = await tx.booking.update({
        where: { id: booking.id },
        data: {
          version: { increment: 1 },
        },
      });
      await updateBookingFoundationTime(tx, {
        bookingId: booking.id,
        startsAt: slot.startsAt,
        endsAt: slot.endsAt,
        occupiedFrom: slot.occupiedFrom,
        allocationUntil: slot.allocationUntil,
        occupiedUntil: slot.occupiedUntil,
        now,
      });
      const auditActor = await resolveAuditActor(tx, {
        actorUserId: input.actorUserId ?? null,
        actorType: input.actor === "admin" ? "admin" : "customer",
        actorRole: input.actor === "customer" ? "customer" : input.actorRole ?? null,
        channel: input.actor === "admin" ? "panel" : "web",
      });
      const oldStartsAt = lockedItem.startsAt;
      const oldEnvelope = await tx.bookingEnvelope.findUnique({
        where: { bookingId: booking.id },
        select: { envelopeUntil: true },
      });
      const oldOccupiedUntil = new Date(
        oldEnvelope?.envelopeUntil ?? itemOccupiedRange(lockedItem).occupiedUntil,
      );
      await releaseResourcesForBooking(tx, {
        bookingId: booking.id,
        now,
        reason: "Reprogramada",
      });
      await allocateResourcesForBookingItem(tx, {
        bookingId: booking.id,
        bookingItemId: lockedItem.id,
        serviceId: lockedItem.serviceId,
        variantId: lockedItem.variantId ?? null,
        occupiedFrom: slot.occupiedFrom,
        occupiedUntil: slot.allocationUntil,
        timezone: availabilitySettings.timezone,
        actor: auditActor,
      });
      await notifyWaitlistBestEffort(tx, {
        startsAt: oldStartsAt,
        endsAt: oldOccupiedUntil,
        staffId,
        serviceId: lockedItem.serviceId,
        now,
        actorUserId: input.actorUserId ?? null,
      });
      const rescheduleReason =
        input.actor === "customer"
          ? "Reprogramada por el cliente"
          : "Reprogramada por el negocio";
      await tx.bookingEvent.create({
        data: {
          bookingId: booking.id,
          type: "modified",
          actor: input.actor,
          actorUserId: input.actorUserId ?? null,
          fromStartsAt: oldStartsAt,
          toStartsAt: slot.startsAt,
          reason: rescheduleReason,
          createdAt: now,
        },
      });
      await writeAuditEvent(tx, {
        eventType: AUDIT_EVENT_TYPES.bookingRescheduled,
        entityType: "Booking",
        entityId: booking.id,
        bookingId: booking.id,
        actor: auditActor,
        reason: rescheduleReason,
        oldValues: {
          startsAt: oldStartsAt,
          endsAt: lockedItem.endsAt,
          occupiedUntil: oldOccupiedUntil,
          durationMinutes: lockedItem.durationMinutes,
          priceCents: booking.priceCents,
          version: booking.version,
          staffId,
          serviceId: lockedItem.serviceId,
        },
        newValues: {
          startsAt: slot.startsAt,
          endsAt: slot.endsAt,
          occupiedUntil: slot.occupiedUntil,
          durationMinutes: resolved.effective.durationMinutes,
          bufferAfterMinutes: resolved.effective.bufferAfterMinutes,
          version: result.version,
          staffId,
          serviceId: lockedItem.serviceId,
        },
        customerVisible: true,
        createdAt: now,
      });
      await enqueueBookingNotification(tx, booking.id, "booking_modified", {
        now,
      });
      return result;
    });
  } catch (error) {
    if (error instanceof BookingError) throw error;
    if (isExclusionViolation(error)) {
      throw new BookingError("La franja acaba de ocuparse. Elige otra hora.", "conflict");
    }
    throw error;
  }

  return updated;
}

export async function rescheduleCustomerBooking(input: {
  bookingId: string;
  customerId: string;
  startsAt: Date;
  actorUserId?: string | null;
  now?: Date;
}) {
  return rescheduleBookingCore({
    ...input,
    actor: "customer",
    customerId: input.customerId,
  });
}

export async function rescheduleBookingAsAdmin(input: {
  bookingId: string;
  startsAt: Date;
  actorUserId?: string | null;
  actorRole?: string | null;
  now?: Date;
}) {
  return rescheduleBookingCore({
    ...input,
    actor: "admin",
  });
}

export async function getRescheduleSlots(input: {
  bookingId: string;
  customerId: string;
  date: string;
  now?: Date;
}): Promise<Slot[]> {
  try {
    Temporal.PlainDate.from(input.date);
  } catch {
    return [];
  }
  const now = input.now ?? new Date();
  const booking = await prisma.booking.findFirst({
    where: { id: input.bookingId, customerId: input.customerId },
    select: {
      id: true,
      commercialStatus: true,
      fulfillmentStatus: true,
      policySnapshot: true,
      items: {
        orderBy: [{ order: "asc" }, { id: "asc" }],
        select: {
          serviceId: true,
          staffId: true,
          startsAt: true,
          fulfillment: true,
          policySnapshot: true,
        },
      },
    },
  });
  if (!booking) return [];
  const activeItems = booking.items.filter(
    (item) => item.fulfillment !== "cancelled",
  );
  if (activeItems.length === 0) return [];
  const item = activeItems[0]!;
  const staffId = item.staffId ?? primaryBookingStaffId(activeItems);
  if (!staffId) return [];
  const staff = await prisma.staff.findUnique({
    where: { id: staffId },
    select: { id: true, active: true, archivedAt: true },
  });
  if (!staff || !staff.active || staff.archivedAt) return [];
  const settings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  const resolved = await resolveStaffService(prisma, {
    staffId,
    serviceId: item.serviceId,
  });
  if (!resolved || !resolved.effective.enabled) return [];
  const actions = getCustomerBookingActions(
    {
      commercialStatus: booking.commercialStatus,
      fulfillmentStatus: booking.fulfillmentStatus,
      startsAt: item.startsAt,
    },
    storedOrResolvedPolicy(
      settings,
      resolved,
      booking.policySnapshot,
      item.policySnapshot,
    ),
    now,
  );
  if (!actions.canReschedule) return [];

  return prisma.$transaction((tx) =>
    calculateSlotsForStaff(tx, {
      date: input.date,
      service: {
        id: resolved.service.id,
        durationMinutes: resolved.effective.durationMinutes,
        bufferBeforeMinutes: resolved.effective.bufferBeforeMinutes,
        bufferAfterMinutes: resolved.effective.bufferAfterMinutes,
      },
      staffId,
      settings: availabilitySettingsFrom(settings),
      now,
      excludeBookingId: booking.id,
    }),
  );
}
