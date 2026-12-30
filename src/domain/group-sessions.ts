import { createHash, randomBytes } from "node:crypto";
import type {
  GroupSession,
  GroupSessionEnrollment,
  GroupSessionSeat,
  Prisma,
  PrismaClient,
} from "@prisma/client";

import { prisma } from "../lib/prisma";
import {
  createInternalNotification,
  dismissInternalNotificationsByDedupePrefix,
} from "../lib/notification-internal";
import {
  AUDIT_EVENT_TYPES,
  resolveAuditActor,
  writeAuditEvent,
} from "./audit";
import { BookingError } from "./booking-error";
import { lockOccupancyScopes } from "./locks";
import { requireUserPermission } from "./rbac";
import { notifyWaitlistBestEffort } from "./waitlist";
import { resolveBookingPolicy } from "./booking-policy";
import { resolveStaffService } from "./effective-service";

type DbClient = Prisma.TransactionClient | PrismaClient;

export interface GroupSessionInput {
  name: string;
  description?: string | null;
  serviceId?: string | null;
  staffId?: string | null;
  resourceId?: string | null;
  startsAt: Date;
  endsAt: Date;
  capacityMin?: number | null;
  capacityMax: number;
  priceMode?: "per_place" | "fixed";
  priceCents: number;
  currency?: string;
  visibility?: "open" | "private";
  active?: boolean;
}

function validateSessionInput(input: GroupSessionInput): {
  name: string;
  capacityMin: number | null;
  capacityMax: number;
} {
  const name = input.name?.trim() ?? "";
  if (!name) throw new BookingError("El nombre de la sesión es obligatorio.", "invalid");
  if (
    Number.isNaN(input.startsAt.getTime()) ||
    Number.isNaN(input.endsAt.getTime()) ||
    input.startsAt >= input.endsAt
  ) {
    throw new BookingError("El rango horario de la sesión no es válido.", "invalid");
  }
  if (!Number.isInteger(input.capacityMax) || input.capacityMax < 1 || input.capacityMax > 500) {
    throw new BookingError("La capacidad máxima debe estar entre 1 y 500.", "invalid");
  }
  const capacityMin = input.capacityMin ?? null;
  if (
    capacityMin !== null &&
    (!Number.isInteger(capacityMin) || capacityMin < 1 || capacityMin > input.capacityMax)
  ) {
    throw new BookingError("La capacidad mínima no es válida.", "invalid");
  }
  if (!Number.isInteger(input.priceCents) || input.priceCents < 0) {
    throw new BookingError("El precio de la sesión no es válido.", "invalid");
  }
  return { name, capacityMin, capacityMax: input.capacityMax };
}

export async function createGroupSession(input: GroupSessionInput & { actorUserId: string }) {
  const validated = validateSessionInput(input);
  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "availability.manage");
    if (input.serviceId) {
      const service = await tx.service.findUnique({
        where: { id: input.serviceId },
        select: { id: true },
      });
      if (!service) throw new BookingError("Servicio no encontrado.", "invalid");
    }
    if (input.staffId) {
      const staff = await tx.staff.findUnique({
        where: { id: input.staffId },
        select: { id: true },
      });
      if (!staff) throw new BookingError("Profesional no encontrado.", "invalid");
    }
    if (input.resourceId) {
      const resource = await tx.resource.findUnique({
        where: { id: input.resourceId },
        select: { id: true },
      });
      if (!resource) throw new BookingError("Recurso no encontrado.", "invalid");
    }
    const row = await tx.groupSession.create({
      data: {
        name: validated.name.slice(0, 160),
        description: input.description?.trim().slice(0, 2000) || null,
        serviceId: input.serviceId ?? null,
        staffId: input.staffId ?? null,
        resourceId: input.resourceId ?? null,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        capacityMin: validated.capacityMin,
        capacityMax: validated.capacityMax,
        priceMode: input.priceMode ?? "per_place",
        priceCents: input.priceCents,
        currency: input.currency?.trim().slice(0, 8) || "EUR",
        visibility: input.visibility ?? "open",
        active: input.active ?? true,
      },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.groupSessionUpdated,
      entityType: "GroupSession",
      entityId: row.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        channel: "panel",
      }),
      reason: "Sesión grupal creada",
      newValues: {
        name: row.name,
        startsAt: row.startsAt,
        endsAt: row.endsAt,
        capacityMax: row.capacityMax,
        priceMode: row.priceMode,
        priceCents: row.priceCents,
      },
      customerVisible: false,
    });
    return row;
  });
}

