import type {
  Prisma,
  PrismaClient,
  WaitlistEntry,
  WaitlistOffer,
} from "@prisma/client";
import { Temporal } from "@js-temporal/polyfill";

import { createHash, randomBytes } from "node:crypto";
import { prisma } from "../lib/prisma";
import {
  createInternalNotification,
  dismissInternalNotificationsByDedupePrefix,
} from "../lib/notification-internal";
import {
  AUDIT_EVENT_TYPES,
  resolveAuditActor,
  writeAuditEvent,
  type AuditActorInput,
} from "./audit";
import { BookingError } from "./booking-error";
import {
  buildBookingQuote,
  confirmBookingQuoteInTx,
} from "./booking-quote";
import { isExclusionViolation } from "./db-errors";
import { createResourceOnlyBookingInTx } from "./resources";
import { enrollGroupSessionInTx } from "./group-sessions";
import { requireUserPermission } from "./rbac";

type DbClient = Prisma.TransactionClient | PrismaClient;

const ACTIVE_SEAT_STATUSES = ["held", "booked", "attended", "no_show"] as const;

function toDateOnly(value: string | Date | null | undefined): Date | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      throw new BookingError("Fecha de preferencia no válida.", "invalid");
    }
    return new Date(`${value}T00:00:00.000Z`);
  }
  if (Number.isNaN(value.getTime())) {
    throw new BookingError("Fecha de preferencia no válida.", "invalid");
  }
  return new Date(
    Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()),
  );
}

function localSlotParts(
  slot: Date,
  timezone: string,
): { date: string; minute: number } {
  const zoned = Temporal.Instant.fromEpochMilliseconds(
    slot.getTime(),
  ).toZonedDateTimeISO(timezone);
  return {
    date: zoned.toPlainDate().toString(),
    minute: zoned.hour * 60 + zoned.minute,
  };
}

function entryMatchesSlot(
  entry: WaitlistEntry,
  slot: {
    startsAt: Date;
    endsAt: Date;
    serviceId?: string | null;
    staffId?: string | null;
    resourceId?: string | null;
    sessionId?: string | null;
    available: number;
    timezone: string;
  },
): boolean {
  if (entry.status !== "waiting") return false;
  if (entry.partySize > slot.available) return false;
  const parts = localSlotParts(slot.startsAt, slot.timezone);
  if (entry.preferredDateFrom) {
    const from = entry.preferredDateFrom.toISOString().slice(0, 10);
    if (parts.date < from) return false;
  }
  if (entry.preferredDateTo) {
    const to = entry.preferredDateTo.toISOString().slice(0, 10);
    if (parts.date > to) return false;
  }
  const endParts = localSlotParts(new Date(slot.endsAt.getTime() - 1), slot.timezone);
  const slotStartMinute = parts.minute;
  const slotEndMinute = endParts.date === parts.date ? endParts.minute : 1440;
  if (
    entry.preferredTimeFrom !== null &&
    slotEndMinute < entry.preferredTimeFrom
  ) {
    return false;
  }
  if (
    entry.preferredTimeTo !== null &&
    slotStartMinute > entry.preferredTimeTo
  ) {
    return false;
  }
  if (entry.targetType === "service") {
    if (!slot.serviceId || entry.serviceId !== slot.serviceId) return false;
    if (entry.staffId && slot.staffId && entry.staffId !== slot.staffId) {
      return false;
    }
    return true;
  }
  if (entry.targetType === "resource") {
    if (!slot.resourceId || entry.resourceId !== slot.resourceId) return false;
    return true;
  }
  if (entry.targetType === "group_session") {
    return Boolean(slot.sessionId) && entry.sessionId === slot.sessionId;
  }
  return false;
}

function requestKeyFor(targetType: string, row: {
  serviceId?: string | null;
  resourceId?: string | null;
  sessionId?: string | null;
}): string {
  if (targetType === "service") return `service:${row.serviceId}`;
  if (targetType === "resource") return `resource:${row.resourceId}`;
  return `session:${row.sessionId}`;
}

