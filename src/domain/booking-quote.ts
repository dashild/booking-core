import { randomUUID } from "node:crypto";
import type { BookingSource, Prisma, PrismaClient } from "@prisma/client";

import { prisma } from "../lib/prisma";
import { enqueueBookingNotification } from "../lib/booking-notifications";
import {
  AUDIT_EVENT_TYPES,
  resolveAuditActor,
  writeAuditEvent,
  type AuditActorInput,
} from "./audit";
import { BookingError } from "./booking-error";
import { bookingStatusesFor } from "./booking-foundation";
import { resolveBookingPolicy, type BookingPolicy } from "./booking-policy";
import { isExclusionViolation } from "./db-errors";
import { resolveStaffService } from "./effective-service";
import { expireExpiredHolds } from "./holds";
import { loadEffectiveScheduleWindows } from "./h3-schedules";
import { hashIdempotencyRequest, IDEMPOTENCY_TTL_MS } from "./idempotency";
import { lockOccupancyScopes } from "./locks";
import { allocateProportionalCents, pricePack } from "./pricing";
import { allocateResourcesForBookingItem, releaseResourcesForBooking } from "./resources";
import { notifyWaitlistBestEffort } from "./waitlist";
import { sequenceItems } from "./sequence";
import { dateInTimeZone, nextLocalDate } from "./time";

type DbClient = Prisma.TransactionClient | PrismaClient;

export const MAX_BOOKING_ITEMS = 20;

export interface QuoteItemRequest {
  serviceId: string;
  variantId?: string | null;
  quantity?: number;
}

export interface BookingQuoteRequest {
  customerId: string;
  staffId: string;
  items?: QuoteItemRequest[];
  packId?: string | null;
  startsAt: string;
  source: BookingSource;
  customerNotes?: string | null;
  internalNotes?: string | null;
}

export interface BookingQuoteLine {
  order: number;
  serviceId: string;
  variantId: string | null;
  serviceName: string;
  durationMinutes: number;
  bufferBeforeMinutes: number;
  bufferAfterMinutes: number;
  gapMinutes: number;
  priceCents: number;
  currency: string;
  startsAt: string;
  endsAt: string;
  occupiedFrom: string;
  allocationUntil: string;
}

export interface BookingQuote {
  version: 1;
  request: BookingQuoteRequest;
  staffId: string;
  staffName: string;
  startsAt: string;
  endsAt: string;
  occupiedUntil: string;
  durationMinutes: number;
  priceCents: number;
  currency: string;
  gapMinutes: number;
  policy: BookingPolicy;
  packId: string | null;
  lines: BookingQuoteLine[];
  quoteHash: string;
}

interface PreparedLine {
  serviceId: string;
  variantId: string | null;
  serviceName: string;
  durationMinutes: number;
  bufferBeforeMinutes: number;
  bufferAfterMinutes: number;
  priceCents: number;
  currency: string;
  policyOverrides: unknown[];
}