export async function updateGroupSession(input: {
  sessionId: string;
  actorUserId: string;
  name?: string;
  description?: string | null;
  startsAt?: Date;
  endsAt?: Date;
  capacityMin?: number | null;
  capacityMax?: number;
  serviceId?: string | null;
  staffId?: string | null;
  resourceId?: string | null;
  priceMode?: "per_place" | "fixed";
  priceCents?: number;
  visibility?: "open" | "private";
  active?: boolean;
}) {
  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "availability.manage");
    await lockOccupancyScopes(tx, [
      { type: "GroupSession", id: input.sessionId },
    ]);
    const current = await tx.groupSession.findUnique({
      where: { id: input.sessionId },
    });
    if (!current) throw new BookingError("Sesión no encontrada.", "invalid");
    if (input.serviceId) {
      const service = await tx.service.findUnique({
        where: { id: input.serviceId },
        select: { id: true },
      });
      if (!service) throw new BookingError("Servicio no encontrado.", "invalid");
    }
    if (input.staffId) {
      const staff = await tx.staff.findUnique({
        where: { id: input.staffId },
        select: { id: true },
      });
      if (!staff) throw new BookingError("Profesional no encontrado.", "invalid");
    }
    if (input.resourceId) {
      const resource = await tx.resource.findUnique({
        where: { id: input.resourceId },
        select: { id: true },
      });
      if (!resource) throw new BookingError("Recurso no encontrado.", "invalid");
    }
    const next = validateSessionInput({
      name: input.name ?? current.name,
      startsAt: input.startsAt ?? current.startsAt,
      endsAt: input.endsAt ?? current.endsAt,
      capacityMin:
        input.capacityMin !== undefined ? input.capacityMin : current.capacityMin,
      capacityMax: input.capacityMax ?? current.capacityMax,
      priceCents: input.priceCents ?? current.priceCents,
    });
    const occupied = await countOccupiedSeats(tx, current.id);
    if (next.capacityMax < occupied) {
      throw new BookingError(
        "La nueva capacidad es menor que las plazas ya ocupadas.",
        "conflict",
      );
    }
    const row = await tx.groupSession.update({
      where: { id: current.id },
      data: {
        ...(input.name !== undefined ? { name: next.name.slice(0, 160) } : {}),
        ...(input.description !== undefined
          ? { description: input.description?.trim().slice(0, 2000) || null }
          : {}),
        ...(input.serviceId !== undefined ? { serviceId: input.serviceId } : {}),
        ...(input.staffId !== undefined ? { staffId: input.staffId } : {}),
        ...(input.resourceId !== undefined ? { resourceId: input.resourceId } : {}),
        ...(input.startsAt !== undefined ? { startsAt: input.startsAt } : {}),
        ...(input.endsAt !== undefined ? { endsAt: input.endsAt } : {}),
        ...(input.capacityMin !== undefined
          ? { capacityMin: next.capacityMin }
          : {}),
        ...(input.capacityMax !== undefined
          ? { capacityMax: next.capacityMax }
          : {}),
        ...(input.priceMode !== undefined ? { priceMode: input.priceMode } : {}),
        ...(input.priceCents !== undefined
          ? { priceCents: input.priceCents }
          : {}),
        ...(input.visibility !== undefined
          ? { visibility: input.visibility }
          : {}),
        ...(input.active !== undefined ? { active: input.active } : {}),
      },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.groupSessionUpdated,
      entityType: "GroupSession",
      entityId: row.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        channel: "panel",
      }),
      reason: "Sesión grupal actualizada",
      oldValues: {
        startsAt: current.startsAt,
        endsAt: current.endsAt,
        capacityMax: current.capacityMax,
        priceCents: current.priceCents,
      },
      newValues: {
        startsAt: row.startsAt,
        endsAt: row.endsAt,
        capacityMax: row.capacityMax,
        priceCents: row.priceCents,
      },
      customerVisible: false,
    });
    return row;
  });
}

