import type {
  Booking,
  BookingEnvelope,
  BookingItem,
  Prisma,
  PrismaClient,
  StaffAllocation,
} from "@prisma/client";

import { enqueueBookingNotification } from "../lib/booking-notifications";
import { prisma } from "../lib/prisma";
import {
  AUDIT_EVENT_TYPES,
  resolveAuditActor,
  writeAuditEvent,
  writeBookingStatusAudit,
  type AuditActorInput,
} from "./audit";
import { BookingError } from "./booking-error";
import { bookingStatusesFor } from "./booking-foundation";
import {
  canTransitionBooking,
  FINAL_BOOKING_STATUSES,
  isFinalBookingStatus,
} from "./booking-status";
import {
  deriveBookingDisplayStatus,
  displayStatusWhere,
  isOccupyingFinalDisplayStatus,
  statePairForDisplayStatus,
  type BookingDisplayStatus,
} from "./booking-status-view";
import {
  itemOccupiedRange,
  primaryBookingStaffId,
  summarizeBookingItemsTime,
  uniqueBookingStaffIds,
} from "./booking-occupancy";
import { isExclusionViolation } from "./db-errors";
import { expireExpiredHolds } from "./holds";
import { lockOccupancyScopes } from "./locks";
import { requireUserPermission, type LoadedAuthorization } from "./rbac";
import { releaseResourcesForBooking } from "./resources";
import { resolveScheduleWindows, type WeeklyRange } from "./schedule";
import { notifyWaitlistBestEffort } from "./waitlist";
import { dateInTimeZone, nextLocalDate } from "./time";

type DbClient = Prisma.TransactionClient | PrismaClient;

export interface LockedBookingState {
  booking: Booking;
  item: BookingItem;
  items: BookingItem[];
  allocation: StaffAllocation | null;
  allocations: StaffAllocation[];
  envelope: BookingEnvelope | null;
  /** Staff distintos derivados de los items (sin nulos). */
  staffIds: string[];
}

export const OCCUPYING_FINAL_STATUSES: readonly BookingDisplayStatus[] = [
  "completed",
  "no_show",
  "interrupted",
] as const;