async function prepareLines(
  db: DbClient,
  input: {
    staffId: string;
    items?: readonly QuoteItemRequest[];
    packId?: string | null;
    currency: string;
  },
): Promise<{ lines: PreparedLine[]; packId: string | null }> {
  const directItems = input.items ?? [];
  if (directItems.length === 0 && !input.packId) {
    throw new BookingError("La reserva necesita al menos un servicio.", "invalid");
  }
  if (directItems.length > 0 && input.packId) {
    throw new BookingError(
      "Una reserva no puede combinar líneas sueltas y un pack a la vez.",
      "invalid",
    );
  }
  const prepared: PreparedLine[] = [];
  let packId: string | null = null;
  if (input.packId) {
    const pack = await db.pack.findUnique({
      where: { id: input.packId },
      include: {
        items: {
          orderBy: [{ order: "asc" }, { id: "asc" }],
          include: { service: true, variant: true },
        },
      },
    });
    if (!pack || !pack.active || pack.archivedAt) {
      throw new BookingError("El pack no está disponible.", "unavailable");
    }
    packId = pack.id;
    if (pack.items.length === 0) {
      throw new BookingError("El pack no tiene servicios configurados.", "invalid");
    }
    const unitData: Array<{
      serviceId: string;
      variantId: string | null;
      serviceName: string;
      durationMinutes: number;
      bufferBeforeMinutes: number;
      bufferAfterMinutes: number;
      unitPriceCents: number;
      policyOverrides: unknown[];
      quantity: number;
      order: number;
    }> = [];
    let totalQuantity = 0;
    for (const item of pack.items) {
      if (!item.service.active || item.service.archivedAt) {
        throw new BookingError(
          "Un servicio del pack no está disponible.",
          "unavailable",
        );
      }
      if (item.variant && (!item.variant.active || item.variant.archivedAt)) {
        throw new BookingError(
          "Una variante del pack no está disponible.",
          "unavailable",
        );
      }
      const resolved = await resolveStaffService(db, {
        staffId: input.staffId,
        serviceId: item.serviceId,
        variantId: item.variantId,
      });
      if (!resolved || !resolved.effective.enabled) {
        throw new BookingError(
          "El profesional no puede realizar un servicio del pack.",
          "unavailable",
        );
      }
      const quantity = item.quantity;
      if (!Number.isInteger(quantity) || quantity <= 0) {
        throw new BookingError("Cantidad de pack no válida.", "invalid");
      }
      totalQuantity += quantity;
      if (totalQuantity > MAX_BOOKING_ITEMS) {
        throw new BookingError(
          `Máximo ${MAX_BOOKING_ITEMS} servicios por reserva.`,
          "invalid",
        );
      }
      unitData.push({
        serviceId: item.serviceId,
        variantId: item.variantId,
        serviceName: item.service.name,
        durationMinutes: resolved.effective.durationMinutes,
        bufferBeforeMinutes: resolved.effective.bufferBeforeMinutes,
        bufferAfterMinutes: resolved.effective.bufferAfterMinutes,
        unitPriceCents: resolved.effective.priceCents,
        policyOverrides: [
          resolved.service.policyOverrides,
          resolved.staffService?.policyOverrides,
        ],
        quantity,
        order: item.order,
      });
    }
    const priced = pricePack({
      pricingMode: pack.pricingMode,
      fixedPriceCents: pack.fixedPriceCents,
      items: unitData.map((line) => ({
        order: line.order,
        quantity: line.quantity,
        unitPriceCents: line.unitPriceCents,
      })),
    });
    for (const [index, line] of unitData.entries()) {
      const lineTotal = priced.lines[index]?.lineTotalCents ?? 0;
      const unitPrices =
        pack.pricingMode === "fixed"
          ? allocateProportionalCents(
              lineTotal,
              Array.from({ length: line.quantity }, () => 1),
            )
          : Array.from({ length: line.quantity }, () => line.unitPriceCents);
      for (const unitPrice of unitPrices) {
        prepared.push({
          serviceId: line.serviceId,
          variantId: line.variantId,
          serviceName: line.serviceName,
          durationMinutes: line.durationMinutes,
          bufferBeforeMinutes: line.bufferBeforeMinutes,
          bufferAfterMinutes: line.bufferAfterMinutes,
          priceCents: unitPrice,
          currency: input.currency,
          policyOverrides: line.policyOverrides,
        });
      }
    }
    return { lines: prepared, packId };
  }

  for (const item of directItems) {
    const quantity = item.quantity ?? 1;
    if (!Number.isInteger(quantity) || quantity <= 0) {
      throw new BookingError("Cantidad de servicio no válida.", "invalid");
    }
    if (prepared.length + quantity > MAX_BOOKING_ITEMS) {
      throw new BookingError(
        `Máximo ${MAX_BOOKING_ITEMS} servicios por reserva.`,
        "invalid",
      );
    }
    const resolved = await resolveStaffService(db, {
      staffId: input.staffId,
      serviceId: item.serviceId,
      variantId: item.variantId ?? null,
    });
    if (!resolved || !resolved.effective.enabled) {
      throw new BookingError(
        "El profesional no puede realizar ese servicio.",
        "unavailable",
      );
    }
    for (let index = 0; index < quantity; index += 1) {
      prepared.push({
        serviceId: item.serviceId,
        variantId: item.variantId ?? null,
        serviceName: resolved.service.name,
        durationMinutes: resolved.effective.durationMinutes,
        bufferBeforeMinutes: resolved.effective.bufferBeforeMinutes,
        bufferAfterMinutes: resolved.effective.bufferAfterMinutes,
        priceCents: resolved.effective.priceCents,
        currency: input.currency,
        policyOverrides: [
          resolved.service.policyOverrides,
          resolved.staffService?.policyOverrides,
        ],
      });
    }
  }
  return { lines: prepared, packId: null };
}

function buildQuoteHash(quote: Omit<BookingQuote, "quoteHash">): string {
  return hashIdempotencyRequest(quote);
}