const ACTIVE_SEAT_STATUSES = ["held", "booked", "attended", "no_show"] as const;

/** Precio de una inscripción: por plaza multiplica; fijo de grupo no cambia. */
export function computeGroupSessionPrice(input: {
  priceMode: "per_place" | "fixed";
  priceCents: number;
  seatsCount: number;
}): number {
  if (!Number.isInteger(input.seatsCount) || input.seatsCount < 1) {
    throw new BookingError("El número de plazas no es válido.", "invalid");
  }
  if (!Number.isInteger(input.priceCents) || input.priceCents < 0) {
    throw new BookingError("El precio de la sesión no es válido.", "invalid");
  }
  return input.priceMode === "per_place"
    ? input.priceCents * input.seatsCount
    : input.priceCents;
}


async function countOccupiedSeats(
  db: DbClient,
  sessionId: string,
): Promise<number> {
  return db.groupSessionSeat.count({
    where: {
      sessionId,
      status: { in: [...ACTIVE_SEAT_STATUSES] },
    },
  });
}

export async function getGroupSessionOccupancy(input: {
  sessionId: string;
}) {
  const session = await prisma.groupSession.findUnique({
    where: { id: input.sessionId },
    include: {
      seats: { select: { id: true, status: true } },
      enrollments: { select: { id: true, status: true } },
    },
  });
  if (!session) return null;
  const occupied = session.seats.filter((seat) =>
    (ACTIVE_SEAT_STATUSES as readonly string[]).includes(seat.status),
  ).length;
  const pending = session.seats.filter((seat) => seat.status === "held").length;
  const available = Math.max(0, session.capacityMax - occupied);
  const belowMinimum =
    session.capacityMin !== null &&
    occupied < session.capacityMin;
  return {
    sessionId: session.id,
    capacityMax: session.capacityMax,
    capacityMin: session.capacityMin,
    occupied,
    pending,
    available,
    belowMinimum,
    // El mínimo es solo un aviso operativo: nunca cancela automáticamente.
    warning: belowMinimum
      ? `La sesión no alcanza el mínimo (${occupied}/${session.capacityMin}). Requiere decisión manual del negocio.`
      : null,
  };
}

export async function expireExpiredGroupSessionEnrollments(
  db: DbClient,
  now: Date,
): Promise<number> {
  const expired = await db.groupSessionEnrollment.findMany({
    where: {
      status: "pending",
      holdExpiresAt: { lte: now },
    },
    select: { id: true },
  });
  if (expired.length === 0) return 0;
  const ids = expired.map((row) => row.id);
  await db.groupSessionSeat.updateMany({
    where: { enrollmentId: { in: ids }, status: "held" },
    data: { status: "cancelled" },
  });
  await db.groupSessionEnrollment.updateMany({
    where: { id: { in: ids }, status: "pending" },
    data: { status: "cancelled" },
  });
  for (const id of ids) {
    await dismissInternalNotificationsByDedupePrefix(
      db,
      `group_session_enrollment:${id}:`,
      now,
    );
  }
  return ids.length;
}

export interface EnrollGroupSessionInput {
  sessionId: string;
  customerId: string;
  seatsCount?: number;
  participantNames?: readonly (string | null | undefined)[];
  notes?: string | null;
  idempotencyKey?: string | null;
  actorUserId?: string | null;
  actor?: import("./audit").AuditActorInput | null;
  requireOpen?: boolean;
  now?: Date;
}

async function notifyInternalSessionEnrollment(
  tx: Prisma.TransactionClient,
  input: {
    session: GroupSession;
    enrollmentId: string;
    seatsCount: number;
    totalPriceCents: number;
    now: Date;
  },
): Promise<void> {
  const staffUser = input.session.staffId
    ? await tx.staff.findUnique({
        where: { id: input.session.staffId },
        select: { userId: true },
      })
    : null;
  const recipients = staffUser?.userId
    ? [{ id: staffUser.userId }]
    : await tx.user.findMany({
        where: { role: "owner" },
        select: { id: true },
        take: 20,
      });
  const metadata = {
    sessionId: input.session.id,
    enrollmentId: input.enrollmentId,
    seatsCount: input.seatsCount,
    totalPriceCents: input.totalPriceCents,
    startsAt: input.session.startsAt.toISOString(),
  };
  for (const recipient of recipients) {
    await createInternalNotification(
      {
        userId: recipient.id,
        kind: "group_session_enrollment",
        title: "Nueva inscripción en sesión",
        body: `Inscripción de ${input.seatsCount} plaza(s) en la sesión «${input.session.name}».`,
        metadata,
        dedupeKey: `group_session_enrollment:${input.enrollmentId}:${recipient.id}`,
        createdAt: input.now,
      },
      tx,
    );
  }
}