export interface CreateWaitlistEntryInput {
  customerId?: string | null;
  guestName?: string | null;
  guestPhone?: string | null;
  guestEmail?: string | null;
  targetType: "service" | "resource" | "group_session";
  serviceId?: string | null;
  resourceId?: string | null;
  sessionId?: string | null;
  staffId?: string | null;
  preferredDateFrom?: string | Date | null;
  preferredDateTo?: string | Date | null;
  preferredTimeFrom?: number | null;
  preferredTimeTo?: number | null;
  partySize?: number;
  notes?: string | null;
  actorUserId?: string | null;
  actor?: AuditActorInput | null;
  now?: Date;
}

export async function createWaitlistEntry(
  input: CreateWaitlistEntryInput,
): Promise<WaitlistEntry> {
  const now = input.now ?? new Date();
  if (!input.customerId) {
    if (!input.guestName?.trim()) {
      throw new BookingError(
        "La entrada necesita un cliente o un nombre de invitado.",
        "invalid",
      );
    }
  }
  const partySize = input.partySize ?? 1;
  if (!Number.isInteger(partySize) || partySize < 1) {
    throw new BookingError("El número de personas no es válido.", "invalid");
  }
  const targetId =
    input.targetType === "service"
      ? input.serviceId
      : input.targetType === "resource"
        ? input.resourceId
        : input.sessionId;
  if (!targetId) {
    throw new BookingError("Falta el destino de la lista de espera.", "invalid");
  }
  if (
    input.preferredTimeFrom !== null &&
    input.preferredTimeFrom !== undefined &&
    (input.preferredTimeFrom < 0 || input.preferredTimeFrom > 1440)
  ) {
    throw new BookingError("Hora preferida no válida.", "invalid");
  }
  if (
    input.preferredTimeTo !== null &&
    input.preferredTimeTo !== undefined &&
    (input.preferredTimeTo < 0 || input.preferredTimeTo > 1440)
  ) {
    throw new BookingError("Hora preferida no válida.", "invalid");
  }
  const dateFrom = toDateOnly(input.preferredDateFrom);
  const dateTo = toDateOnly(input.preferredDateTo);
  if (dateFrom && dateTo && dateFrom > dateTo) {
    throw new BookingError(
      "El rango de fechas preferido no es válido.",
      "invalid",
    );
  }
  return prisma.$transaction(async (tx) => {
    if (input.actorUserId) {
      await requireUserPermission(tx, input.actorUserId, "booking.manage");
    }
    if (input.customerId) {
      const customer = await tx.customer.findUnique({
        where: { id: input.customerId },
        select: { id: true, active: true },
      });
      if (!customer || !customer.active) {
        throw new BookingError("El cliente no está activo.", "invalid");
      }
    }
    if (input.targetType === "service") {
      const service = await tx.service.findUnique({
        where: { id: targetId },
        select: { id: true },
      });
      if (!service) throw new BookingError("Servicio no encontrado.", "invalid");
    } else if (input.targetType === "resource") {
      const resource = await tx.resource.findUnique({
        where: { id: targetId },
        select: { id: true },
      });
      if (!resource) throw new BookingError("Recurso no encontrado.", "invalid");
    } else {
      const session = await tx.groupSession.findUnique({
        where: { id: targetId },
        select: { id: true },
      });
      if (!session) throw new BookingError("Sesión no encontrada.", "invalid");
    }
    const row = await tx.waitlistEntry.create({
      data: {
        customerId: input.customerId ?? null,
        guestName: input.guestName?.trim().slice(0, 160) || null,
        guestPhone: input.guestPhone?.trim().slice(0, 40) || null,
        guestEmail: input.guestEmail?.trim().slice(0, 254) || null,
        targetType: input.targetType,
        serviceId: input.targetType === "service" ? targetId : null,
        resourceId: input.targetType === "resource" ? targetId : null,
        sessionId: input.targetType === "group_session" ? targetId : null,
        staffId: input.staffId ?? null,
        preferredDateFrom: dateFrom,
        preferredDateTo: dateTo,
        preferredTimeFrom: input.preferredTimeFrom ?? null,
        preferredTimeTo: input.preferredTimeTo ?? null,
        partySize,
        status: "waiting",
        notes: input.notes?.trim().slice(0, 1000) || null,
      },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.waitlistCreated,
      entityType: "WaitlistEntry",
      entityId: row.id,
      actor:
        input.actor ??
        (await resolveAuditActor(tx, {
          actorUserId: input.actorUserId ?? null,
          actorType: input.actorUserId ? "admin" : "system",
          channel: input.actorUserId ? "panel" : "web",
        })),
      reason: "Entrada en lista de espera",
      newValues: {
        targetType: row.targetType,
        requestKey: requestKeyFor(row.targetType, row),
        partySize: row.partySize,
        staffId: row.staffId,
      },
      customerVisible: false,
      createdAt: now,
    });
    return row;
  });
}