export async function buildBookingQuote(
  db: DbClient,
  request: BookingQuoteRequest,
): Promise<BookingQuote> {
  const startsAt = new Date(request.startsAt);
  if (Number.isNaN(startsAt.getTime())) {
    throw new BookingError("Fecha de inicio no válida.", "invalid");
  }
  const staff = await db.staff.findUnique({
    where: { id: request.staffId },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      active: true,
      archivedAt: true,
    },
  });
  if (!staff || !staff.active || staff.archivedAt) {
    throw new BookingError("El profesional no está disponible.", "unavailable");
  }
  const settings = await db.businessSettings.findUnique({ where: { id: 1 } });
  const currency = settings?.currency ?? "EUR";
  const gapMinutes = settings?.gapMinutes ?? 0;
  const prepared = await prepareLines(db, {
    staffId: request.staffId,
    items: request.items,
    packId: request.packId,
    currency,
  });
  const basePolicy = resolveBookingPolicy({
    settings: {
      allowCancellation: settings?.allowCancellation ?? false,
      allowRescheduling: settings?.allowRescheduling ?? false,
      cancellationMinutes: settings?.cancellationMinutes ?? 1440,
      reschedulingMinutes: settings?.reschedulingMinutes ?? 1440,
    },
    overrides: prepared.lines.flatMap((line) => line.policyOverrides),
  });
  const sequence = sequenceItems({
    firstStart: startsAt,
    gapMinutes,
    items: prepared.lines.map((line) => ({
      durationMinutes: line.durationMinutes,
      bufferBeforeMinutes: line.bufferBeforeMinutes,
      bufferAfterMinutes: line.bufferAfterMinutes,
    })),
  });
  const lines: BookingQuoteLine[] = prepared.lines.map((line, index) => {
    const placed = sequence.items[index]!;
    return {
      order: index + 1,
      serviceId: line.serviceId,
      variantId: line.variantId,
      serviceName: line.serviceName,
      durationMinutes: line.durationMinutes,
      bufferBeforeMinutes: line.bufferBeforeMinutes,
      bufferAfterMinutes: line.bufferAfterMinutes,
      gapMinutes,
      priceCents: line.priceCents,
      currency: line.currency,
      startsAt: placed.startsAt.toISOString(),
      endsAt: placed.endsAt.toISOString(),
      occupiedFrom: placed.occupiedFrom.toISOString(),
      allocationUntil: placed.allocationUntil.toISOString(),
    };
  });
  const lastLine = lines[lines.length - 1]!;
  const firstLine = lines[0]!;
  const quoteWithoutHash: Omit<BookingQuote, "quoteHash"> = {
    version: 1,
    request: {
      ...request,
      source: request.source ?? "manual",
    },
    staffId: staff.id,
    staffName: `${staff.firstName} ${staff.lastName}`.trim(),
    startsAt: firstLine.startsAt,
    endsAt: lastLine.endsAt,
    occupiedUntil: sequence.envelopeUntil.toISOString(),
    durationMinutes: lines.reduce((sum, line) => sum + line.durationMinutes, 0),
    priceCents: lines.reduce((sum, line) => sum + line.priceCents, 0),
    currency,
    gapMinutes,
    policy: basePolicy,
    packId: prepared.packId,
    lines,
  };
  return {
    ...quoteWithoutHash,
    quoteHash: buildQuoteHash(quoteWithoutHash),
  };
}

export async function assertQuoteAvailability(
  tx: DbClient,
  quote: BookingQuote,
  now: Date,
  excludeBookingId?: string,
) {
  const settings = await tx.businessSettings.findUnique({ where: { id: 1 } });
  const timezone = settings?.timezone ?? "Europe/Madrid";
  const from = new Date(quote.lines[0]!.occupiedFrom);
  const to = new Date(quote.occupiedUntil);
  let date = dateInTimeZone(from, timezone);
  const lastDate = dateInTimeZone(new Date(to.getTime() - 1), timezone);
  const windows: Array<{ start: number; end: number }> = [];
  for (let guard = 0; guard < 14; guard += 1) {
    const dayWindows = await loadEffectiveScheduleWindows(tx, {
      date,
      timezone,
      staffId: quote.staffId,
    });
    windows.push(
      ...dayWindows.map((window) => ({
        start: window.start.getTime(),
        end: window.end.getTime(),
      })),
    );
    if (date >= lastDate) break;
    date = nextLocalDate(date);
  }
  windows.sort((left, right) => left.start - right.start);
  const merged: Array<{ start: number; end: number }> = [];
  for (const window of windows) {
    const last = merged[merged.length - 1];
    if (last && window.start <= last.end) {
      last.end = Math.max(last.end, window.end);
    } else {
      merged.push({ ...window });
    }
  }
  if (
    !merged.some(
      (window) =>
        window.start <= from.getTime() && window.end >= to.getTime(),
    )
  ) {
    throw new BookingError(
      "La reserva está fuera del horario efectivo.",
      "unavailable",
    );
  }
  const [allocations, bookings, gaps, absences, blocks, closures, holds] =
    await Promise.all([
      tx.staffAllocation.findMany({
        where: {
          staffId: quote.staffId,
          releasedAt: null,
          occupiedFrom: { lt: to },
          occupiedUntil: { gt: from },
          ...(excludeBookingId ? { bookingId: { not: excludeBookingId } } : {}),
        },
        select: { id: true },
      }),
      tx.booking.findMany({
        where: {
          staffId: quote.staffId,
          status: { notIn: ["cancelled", "expired"] },
          startsAt: { lt: to },
          occupiedUntil: { gt: from },
          occupancyExempt: false,
          ...(excludeBookingId ? { id: { not: excludeBookingId } } : {}),
        },
        select: { id: true },
      }),
      tx.bookingGap.findMany({
        where: {
          releasedAt: null,
          startsAt: { lt: to },
          endsAt: { gt: from },
          booking: { staffId: quote.staffId },
          ...(excludeBookingId ? { bookingId: { not: excludeBookingId } } : {}),
        },
        select: { id: true },
      }),
      tx.staffAbsence.findMany({
        where: {
          staffId: quote.staffId,
          startsAt: { lt: to },
          endsAt: { gt: from },
        },
        select: { id: true },
      }),
      tx.manualBlock.findMany({
        where: {
          OR: [{ staffId: null }, { staffId: quote.staffId }],
          startsAt: { lt: to },
          endsAt: { gt: from },
        },
        select: { id: true },
      }),
      tx.businessClosure.findMany({
        where: { startsAt: { lt: to }, endsAt: { gt: from } },
        select: { id: true },
      }),
      tx.hold.findMany({
        where: {
          status: "active",
          expiresAt: { gt: now },
          OR: [{ staffId: quote.staffId }, { staffId: null }],
          startsAt: { lt: to },
          endsAt: { gt: from },
        },
        select: { id: true },
      }),
    ]);
  if (
    allocations.length > 0 ||
    bookings.length > 0 ||
    gaps.length > 0
  ) {
    throw new BookingError(
      "La ocupación se solapa con otra reserva activa.",
      "conflict",
    );
  }
  if (absences.length > 0 || blocks.length > 0 || closures.length > 0) {
    throw new BookingError(
      "El profesional o negocio no está disponible en ese horario.",
      "unavailable",
    );
  }
  if (holds.length > 0) {
    throw new BookingError(
      "Hay una retención activa en ese horario.",
      "conflict",
    );
  }
}