export async function enrollGroupSession(
  input: EnrollGroupSessionInput,
): Promise<GroupSessionEnrollment & { seats: GroupSessionSeat[] }> {
  return prisma.$transaction((tx) => enrollGroupSessionInTx(tx, input));
}

export async function enrollGroupSessionInTx(
  tx: Prisma.TransactionClient,
  input: EnrollGroupSessionInput,
): Promise<GroupSessionEnrollment & { seats: GroupSessionSeat[] }> {
  const now = input.now ?? new Date();
  const seatsCount = input.seatsCount ?? 1;
  if (!Number.isInteger(seatsCount) || seatsCount < 1) {
    throw new BookingError("El número de plazas no es válido.", "invalid");
  }
  {
    if (input.idempotencyKey) {
      const existing = await tx.groupSessionEnrollment.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        include: { seats: { orderBy: { seatNumber: "asc" } } },
      });
      if (existing) {
        if (
          existing.sessionId !== input.sessionId ||
          existing.customerId !== input.customerId ||
          existing.seatsCount !== seatsCount
        ) {
          throw new BookingError(
            "La clave de idempotencia ya se usó con otros datos.",
            "conflict",
          );
        }
        return existing;
      }
    }
    await lockOccupancyScopes(tx, [
      { type: "GroupSession", id: input.sessionId },
    ]);
    await expireExpiredGroupSessionEnrollments(tx, now);
    const session = await tx.groupSession.findUnique({
      where: { id: input.sessionId },
    });
    if (!session || !session.active || session.archivedAt) {
      throw new BookingError("La sesión no está disponible.", "unavailable");
    }
    if (session.endsAt.getTime() <= now.getTime()) {
      throw new BookingError("La sesión ya ha finalizado.", "unavailable");
    }
    if (input.requireOpen && session.visibility !== "open") {
      throw new BookingError("La sesión no admite inscripción abierta.", "unavailable");
    }
    const customer = await tx.customer.findUnique({
      where: { id: input.customerId },
      select: { id: true, active: true },
    });
    if (!customer || !customer.active) {
      throw new BookingError("El cliente no está activo.", "invalid");
    }
    const occupied = await countOccupiedSeats(tx, session.id);
    if (occupied + seatsCount > session.capacityMax) {
      throw new BookingError(
        `No quedan plazas suficientes (${Math.max(0, session.capacityMax - occupied)} disponibles).`,
        "unavailable",
      );
    }
    const settings = await tx.businessSettings.findUnique({
      where: { id: 1 },
      select: { autoConfirm: true, pendingExpiryMinutes: true },
    });
    const totalPriceCents = computeGroupSessionPrice({
      priceMode: session.priceMode,
      priceCents: session.priceCents,
      seatsCount,
    });
    const confirmed = Boolean(settings?.autoConfirm);
    const holdExpiresAt = confirmed
      ? null
      : new Date(
          now.getTime() + (settings?.pendingExpiryMinutes ?? 30) * 60_000,
        );
    const existingSeats = await tx.groupSessionSeat.findMany({
      where: { sessionId: session.id },
      select: { seatNumber: true },
    });
    const taken = new Set(existingSeats.map((row) => row.seatNumber));
    let candidate = 1;
    const seatNumbers: number[] = [];
    while (seatNumbers.length < seatsCount) {
      if (!taken.has(candidate)) {
        seatNumbers.push(candidate);
        taken.add(candidate);
      }
      candidate += 1;
    }
    const enrollment = await tx.groupSessionEnrollment.create({
      data: {
        sessionId: session.id,
        customerId: customer.id,
        status: confirmed ? "confirmed" : "pending",
        seatsCount,
        totalPriceCents,
        holdExpiresAt,
        idempotencyKey: input.idempotencyKey ?? null,
        notes: input.notes?.trim().slice(0, 1000) || null,
      },
    });
    const seats: GroupSessionSeat[] = [];
    for (const [index, seatNumber] of seatNumbers.entries()) {
      seats.push(
        await tx.groupSessionSeat.create({
          data: {
            sessionId: session.id,
            enrollmentId: enrollment.id,
            seatNumber,
            participantName:
              input.participantNames?.[index]?.trim().slice(0, 160) || null,
            status: confirmed ? "booked" : "held",
          },
        }),
      );
    }
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.groupSessionEnrolled,
      entityType: "GroupSessionEnrollment",
      entityId: enrollment.id,
      actor:
        input.actor ??
        (await resolveAuditActor(tx, {
          actorUserId: input.actorUserId ?? null,
          actorType: input.actorUserId ? "admin" : "system",
          channel: input.actorUserId ? "panel" : "web",
        })),
      reason: "Inscripción en sesión grupal",
      newValues: {
        sessionId: session.id,
        customerId: customer.id,
        seatsCount,
        totalPriceCents,
        seatNumbers,
      },
      customerVisible: true,
      createdAt: now,
    });
    await notifyInternalSessionEnrollment(tx, {
      session,
      enrollmentId: enrollment.id,
      seatsCount,
      totalPriceCents,
      now,
    });
    return { ...enrollment, seats };
  }
}