/**
 * Lock order for entry-scoped waitlist mutations: entry first, then its
 * offers (by id). Conversion, decline, cancel and expiry all use it so
 * concurrent callers cannot deadlock by acquiring rows in opposite order.
 * Only meaningful inside a transaction; with the global client each SELECT
 * autocommits, in which case callers rely on the conditional updates below.
 */
async function lockWaitlistEntryThenOffers(
  db: DbClient,
  entryId: string,
  offerId?: string,
): Promise<void> {
  await db.$queryRaw`SELECT "id" FROM "WaitlistEntry" WHERE "id" = ${entryId} FOR UPDATE`;
  if (offerId) {
    await db.$queryRaw`SELECT "id" FROM "WaitlistOffer" WHERE "id" = ${offerId} FOR UPDATE`;
  } else {
    await db.$queryRaw`SELECT "id" FROM "WaitlistOffer" WHERE "entryId" = ${entryId} ORDER BY "id" FOR UPDATE`;
  }
}

export async function expireExpiredWaitlistOffers(
  db: DbClient,
  now: Date,
): Promise<number> {
  const expired = await db.waitlistOffer.findMany({
    where: { status: "active", expiresAt: { lte: now } },
    select: { id: true, entryId: true },
    orderBy: [{ entryId: "asc" }, { id: "asc" }],
  });
  let expiredCount = 0;
  const touchedEntries = new Set<string>();
  for (const offer of expired) {
    // A conversion may win the race before this call (global client) or
    // hold the row locks (transactional caller); the conditional update is
    // the authority either way, so never overwrite a non-active offer.
    const result = await db.waitlistOffer.updateMany({
      where: { id: offer.id, status: "active", expiresAt: { lte: now } },
      data: { status: "expired" },
    });
    if (result.count !== 1) continue;
    expiredCount += 1;
    touchedEntries.add(offer.entryId);
    await dismissInternalNotificationsByDedupePrefix(
      db,
      `waitlist_offer:${offer.id}:`,
      now,
    );
  }
  for (const entryId of touchedEntries) {
    const stillActive = await db.waitlistOffer.count({
      where: { entryId, status: "active" },
    });
    if (stillActive === 0) {
      await db.waitlistEntry.updateMany({
        where: { id: entryId, status: "offered" },
        data: { status: "waiting", offerExpiresAt: null },
      });
    }
  }
  return expiredCount;
}

async function availableForSlot(
  tx: Prisma.TransactionClient,
  slot: {
    serviceId?: string | null;
    staffId?: string | null;
    resourceId?: string | null;
    sessionId?: string | null;
    startsAt: Date;
    endsAt: Date;
  },
): Promise<number> {
  if (slot.sessionId) {
    const session = await tx.groupSession.findUnique({
      where: { id: slot.sessionId },
      select: { capacityMax: true, active: true, archivedAt: true, seats: { select: { status: true } } },
    });
    if (!session || !session.active || session.archivedAt) return 0;
    const occupied = session.seats.filter((seat) =>
      (ACTIVE_SEAT_STATUSES as readonly string[]).includes(seat.status),
    ).length;
    return Math.max(0, session.capacityMax - occupied);
  }
  if (slot.resourceId) {
    const resource = await tx.resource.findUnique({
      where: { id: slot.resourceId },
      select: { id: true, active: true, archivedAt: true, kind: true, capacity: true },
    });
    if (!resource || !resource.active || resource.archivedAt) return 0;
    if (resource.kind === "exclusive") {
      const busy =
        (await tx.resourceExclusiveAllocation.count({
          where: {
            resourceId: resource.id,
            releasedAt: null,
            occupiedFrom: { lt: slot.endsAt },
            occupiedUntil: { gt: slot.startsAt },
          },
        })) +
        (await tx.resourceSharedUsage.count({
          where: {
            resourceId: resource.id,
            releasedAt: null,
            startsAt: { lt: slot.endsAt },
            endsAt: { gt: slot.startsAt },
          },
        }));
      return busy > 0 ? 0 : 1;
    }
    const usages = await tx.resourceSharedUsage.findMany({
      where: {
        resourceId: resource.id,
        releasedAt: null,
        startsAt: { lt: slot.endsAt },
        endsAt: { gt: slot.startsAt },
      },
      select: { startsAt: true, endsAt: true, quantity: true },
    });
    const events: Array<{ time: number; delta: number }> = [
      { time: slot.startsAt.getTime(), delta: 1 },
      { time: slot.endsAt.getTime(), delta: -1 },
    ];
    for (const usage of usages) {
      events.push({ time: usage.startsAt.getTime(), delta: usage.quantity });
      events.push({ time: usage.endsAt.getTime(), delta: -usage.quantity });
    }
    events.sort((a, b) => a.time - b.time || a.delta - b.delta);
    let current = 0;
    let peak = 0;
    for (const event of events) {
      current += event.delta;
      if (current > peak) peak = current;
    }
    return Math.max(0, resource.capacity - peak);
  }
  if (slot.staffId) {
    // Ocupación = StaffAllocation activas + BookingGap no liberados; sin
    // consultas legacy ni doble conteo (un item cancelado libera allocation y
    // solo puede dejar gap en un hueco interno distinto).
    const busy =
      (await tx.staffAllocation.count({
        where: {
          staffId: slot.staffId,
          releasedAt: null,
          occupiedFrom: { lt: slot.endsAt },
          occupiedUntil: { gt: slot.startsAt },
        },
      })) +
      (await tx.bookingGap.count({
        where: {
          staffId: slot.staffId,
          releasedAt: null,
          startsAt: { lt: slot.endsAt },
          endsAt: { gt: slot.startsAt },
        },
      }));
    return busy > 0 ? 0 : 1;
  }
  return 0;
}