export interface ConfirmBookingQuoteInput {
  quote: BookingQuote;
  actor: AuditActorInput;
  idempotencyKey?: string;
  seriesId?: string | null;
  occurrenceKey?: string | null;
  now?: Date;
}

export async function confirmBookingQuote(input: ConfirmBookingQuoteInput) {
  try {
    return await prisma.$transaction((tx) => confirmBookingQuoteInTx(tx, input));
  } catch (error) {
    if (error instanceof BookingError) throw error;
    if (isExclusionViolation(error)) {
      throw new BookingError(
        "La franja acaba de ocuparse. Vuelve a cotizar.",
        "conflict",
      );
    }
    throw error;
  }
}

export async function confirmBookingQuoteInTx(
  tx: Prisma.TransactionClient,
  input: ConfirmBookingQuoteInput,
) {
  const now = input.now ?? new Date();
  const idempotencyKey = input.idempotencyKey ?? null;
  const requestHash = input.quote.quoteHash;
  {
    if (idempotencyKey) {
      const existing = await tx.idempotencyRecord.findUnique({
        where: { scope_key: { scope: "booking.quote", key: idempotencyKey } },
        select: { requestHash: true, resultJson: true },
      });
      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new BookingError(
            "La clave de idempotencia ya se usó con otra cotización.",
            "conflict",
          );
        }
        const bookingId = (existing.resultJson as { bookingId?: string } | null)
          ?.bookingId;
        const booking = bookingId
          ? await tx.booking.findUnique({ where: { id: bookingId } })
          : null;
        if (!booking) {
          throw new BookingError("Reserva idempotente no encontrada.", "conflict");
        }
        return booking;
      }
    }
    const fresh = await buildBookingQuote(tx, input.quote.request);
    if (fresh.quoteHash !== input.quote.quoteHash) {
      throw new BookingError(
        "La cotización cambió (condiciones/precios/disponibilidad). Vuelve a cotizar.",
        "conflict",
      );
    }
    await lockOccupancyScopes(tx, [
      { type: "Staff", id: fresh.staffId },
    ]);
    await expireExpiredHolds(tx, now);
    await assertQuoteAvailability(tx, fresh, now);
    const settings = await tx.businessSettings.findUnique({ where: { id: 1 } });
    const timezone = settings?.timezone ?? "Europe/Madrid";
    const status = settings?.autoConfirm ? "confirmed" : "pending";
    const statuses = bookingStatusesFor(status);
    const pendingExpiresAt =
      status === "pending"
        ? new Date(
            now.getTime() + (settings?.pendingExpiryMinutes ?? 30) * 60_000,
          )
        : null;
    const firstLine = fresh.lines[0]!;
    const lastLine = fresh.lines[fresh.lines.length - 1]!;
    const created = await tx.booking.create({
      data: {
        reference: `BK-${randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}`,
        customerId: fresh.request.customerId,
        staffId: fresh.staffId,
        serviceId: firstLine.serviceId,
        startsAt: new Date(fresh.startsAt),
        endsAt: new Date(fresh.endsAt),
        occupiedUntil: new Date(fresh.occupiedUntil),
        durationMinutes: fresh.durationMinutes,
        priceCents: fresh.priceCents,
        bufferMinutes: lastLine.bufferAfterMinutes + fresh.gapMinutes,
        status,
        commercialStatus: statuses.commercialStatus,
        fulfillmentStatus: statuses.fulfillmentStatus,
        snapshotStatus: "complete",
        currency: fresh.currency,
        policySnapshot: fresh.policy as unknown as Prisma.InputJsonValue,
        pendingExpiresAt,
        version: 1,
        source: fresh.request.source,
        customerNotes: fresh.request.customerNotes ?? null,
        internalNotes: fresh.request.internalNotes ?? null,
        packId: fresh.packId,
        seriesId: input.seriesId ?? null,
        occurrenceKey: input.occurrenceKey ?? null,
        quoteHash: fresh.quoteHash,
        quoteVersion: fresh.version,
        createdByUserId: input.actor.userId ?? null,
      },
    });
    for (const line of fresh.lines) {
      const item = await tx.bookingItem.create({
        data: {
          bookingId: created.id,
          serviceId: line.serviceId,
          variantId: line.variantId,
          staffId: fresh.staffId,
          order: line.order,
          startsAt: new Date(line.startsAt),
          endsAt: new Date(line.endsAt),
          originalStartsAt: new Date(line.startsAt),
          originalEndsAt: new Date(line.endsAt),
          durationMinutes: line.durationMinutes,
          bufferBeforeMinutes: line.bufferBeforeMinutes,
          bufferAfterMinutes: line.bufferAfterMinutes,
          gapMinutes: line.gapMinutes,
          priceCents: line.priceCents,
          currency: line.currency,
          serviceNameSnapshot: line.serviceName,
          staffNameSnapshot: fresh.staffName,
          policySnapshot: fresh.policy as unknown as Prisma.InputJsonValue,
          snapshotStatus: "complete",
          fulfillment: statuses.fulfillmentStatus === "cancelled" ? "scheduled" : "scheduled",
          version: 1,
          createdAt: now,
          updatedAt: now,
        },
        select: { id: true },
      });
      await tx.staffAllocation.create({
        data: {
          bookingId: created.id,
          bookingItemId: item.id,
          staffId: fresh.staffId,
          occupiedFrom: new Date(line.occupiedFrom),
          occupiedUntil: new Date(line.allocationUntil),
          createdAt: now,
          updatedAt: now,
        },
      });
      await allocateResourcesForBookingItem(tx, {
        bookingId: created.id,
        bookingItemId: item.id,
        serviceId: line.serviceId,
        variantId: line.variantId,
        occupiedFrom: new Date(line.occupiedFrom),
        occupiedUntil: new Date(line.allocationUntil),
        timezone,
        actor: input.actor,
      });
    }
    await tx.bookingEnvelope.create({
      data: {
        bookingId: created.id,
        envelopeFrom: new Date(firstLine.occupiedFrom),
        envelopeUntil: new Date(fresh.occupiedUntil),
        gapMinutes: fresh.gapMinutes,
        snapshotStatus: "complete",
        createdAt: now,
        updatedAt: now,
      },
    });
    await tx.bookingEvent.create({
      data: {
        bookingId: created.id,
        type: "created",
        actor: input.actor.type,
        actorUserId: input.actor.userId ?? null,
        toStartsAt: created.startsAt,
        reason: "Reserva creada",
        createdAt: now,
      },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.bookingCreated,
      entityType: "Booking",
      entityId: created.id,
      bookingId: created.id,
      actor: input.actor,
      reason: "Reserva creada desde cotización",
      newValues: {
        status: created.status,
        startsAt: created.startsAt,
        endsAt: created.endsAt,
        occupiedUntil: created.occupiedUntil,
        durationMinutes: created.durationMinutes,
        priceCents: created.priceCents,
        currency: created.currency,
        quoteHash: fresh.quoteHash,
        quoteVersion: fresh.version,
        packId: fresh.packId,
      },
      customerVisible: true,
      createdAt: now,
    });
    await enqueueBookingNotification(tx, created.id, "booking_created", { now });
    if (idempotencyKey) {
      await tx.idempotencyRecord.create({
        data: {
          scope: "booking.quote",
          key: idempotencyKey,
          actorKey: input.actor.userId ?? null,
          requestHash,
          resultJson: { bookingId: created.id },
          expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS),
        },
      });
    }
    return created;
  }
}