export async function confirmGroupSessionEnrollment(input: {
  enrollmentId: string;
  customerId?: string | null;
  actorUserId?: string | null;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    const initial = await tx.groupSessionEnrollment.findUnique({
      where: { id: input.enrollmentId },
      select: {
        id: true,
        sessionId: true,
        customerId: true,
        status: true,
        holdExpiresAt: true,
      },
    });
    if (!initial) throw new BookingError("Inscripción no encontrada.", "invalid");
    if (input.customerId && initial.customerId !== input.customerId) {
      throw new BookingError("Inscripción no encontrada.", "invalid");
    }
    await lockOccupancyScopes(tx, [
      { type: "GroupSession", id: initial.sessionId },
    ]);
    await expireExpiredGroupSessionEnrollments(tx, now);
    const enrollment = await tx.groupSessionEnrollment.findUniqueOrThrow({
      where: { id: input.enrollmentId },
    });
    if (enrollment.status === "confirmed") return enrollment;
    if (enrollment.status !== "pending") {
      throw new BookingError("La inscripción no está pendiente.", "conflict");
    }
    const updated = await tx.groupSessionEnrollment.update({
      where: { id: enrollment.id },
      data: { status: "confirmed", holdExpiresAt: null },
    });
    await tx.groupSessionSeat.updateMany({
      where: { enrollmentId: enrollment.id, status: "held" },
      data: { status: "booked" },
    });
    return updated;
  });
}