export interface FreedSlotInput {
  startsAt: Date;
  endsAt: Date;
  serviceId?: string | null;
  staffId?: string | null;
  resourceIds?: readonly string[];
  sessionId?: string | null;
  now?: Date;
  actorUserId?: string | null;
}

/**
 * Detecta disponibilidad liberada y crea ofertas FIFO para las entradas que
 * encajan. La oferta NO bloquea plaza, NO crea reserva y NO asigna nada
 * automáticamente. Solo una oferta activa por entrada y hueco.
 */
export async function notifyWaitlistForFreedCapacity(
  tx: Prisma.TransactionClient,
  input: FreedSlotInput,
): Promise<WaitlistOffer[]> {
  const now = input.now ?? new Date();
  // Serialize selection across freed slots; skip-locked would violate FIFO.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(1947312081, 1)`;
  await expireExpiredWaitlistOffers(tx, now);
  const settings = await tx.businessSettings.findUnique({
    where: { id: 1 },
    select: { timezone: true, waitlistOfferMinutes: true },
  });
  const timezone = settings?.timezone ?? "Europe/Madrid";
  const offerMinutes = settings?.waitlistOfferMinutes ?? 30;
  const expiresAt = new Date(now.getTime() + offerMinutes * 60_000);
  const slots: Array<{
    startsAt: Date;
    endsAt: Date;
    serviceId?: string | null;
    staffId?: string | null;
    resourceId?: string | null;
    sessionId?: string | null;
    available: number;
    timezone: string;
  }> = [];

  if (input.sessionId) {
    const available = await availableForSlot(tx, {
      sessionId: input.sessionId,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
    });
    if (available > 0) {
      slots.push({
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        sessionId: input.sessionId,
        available,
        timezone,
      });
    }
  }
  if (input.staffId) {
    const available = await availableForSlot(tx, {
      staffId: input.staffId,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
    });
    if (available > 0) {
      slots.push({
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        staffId: input.staffId,
        serviceId: input.serviceId ?? null,
        available,
        timezone,
      });
    }
  }
  for (const resourceId of input.resourceIds ?? []) {
    const available = await availableForSlot(tx, {
      resourceId,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
    });
    if (available > 0) {
      slots.push({
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        resourceId,
        available,
        timezone,
      });
    }
  }
  if (slots.length === 0) return [];

  const offers: WaitlistOffer[] = [];
  const alreadyOffered = new Set<string>();
  for (const slot of slots) {
    let cursor: { createdAt: Date; id: string } | undefined;
    let found = false;
    while (!found) {
    const candidates = await tx.waitlistEntry.findMany({
      where: {
        status: "waiting",
        ...(cursor ? { OR: [
          { createdAt: { gt: cursor.createdAt } },
          { createdAt: cursor.createdAt, id: { gt: cursor.id } },
        ] } : {}),
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: 100,
    });
    if (candidates.length === 0) break;
    const last = candidates[candidates.length - 1];
    cursor = { createdAt: last.createdAt, id: last.id };
    for (const entry of candidates) {
      if (alreadyOffered.has(entry.id)) continue;
      if (!entryMatchesSlot(entry, slot)) continue;
      const activeOffer = await tx.waitlistOffer.findFirst({
        where: {
          entryId: entry.id,
          status: "active",
          startsAt: slot.startsAt,
          endsAt: slot.endsAt,
          ...(slot.sessionId ? { sessionId: slot.sessionId } : {}),
          ...(slot.resourceId ? { resourceId: slot.resourceId } : {}),
          ...(slot.staffId ? { staffId: slot.staffId } : {}),
        },
        select: { id: true },
      });
      if (activeOffer) continue;
      const reserved = await tx.waitlistEntry.updateMany({
        where: { id: entry.id, status: "waiting" },
        data: { status: "offered", offerExpiresAt: expiresAt },
      });
      if (reserved.count !== 1) continue;
      const offer = await tx.waitlistOffer.create({
        data: {
          entryId: entry.id,
          startsAt: slot.startsAt,
          endsAt: slot.endsAt,
          staffId: slot.staffId ?? null,
          resourceId: slot.resourceId ?? null,
          sessionId: slot.sessionId ?? null,
          expiresAt,
          status: "active",
        },
      });
      await writeAuditEvent(tx, {
        eventType: AUDIT_EVENT_TYPES.waitlistOffered,
        entityType: "WaitlistEntry",
        entityId: entry.id,
        actor: await resolveAuditActor(tx, {
          actorUserId: input.actorUserId ?? null,
          actorType: "system",
          channel: "system",
        }),
        reason: "Oferta de disponibilidad liberada (sin bloqueo de plaza)",
        newValues: {
          offerId: offer.id,
          startsAt: slot.startsAt,
          endsAt: slot.endsAt,
          expiresAt,
          staffId: slot.staffId ?? null,
          resourceId: slot.resourceId ?? null,
          sessionId: slot.sessionId ?? null,
        },
        customerVisible: false,
        createdAt: now,
      });
      const notificationPrefix = `waitlist_offer:${offer.id}:`;
      const notificationMetadata = {
        offerId: offer.id,
        startsAt: slot.startsAt.toISOString(),
        expiresAt: expiresAt.toISOString(),
        ...(slot.sessionId ? { sessionId: slot.sessionId } : {}),
        ...(slot.resourceId ? { resourceId: slot.resourceId } : {}),
      };
      if (!entry.customerId && entry.guestEmail?.trim()) {
        await tx.waitlistOfferEmail.create({
          data: {
            offerId: offer.id,
            entryId: entry.id,
            recipient: entry.guestEmail.trim().slice(0, 254),
            scheduledFor: now,
          },
        });
      }
      if (entry.customerId) {
        await createInternalNotification(
          {
            customerId: entry.customerId,
            kind: "waitlist_offer",
            title: "Oferta de lista de espera disponible",
            body: `Se ha liberado una plaza para el ${slot.startsAt.toISOString()}. La oferta caduca el ${expiresAt.toISOString()}.`,
            metadata: notificationMetadata,
            dedupeKey: `${notificationPrefix}customer:${entry.customerId}`,
            createdAt: now,
          },
          tx,
        );
      }
      const staffId = slot.staffId ?? entry.staffId ?? null;
      const staffUser = staffId
        ? await tx.staff.findUnique({
            where: { id: staffId },
            select: { userId: true },
          })
        : null;
      const opsRecipients = staffUser?.userId
        ? [{ id: staffUser.userId }]
        : await tx.user.findMany({
            where: { role: "owner" },
            select: { id: true },
            take: 20,
          });
      for (const ops of opsRecipients) {
        await createInternalNotification(
          {
            userId: ops.id,
            kind: "waitlist_offer",
            title: "Oferta de lista de espera enviada",
            body: `Nueva oferta de lista de espera para el ${slot.startsAt.toISOString()} (caduca ${expiresAt.toISOString()}).`,
            metadata: notificationMetadata,
            dedupeKey: `${notificationPrefix}staff:${ops.id}`,
            createdAt: now,
          },
          tx,
        );
      }
      offers.push(offer);
      alreadyOffered.add(entry.id);
      // FIFO estricto: la primera entrada compatible recibe el aviso de este
      // hueco; las siguientes esperan a otro hueco o a que la oferta avance.
      found = true;
      break;
    }
    }
  }
  return offers;
}

/** Best-effort desde flujos de liberación: nunca debe tumbar la transacción. */
export async function notifyWaitlistBestEffort(
  tx: Prisma.TransactionClient,
  input: FreedSlotInput,
): Promise<number> {
  await tx.$executeRaw`SAVEPOINT waitlist_best_effort`;
  try {
    const offers = await notifyWaitlistForFreedCapacity(tx, input);
    await tx.$executeRaw`RELEASE SAVEPOINT waitlist_best_effort`;
    return offers.length;
  } catch {
    await tx.$executeRaw`ROLLBACK TO SAVEPOINT waitlist_best_effort`;
    await tx.$executeRaw`RELEASE SAVEPOINT waitlist_best_effort`;
    console.error("No se pudo notificar a la lista de espera", {
      error: "Error al preparar avisos de lista de espera",
    });
    return 0;
  }
}

export async function declineWaitlistOffer(input: {
  offerId: string;
  actorUserId?: string | null;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    if (input.actorUserId) {
      await requireUserPermission(tx, input.actorUserId, "booking.manage");
    }
    const located = await tx.waitlistOffer.findUnique({
      where: { id: input.offerId },
      select: { entryId: true },
    });
    if (!located) throw new BookingError("Oferta no encontrada.", "invalid");
    await lockWaitlistEntryThenOffers(tx, located.entryId, input.offerId);
    const offer = await tx.waitlistOffer.findUniqueOrThrow({ where: { id: input.offerId } });
    if (offer.status !== "active") {
      throw new BookingError("La oferta ya no está activa.", "conflict");
    }
    const updated = await tx.waitlistOffer.updateMany({
      where: { id: offer.id, status: "active" },
      data: { status: "declined" },
    });
    if (updated.count !== 1) {
      throw new BookingError("La oferta ya no está activa.", "conflict");
    }
    const row = await tx.waitlistOffer.findUniqueOrThrow({ where: { id: offer.id } });
    await dismissInternalNotificationsByDedupePrefix(
      tx,
      `waitlist_offer:${offer.id}:`,
      now,
    );
    const remaining = await tx.waitlistOffer.count({
      where: { entryId: offer.entryId, status: "active" },
    });
    if (remaining === 0) {
      await tx.waitlistEntry.updateMany({
        where: { id: offer.entryId, status: "offered" },
        data: { status: "waiting", offerExpiresAt: null },
      });
    }
    return row;
  });
}