export interface RescheduleQuoteBookingInput {
  bookingId: string;
  startsAt: Date;
  actor: AuditActorInput;
  now?: Date;
}

export async function rescheduleQuoteBooking(
  input: RescheduleQuoteBookingInput,
) {
  return prisma.$transaction((tx) => rescheduleQuoteBookingInTx(tx, input));
}

export async function rescheduleQuoteBookingInTx(
  tx: Prisma.TransactionClient,
  input: RescheduleQuoteBookingInput,
) {
  const now = input.now ?? new Date();
  {
    const initial = await tx.booking.findUnique({
      where: { id: input.bookingId },
      include: { items: { orderBy: { order: "asc" } } },
    });
    if (!initial || initial.items.length === 0) {
      throw new BookingError("Reserva no encontrada.", "invalid");
    }
    if (!initial.staffId) {
      throw new BookingError("La reserva no tiene profesional.", "unavailable");
    }
    const request: BookingQuoteRequest = {
      customerId: initial.customerId,
      staffId: initial.staffId,
      startsAt: input.startsAt.toISOString(),
      source: initial.source,
      items: initial.items.map((item) => ({
        serviceId: item.serviceId,
        variantId: item.variantId ?? null,
        quantity: 1,
      })),
    };
    const quote = await buildBookingQuote(tx, request);
    await lockOccupancyScopes(tx, [
      { type: "Staff", id: initial.staffId },
    ]);
    const locked = await tx.booking.findUniqueOrThrow({
      where: { id: input.bookingId },
      include: { items: { orderBy: { order: "asc" } } },
    });
    const ranges = quote.lines.map((line) => ({
      from: new Date(line.occupiedFrom),
      to: new Date(line.allocationUntil),
    }));
    const conflict = await tx.staffAllocation.findFirst({
      where: {
        staffId: initial.staffId,
        bookingId: { not: initial.id },
        releasedAt: null,
        OR: ranges.map((range) => ({
          occupiedFrom: { lt: range.to },
          occupiedUntil: { gt: range.from },
        })),
      },
      select: { id: true },
    });
    if (conflict) {
      throw new BookingError("La nueva franja se solapa con otra ocupación.", "conflict");
    }
    const bookingConflict = await tx.booking.findFirst({
      where: {
        staffId: initial.staffId,
        id: { not: initial.id },
        status: { notIn: ["cancelled", "expired"] },
        startsAt: { lt: new Date(quote.occupiedUntil) },
        occupiedUntil: { gt: new Date(quote.lines[0]!.occupiedFrom) },
      },
      select: { id: true },
    });
    if (bookingConflict) {
      throw new BookingError("La nueva franja se solapa con otra reserva.", "conflict");
    }
    await releaseResourcesForBooking(tx, {
      bookingId: initial.id,
      now,
      reason: "Reprogramada",
    });
    // Multi-item: se reemplazan las allocations activas en bloque para evitar
    // solapes transitorios con la GiST al mover item por item.
    await tx.staffAllocation.deleteMany({
      where: { bookingId: initial.id },
    });
    const settingsRow = await tx.businessSettings.findUnique({
      where: { id: 1 },
      select: { timezone: true },
    });
    const timezone = settingsRow?.timezone ?? "Europe/Madrid";
    for (const [index, line] of quote.lines.entries()) {
      const item = locked.items[index];
      if (!item) continue;
      await tx.bookingItem.update({
        where: { id: item.id },
        data: {
          startsAt: new Date(line.startsAt),
          endsAt: new Date(line.endsAt),
          version: { increment: 1 },
        },
      });
      await tx.staffAllocation.create({
        data: {
          bookingId: initial.id,
          bookingItemId: item.id,
          staffId: initial.staffId!,
          occupiedFrom: new Date(line.occupiedFrom),
          occupiedUntil: new Date(line.allocationUntil),
          createdAt: now,
          updatedAt: now,
        },
      });
      await allocateResourcesForBookingItem(tx, {
        bookingId: initial.id,
        bookingItemId: item.id,
        serviceId: line.serviceId,
        variantId: line.variantId,
        occupiedFrom: new Date(line.occupiedFrom),
        occupiedUntil: new Date(line.allocationUntil),
        timezone,
        actor: input.actor,
      });
    }
    await tx.bookingEnvelope.update({
      where: { bookingId: initial.id },
      data: {
        envelopeFrom: new Date(quote.lines[0]!.occupiedFrom),
        envelopeUntil: new Date(quote.occupiedUntil),
        gapMinutes: quote.gapMinutes,
      },
    });
    const end = quote.lines[quote.lines.length - 1]!;
    const updated = await tx.booking.update({
      where: { id: initial.id },
      data: {
        startsAt: new Date(quote.startsAt),
        endsAt: new Date(quote.endsAt),
        occupiedUntil: new Date(quote.occupiedUntil),
        bufferMinutes: end.bufferAfterMinutes + quote.gapMinutes,
        version: { increment: 1 },
        quoteHash: quote.quoteHash,
      },
    });
    await tx.bookingEvent.create({
      data: {
        bookingId: initial.id,
        type: "modified",
        actor: input.actor.type,
        actorUserId: input.actor.userId ?? null,
        fromStartsAt: locked.startsAt,
        toStartsAt: updated.startsAt,
        reason: "Reprogramada",
        createdAt: now,
      },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.bookingRescheduled,
      entityType: "Booking",
      entityId: initial.id,
      bookingId: initial.id,
      actor: input.actor,
      oldValues: {
        startsAt: locked.startsAt,
        endsAt: locked.endsAt,
        occupiedUntil: locked.occupiedUntil,
        version: locked.version,
      },
      newValues: {
        startsAt: updated.startsAt,
        endsAt: updated.endsAt,
        occupiedUntil: updated.occupiedUntil,
        version: updated.version,
      },
      customerVisible: true,
      createdAt: now,
    });
    await notifyWaitlistBestEffort(tx, {
      startsAt: locked.startsAt,
      endsAt: locked.occupiedUntil,
      staffId: initial.staffId,
      serviceId: initial.serviceId,
      now,
      actorUserId: input.actor.userId ?? null,
    });
    await enqueueBookingNotification(tx, initial.id, "booking_modified", { now });
    return updated;
  }
}