export async function cancelGroupSessionEnrollment(input: {
  enrollmentId: string;
  seatsCount?: number;
  seatIds?: readonly string[];
  customerId?: string | null;
  actorUserId?: string | null;
  reason?: string | null;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  const reason = input.reason?.trim().slice(0, 500) || "Cancelación de plazas";
  return prisma.$transaction(async (tx) => {
    const initial = await tx.groupSessionEnrollment.findUnique({
      where: { id: input.enrollmentId },
      include: { session: true, seats: { orderBy: { seatNumber: "asc" } } },
    });
    if (!initial) throw new BookingError("Inscripción no encontrada.", "invalid");
    if (input.customerId) {
      if (initial.customerId !== input.customerId) {
        throw new BookingError("Inscripción no encontrada.", "invalid");
      }
      const actions = await getCustomerGroupSessionActions(initial.session, now, tx);
      if (!actions.canCancel) {
        throw new BookingError(
          actions.cancelBlockedReason ?? "No se pueden cancelar plazas de esta sesión.",
          "unavailable",
        );
      }
    }
    await lockOccupancyScopes(tx, [
      { type: "GroupSession", id: initial.sessionId },
    ]);
    if (initial.status === "cancelled") {
      throw new BookingError("La inscripción ya está cancelada.", "conflict");
    }
    const cancellableStatuses = new Set(["held", "booked"]);
    const activeSeats = initial.seats.filter((seat) =>
      cancellableStatuses.has(seat.status),
    );
    let targets: GroupSessionSeat[];
    if (input.seatIds && input.seatIds.length > 0) {
      const wanted = new Set(input.seatIds);
      targets = activeSeats.filter((seat) => wanted.has(seat.id));
      if (targets.length !== wanted.size) {
        throw new BookingError("Alguna plaza no es cancelable.", "invalid");
      }
    } else {
      const count = input.seatsCount ?? activeSeats.length;
      if (!Number.isInteger(count) || count < 1 || count > activeSeats.length) {
        throw new BookingError("Número de plazas a cancelar no válido.", "invalid");
      }
      targets = activeSeats.slice(0, count);
    }
    if (targets.length === 0) {
      throw new BookingError("No hay plazas activas que cancelar.", "invalid");
    }
    const targetIds = targets.map((seat) => seat.id);
    await tx.groupSessionSeat.updateMany({
      where: { id: { in: targetIds } },
      data: { status: "cancelled" },
    });
    await tx.groupSessionSeat.updateMany({
      where: { enrollmentId: initial.id, status: "held" },
      data: { status: "cancelled" },
    });
    const remainingActive = activeSeats.length - targets.length;
    let nextTotal = initial.totalPriceCents;
    if (initial.session.priceMode === "per_place") {
      nextTotal = Math.max(
        0,
        initial.totalPriceCents - initial.session.priceCents * targets.length,
      );
    }
    const updated = await tx.groupSessionEnrollment.update({
      where: { id: initial.id },
      data: {
        totalPriceCents: nextTotal,
        ...(remainingActive === 0
          ? { status: "cancelled", holdExpiresAt: null }
          : {}),
      },
    });
    if (remainingActive === 0) {
      await dismissInternalNotificationsByDedupePrefix(
        tx,
        `group_session_enrollment:${initial.id}:`,
        now,
      );
    }
    await notifyWaitlistBestEffort(tx, {
      sessionId: initial.sessionId,
      startsAt: initial.session.startsAt,
      endsAt: initial.session.endsAt,
      now,
      actorUserId: input.actorUserId ?? null,
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.groupSessionSeatsCancelled,
      entityType: "GroupSessionEnrollment",
      entityId: initial.id,
      actor: input.customerId
        ? await resolveAuditActor(tx, {
            actorUserId: input.actorUserId ?? null,
            actorType: "customer",
            actorRole: "customer",
            channel: "web",
          })
        : await resolveAuditActor(tx, {
            actorUserId: input.actorUserId ?? null,
            actorType: input.actorUserId ? "admin" : "system",
            channel: input.actorUserId ? "panel" : "web",
          }),
      reason,
      oldValues: {
        seatsCount: initial.seatsCount,
        totalPriceCents: initial.totalPriceCents,
      },
      newValues: {
        cancelledSeatIds: targetIds,
        remainingSeats: remainingActive,
        totalPriceCents: nextTotal,
      },
      customerVisible: true,
      createdAt: now,
    });
    return {
      enrollment: updated,
      cancelledSeatIds: targetIds,
      releasedSeats: targets.length,
      priceMode: initial.session.priceMode,
    };
  });
}

export async function markGroupSessionSeatAttendance(input: {
  seatId: string;
  status: "attended" | "no_show";
  actorUserId?: string | null;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    const seat = await tx.groupSessionSeat.findUnique({
      where: { id: input.seatId },
      include: { session: true },
    });
    if (!seat) throw new BookingError("Plaza no encontrada.", "invalid");
    await lockOccupancyScopes(tx, [
      { type: "GroupSession", id: seat.sessionId },
    ]);
    if (now.getTime() < seat.session.startsAt.getTime()) {
      throw new BookingError(
        "No se puede registrar asistencia antes de que empiece la sesión.",
        "unavailable",
      );
    }
    if (seat.status !== "booked") {
      throw new BookingError(
        "Solo las plazas confirmadas pueden marcarse como asistida o no presentada.",
        "conflict",
      );
    }
    const updated = await tx.groupSessionSeat.update({
      where: { id: seat.id },
      data: { status: input.status },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.groupSessionUpdated,
      entityType: "GroupSessionSeat",
      entityId: seat.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId ?? null,
        actorType: input.actorUserId ? "admin" : "system",
        channel: input.actorUserId ? "panel" : "system",
      }),
      reason: input.status === "attended" ? "Plaza asistida" : "Plaza no presentada",
      oldValues: { status: seat.status },
      newValues: { status: updated.status },
      customerVisible: false,
      createdAt: now,
    });
    return updated;
  });
}