export async function convertWaitlistOffer(input: {
  offerId: string;
  actor: AuditActorInput;
  customerId?: string | null;
  serviceId?: string | null;
  resourceId?: string | null;
  idempotencyKey?: string | null;
  notes?: string | null;
  now?: Date;
}): Promise<{ entry: WaitlistEntry; offer: WaitlistOffer; bookingId: string }> {
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    if (input.actor.channel === "panel" && input.actor.userId) {
      await requireUserPermission(tx, input.actor.userId, "booking.manage");
    }
    const located = await tx.waitlistOffer.findUnique({
      where: { id: input.offerId },
      select: { entryId: true },
    });
    if (!located) throw new BookingError("Oferta no encontrada.", "invalid");
    // Serialize against decline/cancel/expiry/conversion before creating
    // any booking or enrollment: no reservation can be committed for an
    // offer that stops being active underneath this call.
    await lockWaitlistEntryThenOffers(tx, located.entryId, input.offerId);
    const offer = await tx.waitlistOffer.findUniqueOrThrow({
      where: { id: input.offerId },
      include: { entry: true },
    });
    const entry = offer.entry;
    if (offer.status === "accepted" || entry.status === "converted") {
      if (entry.convertedBookingId) {
        return { entry, offer, bookingId: entry.convertedBookingId };
      }
      throw new BookingError("La oferta ya fue aceptada.", "conflict");
    }
    if (entry.status === "cancelled") {
      throw new BookingError("La oferta ya no está activa.", "conflict");
    }
    if (offer.status !== "active" || offer.expiresAt.getTime() <= now.getTime()) {
      await expireExpiredWaitlistOffers(tx, now);
      throw new BookingError(
        offer.expiresAt.getTime() <= now.getTime()
          ? "La oferta ha caducado."
          : "La oferta ya no está activa.",
        "conflict",
      );
    }
    const customerId = input.customerId ?? entry.customerId;
    if (!customerId) {
      throw new BookingError(
        "La entrada es de invitado: necesita un cliente para convertirla.",
        "invalid",
      );
    }
    let bookingId = "";
    let enrollmentId: string | null = null;
    try {
      if (entry.targetType === "group_session" && offer.sessionId) {
        const enrollment = await enrollGroupSessionInTx(tx, {
          sessionId: offer.sessionId,
          customerId,
          seatsCount: entry.partySize,
          actorUserId: input.actor.userId ?? null,
          now,
        });
        enrollmentId = enrollment.id;
        bookingId = enrollment.id;
      } else if (entry.targetType === "resource" && offer.resourceId) {
        const serviceId = input.serviceId ?? entry.serviceId;
        if (!serviceId) {
          throw new BookingError(
            "Indica el servicio para convertir la oferta de recurso.",
            "invalid",
          );
        }
        const created = await createResourceOnlyBookingInTx(tx, {
          customerId,
          serviceId,
          startsAt: offer.startsAt,
          source: "manual",
          customerNotes: input.notes ?? entry.notes,
          actor: input.actor,
          now,
        });
        bookingId = created.id;
      } else if (entry.targetType === "service") {
        const serviceId = entry.serviceId;
        const staffId = offer.staffId ?? entry.staffId;
        if (!serviceId || !staffId) {
          throw new BookingError(
            "La oferta de servicio no tiene profesional asignado.",
            "invalid",
          );
        }
        const quote = await buildBookingQuote(tx, {
          customerId,
          staffId,
          items: [{ serviceId, quantity: 1 }],
          startsAt: offer.startsAt.toISOString(),
          source: "manual",
          customerNotes: input.notes ?? entry.notes,
        });
        const booking = await confirmBookingQuoteInTx(tx, {
          quote,
          actor: input.actor,
          idempotencyKey: input.idempotencyKey ?? undefined,
          now,
        });
        bookingId = booking.id;
      } else {
        throw new BookingError("La oferta no es convertible.", "invalid");
      }
    } catch (error) {
      if (error instanceof BookingError) throw error;
      if (isExclusionViolation(error)) {
        throw new BookingError("La franja acaba de ocuparse. Vuelve a cotizar.", "conflict");
      }
      throw error;
    }
    const offerResult = await tx.waitlistOffer.updateMany({
      where: { id: offer.id, status: "active" },
      data: { status: "accepted" },
    });
    if (offerResult.count !== 1) {
      throw new BookingError("La oferta ya no está activa.", "conflict");
    }
    const entryResult = await tx.waitlistEntry.updateMany({
      where: { id: entry.id, status: "offered" },
      data: {
        status: "converted",
        // Canonical link for converted guests: privacy anonymization and
        // restore reapplication key off entry.customerId.
        customerId,
        offerExpiresAt: null,
        convertedBookingId: enrollmentId ? null : bookingId,
        accessTokenHash: null,
        accessTokenExpiresAt: null,
      },
    });
    if (entryResult.count !== 1) {
      throw new BookingError("La oferta ya no está activa.", "conflict");
    }
    // Access links and unsent notices must not outlive conversion.
    await tx.waitlistAccessToken.deleteMany({ where: { entryId: entry.id } });
    await tx.waitlistOfferEmail.deleteMany({ where: { offerId: offer.id } });
    await dismissInternalNotificationsByDedupePrefix(tx, `waitlist_offer:${offer.id}:`, now);
    const [offerRow, entryRow] = await Promise.all([
      tx.waitlistOffer.findUniqueOrThrow({ where: { id: offer.id } }),
      tx.waitlistEntry.findUniqueOrThrow({ where: { id: entry.id } }),
    ]);
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.waitlistConverted,
      entityType: "WaitlistEntry",
      entityId: entry.id,
      actor: input.actor,
      reason: "Conversión de oferta por flujo normal",
      newValues: enrollmentId
        ? { offerId: offer.id, sessionId: offer.sessionId, enrollmentId, seatsCount: entry.partySize }
        : { offerId: offer.id, bookingId },
      customerVisible: false,
      createdAt: now,
    });
    return { entry: entryRow, offer: offerRow, bookingId };
  });
}