export async function lockBookingState(
  tx: Prisma.TransactionClient,
  bookingId: string,
  now: Date,
): Promise<LockedBookingState> {
  const initial = await tx.booking.findUnique({
    where: { id: bookingId },
    select: { id: true },
  });
  if (!initial) throw new BookingError("Reserva no encontrada.", "invalid");
  const initialItems = await tx.bookingItem.findMany({
    where: { bookingId },
    select: { staffId: true },
  });
  // Orden canónico: scopes de ocupación (Staff) antes de bloquear Booking.
  const lockStaffIds = uniqueBookingStaffIds(initialItems);
  if (lockStaffIds.length > 0) {
    await lockOccupancyScopes(
      tx,
      lockStaffIds.map((id) => ({ type: "Staff" as const, id })),
    );
  }
  await expireExpiredHolds(tx, now);
  const locked = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "Booking" WHERE "id" = ${bookingId} FOR UPDATE
  `;
  if (locked.length === 0) {
    throw new BookingError("Reserva no encontrada.", "invalid");
  }
  const booking = await tx.booking.findUniqueOrThrow({
    where: { id: bookingId },
  });
  const items = await tx.bookingItem.findMany({
    where: { bookingId: booking.id },
    orderBy: [{ order: "asc" }, { id: "asc" }],
  });
  // Toda reserva debe tener items; no hay fallback legacy.
  if (items.length === 0) {
    throw new BookingError(
      "La reserva no tiene items registrados.",
      "invalid",
    );
  }
  const activeItems = items.filter((item) => item.fulfillment !== "cancelled");
  const item = activeItems[0] ?? items[0]!;
  const allocations = await tx.staffAllocation.findMany({
    where: { bookingId: booking.id },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  const allocation =
    allocations.find((entry) => entry.releasedAt === null) ??
    allocations[allocations.length - 1] ??
    null;
  const envelope = await tx.bookingEnvelope.findUnique({
    where: { bookingId: booking.id },
  });
  return {
    booking,
    item,
    items,
    allocation,
    allocations,
    envelope,
    staffIds: uniqueBookingStaffIds(items),
  };
}

export interface PanelBookingAccess {
  userId: string;
  authorization: LoadedAuthorization;
}

async function authorizePanelActor(
  tx: DbClient,
  actor: AuditActorInput,
  permission: "booking.change_status" | "booking.correct_status",
): Promise<PanelBookingAccess | null> {
  if (actor.type !== "admin" && actor.type !== "staff") return null;
  if (!actor.userId) {
    throw new BookingError("No hay un usuario autenticado para esta operación.", "invalid");
  }
  const authorization = await requireUserPermission(tx, actor.userId, permission);
  return { userId: actor.userId, authorization };
}

/**
 * Record-level authorization for panel actors: a user with
 * `booking.view_all`/`booking.view_others` (owner, reception, or staff with
 * "otras agendas" enabled) may mutate any booking; anyone else needs
 * `booking.view` and must own at least one of the booking's derived Staff
 * records (from its items). Fails closed and reports the booking as not found
 * to avoid disclosing other professionals' records. Customer/system flows pass
 * `access = null` and keep their own validations.
 */
export async function assertPanelBookingAccess(
  tx: DbClient,
  access: PanelBookingAccess | null,
  bookingStaffIds: string | readonly string[] | null,
): Promise<void> {
  if (!access) return;
  const { permissions } = access.authorization;
  if (permissions.includes("booking.view_all") || permissions.includes("booking.view_others")) {
    return;
  }
  const staffIds: string[] =
    typeof bookingStaffIds === "string"
      ? [bookingStaffIds]
      : bookingStaffIds
        ? [...bookingStaffIds].filter(
            (id): id is string => typeof id === "string" && id.length > 0,
          )
        : [];
  if (!permissions.includes("booking.view") || staffIds.length === 0) {
    throw new BookingError("Reserva no encontrada.", "invalid");
  }
  const staff = await tx.staff.findFirst({
    where: { id: { in: staffIds }, userId: access.userId },
    select: { id: true },
  });
  if (!staff) {
    throw new BookingError("Reserva no encontrada.", "invalid");
  }
}

function currentDisplayStatus(booking: Booking): BookingDisplayStatus {
  return deriveBookingDisplayStatus({
    commercialStatus: booking.commercialStatus,
    fulfillmentStatus: booking.fulfillmentStatus,
  });
}

function assertTransitionAllowed(
  from: BookingDisplayStatus,
  target: BookingDisplayStatus,
): void {
  if (!canTransitionBooking(from, target)) {
    throw new BookingError(
      `No se puede pasar una reserva de ${from} a ${target}.`,
      "invalid",
    );
  }
}

async function loadScheduleWindows(
  tx: DbClient,
  input: {
    staffId: string;
    from: Date;
    to: Date;
    timezone: string;
  },
): Promise<Array<{ start: number; end: number }>> {
  const [businessRows, staffRows] = await Promise.all([
    tx.businessHour.findMany({
      orderBy: [{ dayOfWeek: "asc" }, { opensMinute: "asc" }],
      select: { dayOfWeek: true, opensMinute: true, closesMinute: true },
    }),
    tx.staffHour.findMany({
      where: { staffId: input.staffId },
      orderBy: [{ dayOfWeek: "asc" }, { opensMinute: "asc" }],
      select: { dayOfWeek: true, opensMinute: true, closesMinute: true },
    }),
  ]);
  const businessHours: WeeklyRange[] = businessRows.map((row) => ({
    dayOfWeek: row.dayOfWeek,
    opensMinute: row.opensMinute,
    closesMinute: row.closesMinute,
  }));
  const scopeHours: WeeklyRange[] =
    staffRows.length > 0
      ? staffRows.map((row) => ({
          dayOfWeek: row.dayOfWeek,
          opensMinute: row.opensMinute,
          closesMinute: row.closesMinute,
        }))
      : [];
  const windows: Array<{ start: number; end: number }> = [];
  let date = dateInTimeZone(input.from, input.timezone);
  const lastDate = dateInTimeZone(
    new Date(Math.max(input.from.getTime(), input.to.getTime() - 1)),
    input.timezone,
  );
  for (let guard = 0; guard < 14; guard += 1) {
    const dayWindows = resolveScheduleWindows({
      date,
      timezone: input.timezone,
      businessHours,
      scopeHours: scopeHours.length > 0 ? scopeHours : null,
    }).map((window) => ({
      start: window.start,
      end: window.end,
    }));
    windows.push(...dayWindows);
    if (date >= lastDate) break;
    date = nextLocalDate(date);
  }
  windows.sort((left, right) => left.start - right.start || left.end - right.end);
  const merged: Array<{ start: number; end: number }> = [];
  for (const window of windows) {
    const last = merged[merged.length - 1];
    if (last && window.start <= last.end) {
      last.end = Math.max(last.end, window.end);
    } else {
      merged.push({ ...window });
    }
  }
  return merged;
}

interface RangeConflictCheck {
  bookingId: string;
  staffId: string;
  from: Date;
  to: Date;
  now: Date;
  includeSchedule: boolean;
  includeHolds: boolean;
}

async function assertRangeFreeForStaff(
  tx: DbClient,
  input: RangeConflictCheck,
): Promise<void> {
  if (input.from.getTime() >= input.to.getTime()) {
    throw new BookingError("El rango de ocupación no es válido.", "invalid");
  }
  const [staff, settings, allocations, gaps, absences, blocks, closures, holds] =
    await Promise.all([
      tx.staff.findUnique({
        where: { id: input.staffId },
        select: { id: true, active: true, archivedAt: true },
      }),
      tx.businessSettings.findUnique({
        where: { id: 1 },
        select: { timezone: true },
      }),
      tx.staffAllocation.findMany({
        where: {
          staffId: input.staffId,
          releasedAt: null,
          bookingId: { not: input.bookingId },
          occupiedFrom: { lt: input.to },
          occupiedUntil: { gt: input.from },
        },
        select: { id: true },
      }),
      tx.bookingGap.findMany({
        where: {
          staffId: input.staffId,
          releasedAt: null,
          bookingId: { not: input.bookingId },
          startsAt: { lt: input.to },
          endsAt: { gt: input.from },
        },
        select: { id: true },
      }),
      tx.staffAbsence.findMany({
        where: {
          staffId: input.staffId,
          startsAt: { lt: input.to },
          endsAt: { gt: input.from },
        },
        select: { id: true },
      }),
      tx.manualBlock.findMany({
        where: {
          OR: [{ staffId: null }, { staffId: input.staffId }],
          startsAt: { lt: input.to },
          endsAt: { gt: input.from },
        },
        select: { id: true },
      }),
      tx.businessClosure.findMany({
        where: {
          startsAt: { lt: input.to },
          endsAt: { gt: input.from },
        },
        select: { id: true },
      }),
      input.includeHolds
        ? tx.hold.findMany({
            where: {
              AND: [
                {
                  OR: [{ staffId: input.staffId }, { staffId: null }],
                },
                {
                  OR: [
                    { bookingId: null },
                    { bookingId: { not: input.bookingId } },
                  ],
                },
                {
                  status: "active",
                  expiresAt: { gt: input.now },
                  startsAt: { lt: input.to },
                  endsAt: { gt: input.from },
                },
              ],
            },
            select: { id: true },
          })
        : Promise.resolve([]),
    ]);
  if (!staff || !staff.active || staff.archivedAt) {
    throw new BookingError("El profesional no está disponible.", "unavailable");
  }
  if (allocations.length > 0 || gaps.length > 0) {
    throw new BookingError(
      "La ocupación se solapa con otra reserva activa.",
      "conflict",
    );
  }
  if (absences.length > 0) {
    throw new BookingError(
      "El profesional está ausente en ese horario.",
      "unavailable",
    );
  }
  if (blocks.length > 0) {
    throw new BookingError(
      "Hay un bloqueo manual en ese horario.",
      "unavailable",
    );
  }
  if (closures.length > 0) {
    throw new BookingError(
      "El negocio está cerrado en ese horario.",
      "unavailable",
    );
  }
  if (holds.length > 0) {
    throw new BookingError(
      "Hay una retención activa en ese horario.",
      "conflict",
    );
  }
  if (input.includeSchedule) {
    const timezone = settings?.timezone ?? "Europe/Madrid";
    const windows = await loadScheduleWindows(tx, {
      staffId: input.staffId,
      from: input.from,
      to: input.to,
      timezone,
    });
    const fromMs = input.from.getTime();
    const toMs = input.to.getTime();
    const fits = windows.some(
      (window) => window.start <= fromMs && window.end >= toMs,
    );
    if (!fits) {
      throw new BookingError(
        "La cita está fuera del horario efectivo del negocio o del profesional.",
        "unavailable",
      );
    }
  }
}

function finalStatusOf(status: BookingDisplayStatus): boolean {
  return isFinalBookingStatus(status);
}

interface ApplyCoreInput {
  target: BookingDisplayStatus;
  actor: AuditActorInput;
  reason?: string | null;
  now: Date;
  actualStartedAt?: Date | null;
  actualEndedAt?: Date | null;
  interruptedAt?: Date | null;
  interruptionReason?: string | null;
  cancelledAt?: Date | null;
  cancellationReason?: string | null;
  expiredAt?: Date | null;
  pendingExpiresAt?: Date | null;
  allocationFrom?: Date;
  allocationUntil?: Date;
  envelopeFrom?: Date;
  envelopeUntil?: Date;
  envelopeStaffId?: string | null;
  releaseAllocations?: boolean;
  releaseReason?: string | null;
  releaseAllocationsForCorrection?: boolean;
  legacyEvent?: "confirmed" | "cancelled" | null;
  notifyConfirmed?: boolean;
  notifyCancelled?: boolean;
  oldValues?: Record<string, unknown>;
  newValues?: Record<string, unknown>;
  customerVisible?: boolean;
  corrected?: boolean;
  incrementVersion?: boolean;
}

async function applyBookingStatusCore(
  tx: Prisma.TransactionClient,
  state: LockedBookingState,
  input: ApplyCoreInput,
): Promise<Booking> {
  const { booking, item } = state;
  const statuses = bookingStatusesFor(input.target);
  const previousStatus = currentDisplayStatus(booking);
  const summaryBefore = summarizeBookingItemsTime(state.items, state.envelope);
  const updateData: Prisma.BookingUpdateInput = {
    commercialStatus: statuses.commercialStatus,
    fulfillmentStatus: statuses.fulfillmentStatus,
    ...(input.incrementVersion === false
      ? {}
      : { version: { increment: 1 } }),
    ...(input.cancelledAt !== undefined
      ? { cancelledAt: input.cancelledAt }
      : {}),
    ...(input.cancellationReason !== undefined
      ? { cancellationReason: input.cancellationReason }
      : {}),
    ...(input.expiredAt !== undefined ? { expiredAt: input.expiredAt } : {}),
    ...(input.pendingExpiresAt !== undefined
      ? { pendingExpiresAt: input.pendingExpiresAt }
      : {}),
  };

  if (input.target === "cancelled" || input.target === "expired") {
    // Un enlace de gestión de invitado no debe seguir operativo tras cancelar
    // o caducar la reserva.
    await tx.bookingAccessToken.updateMany({
      where: { bookingId: booking.id, revokedAt: null },
      data: { revokedAt: input.now },
    });
  }

  const itemData: Prisma.BookingItemUpdateManyMutationInput = {
    fulfillment: statuses.fulfillmentStatus,
    ...(input.actualStartedAt !== undefined
      ? { actualStartedAt: input.actualStartedAt }
      : {}),
    ...(input.actualEndedAt !== undefined
      ? { actualEndedAt: input.actualEndedAt }
      : {}),
    ...(input.interruptedAt !== undefined
      ? { interruptedAt: input.interruptedAt }
      : {}),
    ...(input.interruptionReason !== undefined
      ? { interruptionReason: input.interruptionReason }
      : {}),
    ...(input.target === "cancelled" || input.target === "expired"
      ? {
          cancelledAt: input.now,
          cancellationReason:
            input.cancellationReason?.trim().slice(0, 1000) ||
            input.reason?.trim().slice(0, 1000) ||
            (input.target === "expired" ? "expired" : "cancelled"),
        }
      : {}),
    ...(input.target === "confirmed" || input.target === "in_progress"
      ? { cancelledAt: null, cancellationReason: null }
      : {}),
  };
  // Los items ya cancelados (p. ej. cancelación parcial previa) conservan su
  // fulfillment y motivo; las transiciones solo afectan a items no cancelados.
  await tx.bookingItem.updateMany({
    where: { bookingId: booking.id, fulfillment: { not: "cancelled" } },
    data: itemData,
  });

  const activePriceRows = await tx.bookingItem.findMany({
    where: { bookingId: booking.id, fulfillment: { not: "cancelled" } },
    select: { priceCents: true },
  });
  const activePriceCents = activePriceRows.reduce(
    (sum, row) => sum + row.priceCents,
    0,
  );
  const updated = await tx.booking.update({
    where: { id: booking.id },
    data: { ...updateData, priceCents: activePriceCents },
  });

  const release =
    input.releaseAllocations === true ||
    input.releaseAllocationsForCorrection === true;
  if (release) {
    const releaseReason =
      input.releaseReason?.trim().slice(0, 500) ||
      input.reason?.trim().slice(0, 500) ||
      (input.target === "expired" ? "expired" : "cancelled");
    const resourceRows = await Promise.all([
      tx.resourceExclusiveAllocation.findMany({
        where: { bookingId: booking.id, releasedAt: null },
        select: { resourceId: true },
      }),
      tx.resourceSharedUsage.findMany({
        where: { bookingId: booking.id, releasedAt: null },
        select: { resourceId: true },
      }),
    ]);
    const resourceIds = [
      ...new Set(
        resourceRows.flat().map((row) => row.resourceId),
      ),
    ];
    await tx.staffAllocation.updateMany({
      where: { bookingId: booking.id, releasedAt: null },
      data: {
        releasedAt: input.now,
        releaseReason,
      },
    });
    await releaseResourcesForBooking(tx, {
      bookingId: booking.id,
      now: input.now,
      reason: releaseReason,
    });
    await notifyWaitlistBestEffort(tx, {
      startsAt: summaryBefore?.startsAt ?? item.startsAt,
      endsAt:
        summaryBefore?.occupiedUntil ??
        summaryBefore?.endsAt ??
        item.endsAt,
      staffId: primaryBookingStaffId(state.items),
      serviceId: item.serviceId,
      resourceIds,
      now: input.now,
      actorUserId: input.actor.userId ?? null,
    });
  }

  const allocationUpdate: Prisma.StaffAllocationUpdateManyMutationInput = {
    ...(input.allocationFrom !== undefined
      ? { occupiedFrom: input.allocationFrom }
      : {}),
    ...(input.allocationUntil !== undefined
      ? { occupiedUntil: input.allocationUntil }
      : {}),
  };
  if (
    Object.keys(allocationUpdate).length > 0 &&
    state.allocations.length > 0
  ) {
    await tx.staffAllocation.updateMany({
      where: {
        bookingId: booking.id,
        ...(input.releaseAllocationsForCorrection
          ? {}
          : { releasedAt: null }),
      },
      data: allocationUpdate,
    });
  }
  if (
    input.releaseAllocationsForCorrection === false &&
    input.target !== "cancelled" &&
    input.target !== "expired" &&
    state.allocations.length > 0 &&
    state.allocation?.releasedAt
  ) {
    await tx.staffAllocation.updateMany({
      where: { bookingId: booking.id, releasedAt: { not: null } },
      data: { releasedAt: null, releaseReason: null },
    });
  }

  if (
    input.envelopeFrom !== undefined ||
    input.envelopeUntil !== undefined ||
    input.envelopeStaffId !== undefined
  ) {
    const fallbackRange = itemOccupiedRange(item);
    const nextFrom = input.envelopeFrom ?? state.envelope?.envelopeFrom ?? fallbackRange.occupiedFrom;
    const nextUntil = input.envelopeUntil ?? state.envelope?.envelopeUntil ?? fallbackRange.occupiedUntil;
    const nextStaffId =
      input.envelopeStaffId !== undefined
        ? input.envelopeStaffId
        : state.envelope?.staffId ?? item.staffId ?? null;
    await tx.bookingEnvelope.upsert({
      where: { bookingId: booking.id },
      update: {
        ...(input.envelopeFrom !== undefined
          ? { envelopeFrom: input.envelopeFrom }
          : {}),
        ...(input.envelopeUntil !== undefined
          ? { envelopeUntil: input.envelopeUntil }
          : {}),
        ...(input.envelopeStaffId !== undefined
          ? { staffId: input.envelopeStaffId }
          : {}),
      },
      create: {
        bookingId: booking.id,
        staffId: nextStaffId,
        envelopeFrom: nextFrom,
        envelopeUntil: nextUntil,
        gapMinutes: item.gapMinutes,
        createdAt: input.now,
        updatedAt: input.now,
      },
    });
  }

  await writeBookingStatusAudit(tx, {
    bookingId: booking.id,
    fromStatus: previousStatus,
    toStatus: input.target,
    actor: input.actor,
    reason: input.reason ?? null,
    oldValues: input.oldValues,
    newValues: input.newValues,
    corrected: input.corrected,
    customerVisible: input.customerVisible ?? true,
    createdAt: input.now,
  });

  if (input.legacyEvent) {
    await tx.bookingEvent.create({
      data: {
        bookingId: booking.id,
        type: input.legacyEvent,
        actor: input.actor.type,
        actorUserId: input.actor.userId ?? null,
        ...(input.legacyEvent === "cancelled"
          ? {
              fromStartsAt: summaryBefore?.startsAt ?? item.startsAt,
              reason: input.reason ?? null,
            }
          : {}),
        createdAt: input.now,
      },
    });
  }
  if (input.notifyConfirmed) {
    await enqueueBookingNotification(tx, booking.id, "booking_confirmed", {
      now: input.now,
      reason: input.reason ?? undefined,
    });
  }
  if (input.notifyCancelled) {
    await enqueueBookingNotification(tx, booking.id, "booking_cancelled", {
      now: input.now,
      reason: input.reason ?? undefined,
    });
  }
  return updated;
}

async function performTransitionLocked(
  tx: Prisma.TransactionClient,
  state: LockedBookingState,
  input: {
    target: BookingDisplayStatus;
    actor: AuditActorInput;
    reason?: string | null;
    now: Date;
    forceExpire?: boolean;
  },
): Promise<Booking> {
  const { booking, item, allocation } = state;
  const target = input.target;
  const currentStatus = currentDisplayStatus(booking);
  const reason = input.reason?.trim().slice(0, 1000) || null;
  const summary = summarizeBookingItemsTime(state.items, state.envelope);
  const planned = itemOccupiedRange(item);

  if (target === "in_progress") {
    assertTransitionAllowed(currentStatus, target);
    const endsAt = summary?.endsAt ?? item.endsAt;
    if (input.now.getTime() >= endsAt.getTime()) {
      throw new BookingError(
        "La cita ya ha finalizado y no se puede iniciar.",
        "unavailable",
      );
    }
    if (!item.staffId) {
      throw new BookingError(
        "Una reserva sin profesional no usa el inicio por agenda de personal.",
        "invalid",
      );
    }
    if (!allocation || allocation.releasedAt !== null) {
      throw new BookingError(
        "La reserva no tiene ocupación activa para iniciar.",
        "invalid",
      );
    }
    const previousOccupiedFrom = allocation.occupiedFrom;
    const newOccupiedFrom = new Date(
      Math.min(previousOccupiedFrom.getTime(), input.now.getTime()),
    );
    await assertRangeFreeForStaff(tx, {
      bookingId: booking.id,
      staffId: item.staffId,
      from: newOccupiedFrom,
      to: allocation.occupiedUntil,
      now: input.now,
      includeSchedule: true,
      includeHolds: true,
    });
    const extended = newOccupiedFrom.getTime() < previousOccupiedFrom.getTime();
    return applyBookingStatusCore(tx, state, {
      target,
      actor: input.actor,
      reason,
      now: input.now,
      actualStartedAt: input.now,
      actualEndedAt: null,
      pendingExpiresAt: null,
      ...(extended
        ? {
            allocationFrom: newOccupiedFrom,
            envelopeFrom: newOccupiedFrom,
          }
        : {}),
      oldValues: {
        status: currentStatus,
        startsAt: summary?.startsAt ?? item.startsAt,
        actualStartedAt: item.actualStartedAt,
        occupiedFrom: previousOccupiedFrom,
      },
      newValues: {
        status: target,
        startsAt: summary?.startsAt ?? item.startsAt,
        actualStartedAt: input.now,
        occupiedFrom: newOccupiedFrom,
      },
      customerVisible: true,
    });
  }

  if (target === "completed") {
    assertTransitionAllowed(currentStatus, target);
    const startedAt = item.actualStartedAt ?? item.startsAt;
    if (input.now.getTime() < startedAt.getTime()) {
      throw new BookingError(
        "No se puede finalizar una cita antes de que haya comenzado.",
        "invalid",
      );
    }
    return applyBookingStatusCore(tx, state, {
      target,
      actor: input.actor,
      reason,
      now: input.now,
      actualStartedAt: item.actualStartedAt ?? startedAt,
      actualEndedAt: input.now,
      oldValues: {
        status: currentStatus,
        actualStartedAt: item.actualStartedAt,
        actualEndedAt: item.actualEndedAt,
        occupiedUntil: summary?.occupiedUntil ?? planned.occupiedUntil,
      },
      newValues: {
        status: target,
        actualStartedAt: item.actualStartedAt ?? startedAt,
        actualEndedAt: input.now,
        occupiedUntil: summary?.occupiedUntil ?? planned.occupiedUntil,
      },
      customerVisible: true,
    });
  }

  if (target === "no_show") {
    assertTransitionAllowed(currentStatus, target);
    const settings = await tx.businessSettings.findUnique({
      where: { id: 1 },
      select: { noShowToleranceMinutes: true },
    });
    const toleranceMinutes = settings?.noShowToleranceMinutes ?? 15;
    const startsAt = summary?.startsAt ?? item.startsAt;
    const threshold = new Date(
      startsAt.getTime() + toleranceMinutes * 60_000,
    );
    if (input.now.getTime() < threshold.getTime()) {
      throw new BookingError(
        `Todavía no se puede marcar como no presentado: deben pasar ${toleranceMinutes} minutos desde el inicio.`,
        "unavailable",
      );
    }
    return applyBookingStatusCore(tx, state, {
      target,
      actor: input.actor,
      reason: reason ?? "No presentado",
      now: input.now,
      oldValues: {
        status: currentStatus,
        startsAt,
      },
      newValues: {
        status: target,
        startsAt,
        noShowToleranceMinutes: toleranceMinutes,
      },
      customerVisible: true,
    });
  }

  if (target === "cancelled") {
    assertTransitionAllowed(currentStatus, target);
    const cancellationReason =
      reason ?? "Cancelada manualmente desde el panel";
    return applyBookingStatusCore(tx, state, {
      target,
      actor: input.actor,
      reason: cancellationReason,
      now: input.now,
      cancelledAt: input.now,
      cancellationReason,
      releaseAllocations: true,
      releaseReason: cancellationReason,
      legacyEvent: "cancelled",
      notifyCancelled: true,
      oldValues: {
        status: currentStatus,
        startsAt: summary?.startsAt ?? item.startsAt,
      },
      newValues: {
        status: target,
        cancelledAt: input.now,
      },
      customerVisible: true,
    });
  }

  if (target === "expired") {
    assertTransitionAllowed(currentStatus, target);
    if (
      !input.forceExpire &&
      booking.pendingExpiresAt &&
      booking.pendingExpiresAt.getTime() > input.now.getTime()
    ) {
      throw new BookingError(
        "La reserva pendiente todavía no ha caducado.",
        "invalid",
      );
    }
    const expiredReason = reason ?? "Reserva pendiente caducada";
    return applyBookingStatusCore(tx, state, {
      target,
      actor: input.actor,
      reason: expiredReason,
      now: input.now,
      expiredAt: input.now,
      releaseAllocations: true,
      releaseReason: "expired",
      oldValues: {
        status: currentStatus,
        pendingExpiresAt: booking.pendingExpiresAt,
      },
      newValues: {
        status: target,
        expiredAt: input.now,
      },
      customerVisible: true,
    });
  }

  if (target === "interrupted") {
    assertTransitionAllowed(currentStatus, target);
    if (!reason) {
      throw new BookingError(
        "Indica el motivo de la interrupción.",
        "invalid",
      );
    }
    if (!item.actualStartedAt) {
      throw new BookingError(
        "La cita no consta como iniciada.",
        "invalid",
      );
    }
    const actualEndedAt = new Date(
      Math.max(input.now.getTime(), item.actualStartedAt.getTime()),
    );
    const bufferAfter = item.bufferAfterMinutes;
    const gap = item.gapMinutes;
    const proposedAllocationUntil = new Date(
      actualEndedAt.getTime() + bufferAfter * 60_000,
    );
    const proposedOccupiedUntil = new Date(
      actualEndedAt.getTime() + (bufferAfter + gap) * 60_000,
    );
    const currentAllocationUntil =
      allocation?.occupiedUntil ?? planned.allocationUntil;
    const currentOccupiedUntil =
      state.envelope?.envelopeUntil ??
      summary?.occupiedUntil ??
      planned.occupiedUntil;
    const newAllocationUntil =
      proposedAllocationUntil.getTime() < currentAllocationUntil.getTime()
        ? proposedAllocationUntil
        : currentAllocationUntil;
    const newOccupiedUntil =
      proposedOccupiedUntil.getTime() < currentOccupiedUntil.getTime()
        ? proposedOccupiedUntil
        : currentOccupiedUntil;
    const allocationFrom =
      allocation?.occupiedFrom ?? summary?.occupiedFrom ?? planned.occupiedFrom;
    const shrinkAllocation =
      newAllocationUntil.getTime() < currentAllocationUntil.getTime() &&
      newAllocationUntil.getTime() > allocationFrom.getTime();
    const shrinkOccupied =
      newOccupiedUntil.getTime() < currentOccupiedUntil.getTime() &&
      newOccupiedUntil.getTime() > allocationFrom.getTime();
    return applyBookingStatusCore(tx, state, {
      target,
      actor: input.actor,
      reason,
      now: input.now,
      actualEndedAt,
      interruptedAt: input.now,
      interruptionReason: reason,
      ...(shrinkAllocation ? { allocationUntil: newAllocationUntil } : {}),
      ...(shrinkOccupied ? { envelopeUntil: newOccupiedUntil } : {}),
      oldValues: {
        status: currentStatus,
        actualEndedAt: item.actualEndedAt,
        occupiedUntil: currentOccupiedUntil,
        allocationUntil: allocation?.occupiedUntil ?? planned.allocationUntil,
        occupiedFrom: allocationFrom,
      },
      newValues: {
        status: target,
        actualEndedAt,
        occupiedUntil: shrinkOccupied ? newOccupiedUntil : currentOccupiedUntil,
        allocationUntil: shrinkAllocation
          ? newAllocationUntil
          : allocation?.occupiedUntil ?? planned.allocationUntil,
        interruptionReason: reason,
      },
      customerVisible: true,
    });
  }

  if (target === "confirmed") {
    assertTransitionAllowed(currentStatus, target);
    return applyBookingStatusCore(tx, state, {
      target,
      actor: input.actor,
      reason: reason ?? "Reserva confirmada",
      now: input.now,
      pendingExpiresAt: null,
      legacyEvent: "confirmed",
      notifyConfirmed: true,
      oldValues: {
        status: currentStatus,
        startsAt: summary?.startsAt ?? item.startsAt,
      },
      newValues: {
        status: target,
      },
      customerVisible: true,
    });
  }

  throw new BookingError(
    `Transición no soportada hacia ${target}.`,
    "invalid",
  );
}

interface AdminTransitionInput {
  bookingId: string;
  target: BookingDisplayStatus;
  actorUserId: string;
  actorRole?: string | null;
  reason?: string | null;
  now?: Date;
}

export async function transitionBookingAsAdmin(
  input: AdminTransitionInput,
): Promise<Booking> {
  const now = input.now ?? new Date();
  try {
    return await prisma.$transaction(async (tx) => {
      const actor = await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        actorRole: input.actorRole ?? null,
        channel: "panel",
      });
      const panelAccess = await authorizePanelActor(tx, actor, "booking.change_status");
      const state = await lockBookingState(tx, input.bookingId, now);
      await assertPanelBookingAccess(tx, panelAccess, state.staffIds);
      return performTransitionLocked(tx, state, {
        target: input.target,
        actor,
        reason: input.reason ?? null,
        now,
      });
    });
  } catch (error) {
    if (error instanceof BookingError) throw error;
    if (isExclusionViolation(error)) {
      throw new BookingError(
        "La ocupación se solapa con otra reserva activa.",
        "conflict",
      );
    }
    throw error;
  }
}

export function confirmBooking(input: Omit<AdminTransitionInput, "target">) {
  return transitionBookingAsAdmin({ ...input, target: "confirmed" });
}

export function startBooking(input: Omit<AdminTransitionInput, "target">) {
  return transitionBookingAsAdmin({ ...input, target: "in_progress" });
}

export function completeBooking(input: Omit<AdminTransitionInput, "target">) {
  return transitionBookingAsAdmin({ ...input, target: "completed" });
}

export function markBookingNoShow(input: Omit<AdminTransitionInput, "target">) {
  return transitionBookingAsAdmin({ ...input, target: "no_show" });
}

export function interruptBooking(input: Omit<AdminTransitionInput, "target">) {
  return transitionBookingAsAdmin({ ...input, target: "interrupted" });
}

export function cancelBookingAsAdmin(
  input: Omit<AdminTransitionInput, "target">,
) {
  return transitionBookingAsAdmin({ ...input, target: "cancelled" });
}

export async function cancelBookingInTransaction(
  tx: Prisma.TransactionClient,
  input: {
    bookingId: string;
    actor: AuditActorInput;
    reason?: string | null;
    now: Date;
    validate?: (
      tx: Prisma.TransactionClient,
      state: LockedBookingState,
    ) => Promise<void> | void;
  },
): Promise<Booking> {
  const panelAccess = await authorizePanelActor(tx, input.actor, "booking.change_status");
  const state = await lockBookingState(tx, input.bookingId, input.now);
  await assertPanelBookingAccess(tx, panelAccess, state.staffIds);
  if (input.validate) await input.validate(tx, state);
  return performTransitionLocked(tx, state, {
    target: "cancelled",
    actor: input.actor,
    reason: input.reason ?? null,
    now: input.now,
  });
}

export async function cancelCustomerBookingLifecycle(input: {
  bookingId: string;
  customerId: string;
  reason?: string | null;
  actorUserId?: string | null;
  now?: Date;
  validatePolicy: (
    tx: Prisma.TransactionClient,
    state: LockedBookingState,
  ) => Promise<void> | void;
}): Promise<Booking> {
  const now = input.now ?? new Date();
  try {
    return await prisma.$transaction(async (tx) => {
      const actor = await resolveAuditActor(tx, {
        actorUserId: input.actorUserId ?? null,
        actorType: "customer",
        actorRole: "customer",
        channel: "web",
      });
      return cancelBookingInTransaction(tx, {
        bookingId: input.bookingId,
        actor,
        reason: input.reason,
        now,
        validate: async (tx, state) => {
          if (state.booking.customerId !== input.customerId) {
            throw new BookingError("Reserva no encontrada.", "invalid");
          }
          await input.validatePolicy(tx, state);
        },
      });
    });
  } catch (error) {
    if (error instanceof BookingError) throw error;
    if (isExclusionViolation(error)) {
      throw new BookingError(
        "La reserva cambió durante la cancelación.",
        "conflict",
      );
    }
    throw error;
  }
}

export async function expirePendingBooking(input: {
  bookingId: string;
  actorUserId?: string | null;
  reason?: string | null;
  now?: Date;
  force?: boolean;
}): Promise<Booking> {
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    const actor = input.actorUserId
      ? await resolveAuditActor(tx, {
          actorUserId: input.actorUserId,
          channel: "panel",
        })
      : { type: "system", channel: "system" } satisfies AuditActorInput;
    const panelAccess = input.actorUserId
      ? await authorizePanelActor(tx, actor, "booking.change_status")
      : null;
    const state = await lockBookingState(tx, input.bookingId, now);
    await assertPanelBookingAccess(tx, panelAccess, state.staffIds);
    if (currentDisplayStatus(state.booking) !== "pending") {
      throw new BookingError(
        "Solo se pueden caducar reservas pendientes.",
        "invalid",
      );
    }
    if (
      !input.force &&
      state.booking.pendingExpiresAt &&
      state.booking.pendingExpiresAt.getTime() > now.getTime()
    ) {
      throw new BookingError(
        "La reserva pendiente todavía no ha caducado.",
        "invalid",
      );
    }
    return performTransitionLocked(tx, state, {
      target: "expired",
      actor,
      reason: input.reason ?? "Reserva pendiente caducada",
      now,
      forceExpire: input.force === true,
    });
  });
}

export async function expireExpiredPendingBookings(
  db: DbClient = prisma,
  now = new Date(),
): Promise<number> {
  const pending = await db.booking.findMany({
    where: {
      ...displayStatusWhere("pending"),
      pendingExpiresAt: { not: null, lte: now },
    },
    orderBy: [{ pendingExpiresAt: "asc" }, { id: "asc" }],
    select: { id: true },
    take: 100,
  });
  let expired = 0;
  for (const row of pending) {
    try {
      await expirePendingBooking({
        bookingId: row.id,
        reason: "Reserva pendiente caducada",
        now,
      });
      expired += 1;
    } catch (error) {
      if (
        error instanceof BookingError &&
        (error.kind === "invalid" || error.kind === "conflict")
      ) {
        continue;
      }
      throw error;
    }
  }
  return expired;
}

export async function releaseBookingEarly(input: {
  bookingId: string;
  actorUserId: string;
  actorRole?: string | null;
  confirm: boolean;
  reason?: string | null;
  now?: Date;
}): Promise<Booking> {
  const now = input.now ?? new Date();
  if (input.confirm !== true) {
    throw new BookingError(
      "La liberación temprana requiere confirmación explícita.",
      "invalid",
    );
  }
  return prisma.$transaction(async (tx) => {
    const actor = await resolveAuditActor(tx, {
      actorUserId: input.actorUserId,
      actorRole: input.actorRole ?? null,
      channel: "panel",
    });
    const panelAccess = await authorizePanelActor(tx, actor, "booking.change_status");
    const state = await lockBookingState(tx, input.bookingId, now);
    await assertPanelBookingAccess(tx, panelAccess, state.staffIds);
    const { booking, item, allocation, envelope } = state;
    const status = currentDisplayStatus(booking);
    if (status !== "completed") {
      throw new BookingError(
        "Solo se puede liberar temprano una cita completada.",
        "unavailable",
      );
    }
    if (!allocation || allocation.releasedAt !== null) {
      throw new BookingError(
        "La reserva ya no tiene ocupación activa que liberar.",
        "invalid",
      );
    }
    const summary = summarizeBookingItemsTime(state.items, state.envelope);
    const actualEnd = item.actualEndedAt ?? now;
    const proposedAllocationUntil = new Date(
      actualEnd.getTime() + item.bufferAfterMinutes * 60_000,
    );
    const proposedOccupiedUntil = new Date(
      actualEnd.getTime() +
        (item.bufferAfterMinutes + item.gapMinutes) * 60_000,
    );
    const fallbackOccupiedUntil =
      summary?.occupiedUntil ??
      envelope?.envelopeUntil ??
      itemOccupiedRange(item).occupiedUntil;
    const currentOccupiedUntil = new Date(
      Math.min(fallbackOccupiedUntil.getTime(), envelope?.envelopeUntil.getTime() ?? fallbackOccupiedUntil.getTime()),
    );
    const newAllocationUntil =
      proposedAllocationUntil.getTime() < allocation.occupiedUntil.getTime()
        ? proposedAllocationUntil
        : allocation.occupiedUntil;
    const newOccupiedUntil =
      proposedOccupiedUntil.getTime() < currentOccupiedUntil.getTime()
        ? proposedOccupiedUntil
        : currentOccupiedUntil;
    const shrinksAllocation =
      newAllocationUntil.getTime() < allocation.occupiedUntil.getTime();
    const shrinksOccupied =
      newOccupiedUntil.getTime() < currentOccupiedUntil.getTime();
    if (!shrinksAllocation && !shrinksOccupied) {
      throw new BookingError(
        "No queda ocupación futura por liberar con los márgenes aplicables.",
        "unavailable",
      );
    }
    if (
      newAllocationUntil.getTime() <= allocation.occupiedFrom.getTime() ||
      newOccupiedUntil.getTime() <= allocation.occupiedFrom.getTime()
    ) {
      throw new BookingError("La nueva ocupación quedaría vacía.", "invalid");
    }
    const reason =
      input.reason?.trim().slice(0, 1000) ||
      "Liberación temprana confirmada";
    const updated = await tx.booking.update({
      where: { id: booking.id },
      data: {
        version: { increment: 1 },
      },
    });
    if (shrinksAllocation) {
      await tx.staffAllocation.updateMany({
        where: { bookingId: booking.id, releasedAt: null },
        data: { occupiedUntil: newAllocationUntil },
      });
    }
    if (shrinksOccupied) {
      await tx.bookingEnvelope.upsert({
        where: { bookingId: booking.id },
        update: { envelopeUntil: newOccupiedUntil },
        create: {
          bookingId: booking.id,
          staffId: item.staffId ?? null,
          envelopeFrom: allocation.occupiedFrom,
          envelopeUntil: newOccupiedUntil,
          gapMinutes: item.gapMinutes,
          createdAt: now,
          updatedAt: now,
        },
      });
    }
    if (shrinksAllocation) {
      await tx.resourceExclusiveAllocation.updateMany({
        where: {
          bookingId: booking.id,
          releasedAt: null,
          occupiedUntil: { gt: newAllocationUntil },
        },
        data: { occupiedUntil: newAllocationUntil },
      });
      await tx.resourceSharedUsage.updateMany({
        where: {
          bookingId: booking.id,
          releasedAt: null,
          endsAt: { gt: newAllocationUntil },
        },
        data: { endsAt: newAllocationUntil },
      });
    }
    await notifyWaitlistBestEffort(tx, {
      startsAt: newOccupiedUntil,
      endsAt: currentOccupiedUntil,
      staffId: item.staffId,
      serviceId: item.serviceId,
      now,
      actorUserId: input.actorUserId,
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.bookingReleasedEarly,
      entityType: "Booking",
      entityId: booking.id,
      bookingId: booking.id,
      actor,
      reason,
      oldValues: {
        status,
        occupiedUntil: currentOccupiedUntil,
        allocationUntil: allocation.occupiedUntil,
        occupiedFrom: allocation.occupiedFrom,
      },
      newValues: {
        status,
        occupiedUntil: newOccupiedUntil,
        allocationUntil: newAllocationUntil,
        occupiedFrom: allocation.occupiedFrom,
        actualEndedAt: actualEnd,
      },
      customerVisible: false,
      createdAt: now,
    });
    return updated;
  });
}

interface CorrectStatusInput {
  bookingId: string;
  toStatus: BookingDisplayStatus;
  actorUserId: string;
  actorRole?: string | null;
  reason: string;
  now?: Date;
}

function plannedRangeFor(item: BookingItem): {
  occupiedFrom: Date;
  allocationUntil: Date;
  occupiedUntil: Date;
} {
  return itemOccupiedRange(item);
}

function rangeForCorrection(
  item: BookingItem,
  target: BookingDisplayStatus,
  now: Date,
): {
  occupiedFrom: Date;
  allocationUntil: Date;
  occupiedUntil: Date;
} {
  const planned = plannedRangeFor(item);
  if (target === "interrupted") {
    const end = item.actualEndedAt ?? now;
    return {
      occupiedFrom: planned.occupiedFrom,
      allocationUntil: new Date(
        end.getTime() + item.bufferAfterMinutes * 60_000,
      ),
      occupiedUntil: new Date(
        end.getTime() + (item.bufferAfterMinutes + item.gapMinutes) * 60_000,
      ),
    };
  }
  return planned;
}

export async function correctBookingStatus(
  input: CorrectStatusInput,
): Promise<Booking> {
  const now = input.now ?? new Date();
  const reason = input.reason.trim().slice(0, 1000);
  if (!reason) {
    throw new BookingError(
      "Indica el motivo de la corrección de estado.",
      "invalid",
    );
  }
  if (!FINAL_BOOKING_STATUSES.includes(input.toStatus)) {
    throw new BookingError(
      "Solo se pueden corregir estados finales.",
      "invalid",
    );
  }
  try {
    return await prisma.$transaction(async (tx) => {
      const actor = await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        actorRole: input.actorRole ?? null,
        channel: "panel",
      });
      const panelAccess = await authorizePanelActor(tx, actor, "booking.correct_status");
      const state = await lockBookingState(tx, input.bookingId, now);
      await assertPanelBookingAccess(tx, panelAccess, state.staffIds);
      const { booking, item, allocation } = state;
      const currentStatus = currentDisplayStatus(booking);
      if (!finalStatusOf(currentStatus)) {
        throw new BookingError(
          "Solo se pueden corregir reservas en estado final.",
          "invalid",
        );
      }
      if (currentStatus === input.toStatus) {
        throw new BookingError(
          "La reserva ya está en el estado solicitado.",
          "invalid",
        );
      }
      const summary = summarizeBookingItemsTime(state.items, state.envelope);
      const planned = plannedRangeFor(item);
      const targetRange = isOccupyingFinalDisplayStatus(input.toStatus)
        ? rangeForCorrection(item, input.toStatus, now)
        : null;

      if (targetRange && item.staffId) {
        await assertRangeFreeForStaff(tx, {
          bookingId: booking.id,
          staffId: item.staffId,
          from: targetRange.occupiedFrom,
          to: targetRange.occupiedUntil,
          now,
          includeSchedule: false,
          includeHolds: true,
        });
      }

      const targetStatuses = statePairForDisplayStatus(input.toStatus);
      let updated = await tx.booking.update({
        where: { id: booking.id },
        data: {
          commercialStatus: targetStatuses.commercialStatus,
          fulfillmentStatus: targetStatuses.fulfillmentStatus,
          version: { increment: 1 },
          ...(input.toStatus === "cancelled"
            ? {
                cancelledAt: now,
                cancellationReason: reason,
                expiredAt: null,
              }
            : {}),
          ...(input.toStatus === "expired"
            ? {
                expiredAt: now,
                cancelledAt: null,
                cancellationReason: null,
              }
            : {}),
          ...(input.toStatus === "completed" ||
          input.toStatus === "no_show" ||
          input.toStatus === "interrupted"
            ? {
                cancelledAt: null,
                cancellationReason: null,
                expiredAt: null,
              }
            : {}),
        },
      });

      await tx.bookingItem.updateMany({
        where: { bookingId: booking.id },
        data: {
          fulfillment: targetStatuses.fulfillmentStatus,
          ...(targetRange
            ? {
                startsAt: item.startsAt,
                endsAt: item.endsAt,
                cancelledAt: null,
                cancellationReason: null,
                ...(input.toStatus === "interrupted"
                  ? {
                      interruptedAt: item.interruptedAt ?? now,
                      interruptionReason: item.interruptionReason ?? reason,
                      actualEndedAt: item.actualEndedAt ?? now,
                    }
                  : {}),
                ...(input.toStatus === "completed" ||
                input.toStatus === "no_show"
                  ? {
                      interruptedAt: null,
                      interruptionReason: null,
                    }
                  : {}),
              }
            : {
                cancelledAt: now,
                cancellationReason: reason,
              }),
        },
      });

      const correctedPriceCents =
        input.toStatus === "cancelled" || input.toStatus === "expired"
          ? 0
          : state.items.reduce((sum, row) => sum + row.priceCents, 0);
      const correctedBooking = await tx.booking.update({
        where: { id: booking.id },
        data: { priceCents: correctedPriceCents },
      });
      updated = correctedBooking;

      if (input.toStatus === "cancelled" || input.toStatus === "expired") {
        await tx.bookingAccessToken.updateMany({
          where: { bookingId: booking.id, revokedAt: null },
          data: { revokedAt: now },
        });
      }

      if (targetRange) {
        const active = state.allocation;
        const allocationData = {
          occupiedFrom: targetRange.occupiedFrom,
          occupiedUntil: targetRange.allocationUntil,
        };
        if (active) {
          if (active.releasedAt !== null) {
            // Revalidated: reactivate allocation only after the occupancy
            // overlap checks passed.
            await tx.staffAllocation.update({
              where: { id: active.id },
              data: {
                releasedAt: null,
                releaseReason: null,
                ...allocationData,
              },
            });
          } else {
            await tx.staffAllocation.update({
              where: { id: active.id },
              data: allocationData,
            });
          }
        } else if (item.staffId) {
          await tx.staffAllocation.create({
            data: {
              bookingId: booking.id,
              bookingItemId: item.id,
              staffId: item.staffId,
              occupiedFrom: targetRange.occupiedFrom,
              occupiedUntil: targetRange.allocationUntil,
              createdAt: now,
              updatedAt: now,
            },
          });
        } else {
          throw new BookingError(
            "La reserva sin profesional no tiene allocation de personal.",
            "invalid",
          );
        }
        await tx.bookingEnvelope.upsert({
          where: { bookingId: booking.id },
          update: {
            staffId: item.staffId ?? null,
            envelopeFrom: targetRange.occupiedFrom,
            envelopeUntil: targetRange.occupiedUntil,
          },
          create: {
            bookingId: booking.id,
            staffId: item.staffId ?? null,
            envelopeFrom: targetRange.occupiedFrom,
            envelopeUntil: targetRange.occupiedUntil,
            gapMinutes: item.gapMinutes,
            createdAt: now,
            updatedAt: now,
          },
        });
      } else {
        await tx.staffAllocation.updateMany({
          where: { bookingId: booking.id, releasedAt: null },
          data: {
            releasedAt: now,
            releaseReason: reason,
          },
        });
        await tx.bookingEnvelope.upsert({
          where: { bookingId: booking.id },
          update: {
            staffId: item.staffId ?? null,
            envelopeFrom: planned.occupiedFrom,
            envelopeUntil: planned.occupiedUntil,
          },
          create: {
            bookingId: booking.id,
            staffId: item.staffId ?? null,
            envelopeFrom: planned.occupiedFrom,
            envelopeUntil: planned.occupiedUntil,
            gapMinutes: item.gapMinutes,
            createdAt: now,
            updatedAt: now,
          },
        });
      }

      await writeAuditEvent(tx, {
        eventType: AUDIT_EVENT_TYPES.bookingStatusCorrected,
        entityType: "Booking",
        entityId: booking.id,
        bookingId: booking.id,
        actor,
        reason,
        oldValues: {
          status: currentStatus,
          occupiedUntil: summary?.occupiedUntil ?? planned.occupiedUntil,
          allocationUntil:
            allocation?.occupiedUntil ?? planned.allocationUntil,
          occupiedFrom: allocation?.occupiedFrom ?? planned.occupiedFrom,
          releasedAt: allocation?.releasedAt,
        },
        newValues: {
          status: input.toStatus,
          occupiedUntil: targetRange
            ? targetRange.occupiedUntil
            : planned.occupiedUntil,
          allocationUntil: targetRange
            ? targetRange.allocationUntil
            : planned.allocationUntil,
          occupiedFrom: targetRange
            ? targetRange.occupiedFrom
            : planned.occupiedFrom,
          releasedAt: targetRange ? null : now,
        },
        customerVisible: false,
        createdAt: now,
      });
      return updated;
    });
  } catch (error) {
    if (error instanceof BookingError) throw error;
    if (isExclusionViolation(error)) {
      throw new BookingError(
        "La corrección choca con otra ocupación vigente; no se aplicó.",
        "conflict",
      );
    }
    throw error;
  }
}

export async function expirePendingForScheduler(
  db: DbClient = prisma,
  now = new Date(),
): Promise<number> {
  return expireExpiredPendingBookings(db, now);
}

export { plannedRangeFor, rangeForCorrection };