// ---------------------------------------------------------------------------
// Acceso público/cliente tokenizado y política de cancelación de sesiones
// ---------------------------------------------------------------------------

export const GROUP_SESSION_ENROLLMENT_TOKEN_TTL_MS = 30 * 24 * 60 * 60_000;

export function hashGroupSessionEnrollmentToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

export async function issueGroupSessionEnrollmentAccessToken(
  enrollmentId: string,
  now = new Date(),
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + GROUP_SESSION_ENROLLMENT_TOKEN_TTL_MS);
  await prisma.groupSessionEnrollment.update({
    where: { id: enrollmentId },
    data: {
      accessTokenHash: hashGroupSessionEnrollmentToken(token),
      accessTokenExpiresAt: expiresAt,
    },
  });
  return { token, expiresAt };
}

export async function getGroupSessionEnrollmentByAccessToken(
  rawToken: string,
  now = new Date(),
) {
  if (typeof rawToken !== "string" || rawToken.length < 20 || rawToken.length > 256) {
    return null;
  }
  const enrollment = await prisma.groupSessionEnrollment.findUnique({
    where: { accessTokenHash: hashGroupSessionEnrollmentToken(rawToken) },
    include: {
      customer: { select: { firstName: true, lastName: true } },
      seats: { orderBy: [{ seatNumber: "asc" }, { id: "asc" }] },
      session: {
        include: {
          service: { select: { name: true, translations: true } },
          staff: { select: { firstName: true, lastName: true } },
          resource: { select: { name: true, visibleToCustomer: true } },
        },
      },
    },
  });
  if (!enrollment) return null;
  if (
    enrollment.accessTokenExpiresAt &&
    enrollment.accessTokenExpiresAt.getTime() <= now.getTime()
  ) {
    return null;
  }
  return enrollment;
}

export async function getCustomerGroupSessionActions(
  session: { startsAt: Date; serviceId?: string | null; staffId?: string | null },
  now = new Date(),
  db: DbClient = prisma,
): Promise<{ canCancel: boolean; cancelBlockedReason: string | null }> {
  const settings = await db.businessSettings.findUnique({ where: { id: 1 } });
  const base = {
    allowCancellation: settings?.allowCancellation ?? false,
    allowRescheduling: settings?.allowRescheduling ?? false,
    cancellationMinutes: settings?.cancellationMinutes ?? 1440,
    reschedulingMinutes: settings?.reschedulingMinutes ?? 1440,
  };
  let overrides: unknown[] = [];
  if (session.serviceId) {
    if (session.staffId) {
      const resolved = await resolveStaffService(db, {
        staffId: session.staffId,
        serviceId: session.serviceId,
      });
      overrides = [
        resolved?.service.policyOverrides,
        resolved?.staffService?.policyOverrides,
      ];
    } else {
      const service = await db.service.findUnique({
        where: { id: session.serviceId },
        select: { policyOverrides: true },
      });
      overrides = [service?.policyOverrides];
    }
  }
  const policy = resolveBookingPolicy({ settings: base, overrides });
  const msUntil = session.startsAt.getTime() - now.getTime();
  if (!policy.allowCancellation) {
    return {
      canCancel: false,
      cancelBlockedReason: "El negocio no permite cancelar plazas online.",
    };
  }
  if (msUntil < policy.cancellationMinutes * 60_000) {
    const minutes = policy.cancellationMinutes;
    const readable =
      minutes % 1440 === 0
        ? `${minutes / 1440} ${minutes / 1440 === 1 ? "día" : "días"}`
        : minutes % 60 === 0
          ? `${minutes / 60} ${minutes / 60 === 1 ? "hora" : "horas"}`
          : `${minutes} minutos`;
    return {
      canCancel: false,
      cancelBlockedReason: `Ya no se pueden cancelar plazas online: el plazo mínimo es de ${readable} antes de la sesión.`,
    };
  }
  return { canCancel: true, cancelBlockedReason: null };
}

export type { GroupSession };