export async function cancelWaitlistEntry(input: {
  entryId: string;
  actorUserId?: string | null;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    if (input.actorUserId) {
      await requireUserPermission(tx, input.actorUserId, "booking.manage");
    }
    await lockWaitlistEntryThenOffers(tx, input.entryId);
    const entry = await tx.waitlistEntry.findUnique({
      where: { id: input.entryId },
      select: { id: true, status: true },
    });
    if (!entry) throw new BookingError("Entrada no encontrada.", "invalid");
    if (entry.status === "converted") {
      throw new BookingError("La entrada ya se convirtió en reserva.", "conflict");
    }
    const activeOffers = await tx.waitlistOffer.findMany({
      where: { entryId: entry.id, status: "active" },
      select: { id: true },
    });
    await tx.waitlistOffer.updateMany({
      where: { entryId: entry.id, status: "active" },
      data: { status: "cancelled" },
    });
    for (const activeOffer of activeOffers) {
      await dismissInternalNotificationsByDedupePrefix(
        tx,
        `waitlist_offer:${activeOffer.id}:`,
        now,
      );
    }
    await tx.waitlistAccessToken.deleteMany({ where: { entryId: entry.id } });
    await tx.waitlistOfferEmail.deleteMany({ where: { entryId: entry.id } });
    return tx.waitlistEntry.update({
      where: { id: entry.id },
      data: { status: "cancelled", offerExpiresAt: null, accessTokenHash: null, accessTokenExpiresAt: null },
    });
  });
}