export interface ChangeBookingTermsInput {
  bookingId: string;
  actor: AuditActorInput;
  staffId?: string | null;
  items?: readonly QuoteItemRequest[] | null;
  packId?: string | null;
  variantId?: string | null;
  startsAt?: Date | null;
  now?: Date;
  idempotencyKey?: string | null;
}

/**
 * Cambia profesional, servicios/variante/pack y/o inicio de una reserva activa
 * recotizando con las condiciones nuevas, de forma atómica: revalida agenda,
 * ocupación, recursos y política; reemplaza items/allocations/envelope; audita
 * `booking.terms_changed` y libera el hueco antiguo a lista de espera.
 */
export async function changeBookingTerms(input: ChangeBookingTermsInput) {
  const now = input.now ?? new Date();
  try {
    return await prisma.$transaction(async (tx) => {
      const initial = await tx.booking.findUnique({
        where: { id: input.bookingId },
        include: { items: { orderBy: [{ order: "asc" }, { id: "asc" }] } },
      });
      if (!initial || initial.items.length === 0) {
        throw new BookingError("Reserva no encontrada.", "invalid");
      }
      if (initial.status !== "pending" && initial.status !== "confirmed") {
        throw new BookingError(
          "Solo se pueden cambiar condiciones de reservas pendientes o confirmadas.",
          "unavailable",
        );
      }
      if (initial.items.some((item) => item.fulfillment === "cancelled")) {
        throw new BookingError(
          "No se pueden cambiar condiciones de una reserva con items ya cancelados.",
          "conflict",
        );
      }
      if (input.idempotencyKey) {
        const existing = await tx.idempotencyRecord.findUnique({
          where: {
            scope_key: { scope: "booking.terms", key: input.idempotencyKey },
          },
          select: { requestHash: true, resultJson: true },
        });
        if (existing) {
          const bookingId = (existing.resultJson as { bookingId?: string } | null)
            ?.bookingId;
          const booking = bookingId
            ? await tx.booking.findUnique({ where: { id: bookingId } })
            : null;
          if (!booking) {
            throw new BookingError("Reserva idempotente no encontrada.", "conflict");
          }
          return booking;
        }
      }
      const targetStaffId = input.staffId ?? initial.staffId;
      if (!targetStaffId) {
        throw new BookingError(
          "La reserva necesita un profesional para cambiar condiciones.",
          "unavailable",
        );
      }
      const baseItems: QuoteItemRequest[] = input.packId
        ? []
        : (input.items && input.items.length > 0
            ? [...input.items]
            : initial.items.map((item) => ({
                serviceId: item.serviceId,
                variantId: item.variantId ?? null,
                quantity: 1,
              })));
      if (
        input.variantId !== undefined &&
        input.variantId !== null &&
        baseItems.length > 0
      ) {
        baseItems[0] = { ...baseItems[0]!, variantId: input.variantId };
      }
      if (baseItems.length === 0 && !input.packId) {
        throw new BookingError("La reserva necesita al menos un servicio.", "invalid");
      }
      const startsAt = input.startsAt ?? initial.startsAt;
      const request: BookingQuoteRequest = {
        customerId: initial.customerId,
        staffId: targetStaffId,
        ...(input.packId
          ? { packId: input.packId }
          : { items: baseItems }),
        startsAt: startsAt.toISOString(),
        source: initial.source,
        customerNotes: initial.customerNotes,
        internalNotes: initial.internalNotes,
      };
      const quote = await buildBookingQuote(tx, request);
      const scopes = new Map<string, { type: "Staff"; id: string }>();
      if (initial.staffId) {
        scopes.set(`Staff:${initial.staffId}`, {
          type: "Staff",
          id: initial.staffId,
        });
      }
      scopes.set(`Staff:${targetStaffId}`, {
        type: "Staff",
        id: targetStaffId,
      });
      await lockOccupancyScopes(tx, [...scopes.values()]);
      await expireExpiredHolds(tx, now);
      await assertQuoteAvailability(tx, quote, now, initial.id);
      const oldResourceIds = [
        ...new Set(
          (
            await Promise.all([
              tx.resourceExclusiveAllocation.findMany({
                where: { bookingId: initial.id, releasedAt: null },
                select: { resourceId: true },
              }),
              tx.resourceSharedUsage.findMany({
                where: { bookingId: initial.id, releasedAt: null },
                select: { resourceId: true },
              }),
            ])
          )
            .flat()
            .map((row) => row.resourceId),
        ),
      ];
      const settings = await tx.businessSettings.findUnique({
        where: { id: 1 },
        select: { timezone: true },
      });
      const timezone = settings?.timezone ?? "Europe/Madrid";
      await releaseResourcesForBooking(tx, {
        bookingId: initial.id,
        now,
        reason: "Condiciones modificadas",
      });
      await tx.staffAllocation.deleteMany({ where: { bookingId: initial.id } });
      await tx.bookingGap.deleteMany({ where: { bookingId: initial.id } });
      await tx.bookingItem.deleteMany({ where: { bookingId: initial.id } });
      for (const line of quote.lines) {
        const item = await tx.bookingItem.create({
          data: {
            bookingId: initial.id,
            serviceId: line.serviceId,
            variantId: line.variantId,
            staffId: targetStaffId,
            order: line.order,
            startsAt: new Date(line.startsAt),
            endsAt: new Date(line.endsAt),
            originalStartsAt: new Date(line.startsAt),
            originalEndsAt: new Date(line.endsAt),
            durationMinutes: line.durationMinutes,
            bufferBeforeMinutes: line.bufferBeforeMinutes,
            bufferAfterMinutes: line.bufferAfterMinutes,
            gapMinutes: line.gapMinutes,
            priceCents: line.priceCents,
            currency: line.currency,
            serviceNameSnapshot: line.serviceName,
            staffNameSnapshot: quote.staffName,
            policySnapshot: quote.policy as unknown as Prisma.InputJsonValue,
            snapshotStatus: "complete",
            fulfillment: "scheduled",
            version: 1,
            createdAt: now,
            updatedAt: now,
          },
          select: { id: true },
        });
        await tx.staffAllocation.create({
          data: {
            bookingId: initial.id,
            bookingItemId: item.id,
            staffId: targetStaffId,
            occupiedFrom: new Date(line.occupiedFrom),
            occupiedUntil: new Date(line.allocationUntil),
            createdAt: now,
            updatedAt: now,
          },
        });
        await allocateResourcesForBookingItem(tx, {
          bookingId: initial.id,
          bookingItemId: item.id,
          serviceId: line.serviceId,
          variantId: line.variantId,
          occupiedFrom: new Date(line.occupiedFrom),
          occupiedUntil: new Date(line.allocationUntil),
          timezone,
          actor: input.actor,
        });
      }
      const firstLine = quote.lines[0]!;
      const lastLine = quote.lines[quote.lines.length - 1]!;
      await tx.bookingEnvelope.updateMany({
        where: { bookingId: initial.id },
        data: {
          envelopeFrom: new Date(firstLine.occupiedFrom),
          envelopeUntil: new Date(quote.occupiedUntil),
          gapMinutes: quote.gapMinutes,
          snapshotStatus: "complete",
        },
      });
      const updated = await tx.booking.update({
        where: { id: initial.id },
        data: {
          staffId: targetStaffId,
          serviceId: firstLine.serviceId,
          startsAt: new Date(quote.startsAt),
          endsAt: new Date(quote.endsAt),
          occupiedUntil: new Date(quote.occupiedUntil),
          durationMinutes: quote.durationMinutes,
          priceCents: quote.priceCents,
          bufferMinutes: lastLine.bufferAfterMinutes + quote.gapMinutes,
          packId: quote.packId,
          quoteHash: quote.quoteHash,
          quoteVersion: { increment: 1 },
          policySnapshot: quote.policy as unknown as Prisma.InputJsonValue,
          occupancyExempt: false,
          version: { increment: 1 },
        },
      });
      await tx.bookingEvent.create({
        data: {
          bookingId: initial.id,
          type: "modified",
          actor: input.actor.type,
          actorUserId: input.actor.userId ?? null,
          fromStartsAt: initial.startsAt,
          toStartsAt: updated.startsAt,
          reason: "Condiciones modificadas",
          createdAt: now,
        },
      });
      await writeAuditEvent(tx, {
        eventType: AUDIT_EVENT_TYPES.bookingTermsChanged,
        entityType: "Booking",
        entityId: initial.id,
        bookingId: initial.id,
        actor: input.actor,
        reason: "Cambio de condiciones de la reserva",
        oldValues: {
          staffId: initial.staffId,
          serviceId: initial.serviceId,
          startsAt: initial.startsAt,
          endsAt: initial.endsAt,
          occupiedUntil: initial.occupiedUntil,
          priceCents: initial.priceCents,
          durationMinutes: initial.durationMinutes,
          version: initial.version,
        },
        newValues: {
          staffId: updated.staffId,
          serviceId: updated.serviceId,
          startsAt: updated.startsAt,
          endsAt: updated.endsAt,
          occupiedUntil: updated.occupiedUntil,
          priceCents: updated.priceCents,
          durationMinutes: updated.durationMinutes,
          version: updated.version,
          quoteHash: quote.quoteHash,
          quoteVersion: quote.version,
        },
        customerVisible: true,
        createdAt: now,
      });
      await notifyWaitlistBestEffort(tx, {
        startsAt: initial.startsAt,
        endsAt: initial.occupiedUntil,
        staffId: initial.staffId,
        serviceId: initial.serviceId,
        resourceIds: oldResourceIds,
        now,
        actorUserId: input.actor.userId ?? null,
      });
      await enqueueBookingNotification(tx, initial.id, "booking_modified", { now });
      if (input.idempotencyKey) {
        await tx.idempotencyRecord.create({
          data: {
            scope: "booking.terms",
            key: input.idempotencyKey,
            actorKey: input.actor.userId ?? null,
            requestHash: hashIdempotencyRequest({
              bookingId: initial.id,
              staffId: targetStaffId,
              startsAt: startsAt.toISOString(),
              items: baseItems,
              packId: input.packId ?? null,
            }),
            resultJson: { bookingId: updated.id },
            expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS),
          },
        });
      }
      return updated;
    });
  } catch (error) {
    if (error instanceof BookingError) throw error;
    if (isExclusionViolation(error)) {
      throw new BookingError(
        "La nueva condición se solapa con otra ocupación. Vuelve a intentarlo.",
        "conflict",
      );
    }
    throw error;
  }
}

export function quotePreviewSummary(quote: BookingQuote) {
  return {
    lines: quote.lines.length,
    startsAt: quote.startsAt,
    endsAt: quote.endsAt,
    occupiedUntil: quote.occupiedUntil,
    priceCents: quote.priceCents,
    quoteHash: quote.quoteHash,
    policy: quote.policy,
  };
}

export async function actorForPanelUser(userId: string, role?: string | null) {
  const actor = await resolveAuditActor(prisma, {
    actorUserId: userId,
    actorRole: role ?? null,
    channel: "panel",
  });
  return actor;
}