export async function listWaitlistEntries(input: {
  targetType?: "service" | "resource" | "group_session";
  status?: "waiting" | "offered" | "converted" | "expired" | "cancelled";
  limit?: number;
} = {}) {
  return prisma.waitlistEntry.findMany({
    where: {
      ...(input.targetType ? { targetType: input.targetType } : {}),
      ...(input.status ? { status: input.status } : {}),
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: Math.min(Math.max(input.limit ?? 100, 1), 200),
    include: { offers: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 5 } },
  });
}


// ---------------------------------------------------------------------------
// Acceso tokenizado de invitados a la lista de espera
// ---------------------------------------------------------------------------

export const WAITLIST_ACCESS_TOKEN_TTL_MS = 30 * 24 * 60 * 60_000;

export function hashWaitlistAccessToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

export async function issueWaitlistEntryAccessToken(
  entryId: string,
  now = new Date(),
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + WAITLIST_ACCESS_TOKEN_TTL_MS);
  await prisma.waitlistEntry.update({
    where: { id: entryId },
    data: {
      accessTokenHash: hashWaitlistAccessToken(token),
      accessTokenExpiresAt: expiresAt,
    },
  });
  return { token, expiresAt };
}

export async function getWaitlistEntryByAccessToken(
  rawToken: string,
  now = new Date(),
) {
  if (typeof rawToken !== "string" || rawToken.length < 20 || rawToken.length > 256) {
    return null;
  }
  const hash = hashWaitlistAccessToken(rawToken);
  const issued = await prisma.waitlistAccessToken.findUnique({
    where: { tokenHash: hash },
    select: { entryId: true, expiresAt: true },
  });
  if (issued && issued.expiresAt.getTime() <= now.getTime()) return null;
  const entry = await prisma.waitlistEntry.findUnique({
    where: issued ? { id: issued.entryId } : { accessTokenHash: hash },
    include: {
      customer: { select: { firstName: true, lastName: true } },
      service: { select: { name: true } },
      resource: { select: { name: true } },
      session: { select: { name: true, startsAt: true } },
      staff: { select: { firstName: true, lastName: true } },
      convertedBooking: { select: { reference: true } },
      offers: {
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        include: {
          staff: { select: { firstName: true, lastName: true } },
          resource: { select: { name: true } },
          session: { select: { name: true } },
        },
      },
    },
  });
  if (!entry) return null;
  if (issued && entry.status === "cancelled") return null;
  if (
    !issued &&
    entry.accessTokenExpiresAt &&
    entry.accessTokenExpiresAt.getTime() <= now.getTime()
  ) {
    return null;
  }
  return entry;
}
