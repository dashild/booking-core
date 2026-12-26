import { Temporal } from "@js-temporal/polyfill";
import type { BookingStatus } from "@prisma/client";

import { enqueueBookingNotification } from "../lib/booking-notifications";
import { prisma } from "../lib/prisma";
import {
  AUDIT_EVENT_TYPES,
  resolveAuditActor,
  writeAuditEvent,
  writeBookingStatusAudit,
} from "./audit";
import { dateInTimeZone, type Slot } from "./availability";
import { resolveBookingPolicy } from "./booking-policy";
import {
  applyBookingFoundationStatus,
  updateBookingFoundationTime,
} from "./booking-foundation";
import {
  BookingError,
  availabilitySettingsFrom,
  calculateSlotsForStaff,
} from "./bookings";
import { isExclusionViolation } from "./db-errors";
import { resolveStaffService } from "./effective-service";
import { expireExpiredHolds } from "./holds";
import { lockOccupancyScopes } from "./locks";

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

function activeBookingStatus(status: BookingStatus): boolean {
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

export function getCustomerBookingActions(
  booking: { status: BookingStatus; startsAt: Date },
  settings: CustomerBookingPolicySettings,
  now = new Date(),
): CustomerBookingActions {
  const active = activeBookingStatus(booking.status);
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

  const cancelled = await prisma.$transaction(async (tx) => {
    const initial = await tx.booking.findUnique({
      where: { id: input.bookingId },
      select: { id: true, customerId: true, staffId: true, serviceId: true },
    });
    if (!initial || initial.customerId !== input.customerId) {
      throw new BookingError("Reserva no encontrada.", "invalid");
    }
    await lockOccupancyScopes(tx, [{ type: "Staff", id: initial.staffId }]);
    await expireExpiredHolds(tx, now);
    const rows = await tx.$queryRaw<
      Array<{
        id: string;
        customerId: string;
        status: string;
        startsAt: Date;
        staffId: string;
        serviceId: string;
      }>
    >`
      SELECT "id", "customerId", "status"::text AS "status", "startsAt", "staffId", "serviceId"
      FROM "Booking"
      WHERE "id" = ${input.bookingId} AND "customerId" = ${input.customerId}
      FOR UPDATE
    `;
    const booking = rows[0];
    if (!booking) throw new BookingError("Reserva no encontrada.", "invalid");

    const settings = await tx.businessSettings.findUnique({ where: { id: 1 } });
    const resolved = await resolveStaffService(tx, {
      staffId: booking.staffId,
      serviceId: booking.serviceId,
    });
    const policy = resolvedPolicy(settings, resolved);
    const actions = getCustomerBookingActions(
      { status: booking.status as BookingStatus, startsAt: new Date(booking.startsAt) },
      policy,
      now,
    );
    if (!actions.canCancel) {
      throw new BookingError(actions.cancelBlockedReason ?? "No se puede cancelar esta cita.", "unavailable");
    }

    await tx.booking.update({
      where: { id: booking.id },
      data: {
        status: "cancelled",
        cancelledAt: now,
        cancellationReason: reason,
      },
    });
    const auditActor = await resolveAuditActor(tx, {
      actorUserId: input.actorUserId ?? null,
      actorType: "customer",
      actorRole: "customer",
      channel: "web",
    });
    await tx.bookingEvent.create({
      data: {
        bookingId: booking.id,
        type: "cancelled",
        actor: "customer",
        actorUserId: input.actorUserId ?? null,
        fromStartsAt: new Date(booking.startsAt),
        reason,
        createdAt: now,
      },
    });
    await writeBookingStatusAudit(tx, {
      bookingId: booking.id,
      fromStatus: booking.status,
      toStatus: "cancelled",
      actor: auditActor,
      reason,
      oldValues: { startsAt: new Date(booking.startsAt) },
      newValues: { cancelledAt: now },
      customerVisible: true,
      createdAt: now,
    });
    await applyBookingFoundationStatus(tx, {
      bookingId: booking.id,
      status: "cancelled",
      now,
      reason,
    });
    await enqueueBookingNotification(tx, booking.id, "booking_cancelled", {
      reason,
      now,
    });
    return { id: booking.id };
  });

  return cancelled;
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

  let updated: { id: string; startsAt: Date; endsAt: Date };
  try {
    updated = await prisma.$transaction(async (tx) => {
      const initial = await tx.booking.findUnique({
        where: { id: input.bookingId },
        select: {
          id: true,
          customerId: true,
          staffId: true,
          serviceId: true,
          status: true,
          startsAt: true,
        },
      });
      if (!initial || (input.customerId && initial.customerId !== input.customerId)) {
        throw new BookingError("Reserva no encontrada.", "invalid");
      }
      // Canonical lock order: scope (Staff) before Booking/Item/Allocation.
      await lockOccupancyScopes(tx, [{ type: "Staff", id: initial.staffId }]);
      await expireExpiredHolds(tx, now);
      const rows = await tx.$queryRaw<
        Array<{
          id: string;
          customerId: string;
          staffId: string;
          serviceId: string;
          status: string;
          startsAt: Date;
          endsAt: Date;
          occupiedUntil: Date;
          durationMinutes: number;
          priceCents: number;
          bufferMinutes: number;
          version: number;
        }>
      >`
        SELECT "id", "customerId", "staffId", "serviceId", "status"::text AS "status",
               "startsAt", "endsAt", "occupiedUntil", "durationMinutes", "priceCents",
               "bufferMinutes", "version"
        FROM "Booking"
        WHERE "id" = ${input.bookingId}
        FOR UPDATE
      `;
      const booking = rows[0];
      if (!booking) throw new BookingError("Reserva no encontrada.", "invalid");
      if (
        booking.customerId !== initial.customerId ||
        booking.staffId !== initial.staffId ||
        booking.serviceId !== initial.serviceId ||
        booking.status !== initial.status ||
        new Date(booking.startsAt).getTime() !== initial.startsAt.getTime()
      ) {
        throw new BookingError(
          "La reserva cambió mientras se reprogramaba. Recarga e inténtalo de nuevo.",
          "conflict",
        );
      }

      const settings = await tx.businessSettings.findUnique({ where: { id: 1 } });
      const resolved = await resolveStaffService(tx, {
        staffId: booking.staffId,
        serviceId: booking.serviceId,
      });
      if (!resolved || !resolved.staff || !resolved.staff.active || resolved.staff.archivedAt) {
        throw new BookingError("El profesional ya no está disponible.", "unavailable");
      }
      if (input.actor === "customer") {
        const actions = getCustomerBookingActions(
          { status: booking.status as BookingStatus, startsAt: new Date(booking.startsAt) },
          resolvedPolicy(settings, resolved),
          now,
        );
        if (!actions.canReschedule) {
          throw new BookingError(actions.rescheduleBlockedReason ?? "No se puede reprogramar esta cita.", "unavailable");
        }
      } else if (booking.status !== "pending" && booking.status !== "confirmed") {
        throw new BookingError(
          "Solo se pueden reprogramar reservas pendientes o confirmadas.",
          "unavailable",
        );
      }
      if (new Date(booking.startsAt).getTime() === input.startsAt.getTime()) {
        throw new BookingError("Elige un horario distinto al actual.", "invalid");
      }

      const availabilitySettings = availabilitySettingsFrom(settings);
      const date = dateInTimeZone(input.startsAt, availabilitySettings.timezone);
      const slots = await calculateSlotsForStaff(tx, {
        date,
        service: {
          id: resolved.service.id,
          durationMinutes: resolved.effective.durationMinutes,
          bufferMinutes: resolved.effective.bufferAfterMinutes,
          bufferBeforeMinutes: resolved.effective.bufferBeforeMinutes,
          bufferAfterMinutes: resolved.effective.bufferAfterMinutes,
        },
        staffId: booking.staffId,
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
          startsAt: slot.startsAt,
          endsAt: slot.endsAt,
          occupiedUntil: slot.occupiedUntil,
          bufferMinutes:
            resolved.effective.bufferAfterMinutes + availabilitySettings.gapMinutes,
          version: { increment: 1 },
        },
        select: {
          id: true,
          startsAt: true,
          endsAt: true,
          occupiedUntil: true,
          bufferMinutes: true,
          version: true,
        },
      });
      await updateBookingFoundationTime(tx, {
        bookingId: booking.id,
        startsAt: result.startsAt,
        endsAt: result.endsAt,
        occupiedFrom: slot.occupiedFrom,
        allocationUntil: slot.allocationUntil,
        occupiedUntil: result.occupiedUntil,
        now,
      });
      const auditActor = await resolveAuditActor(tx, {
        actorUserId: input.actorUserId ?? null,
        actorType: input.actor === "admin" ? "admin" : "customer",
        actorRole: input.actor === "customer" ? "customer" : input.actorRole ?? null,
        channel: input.actor === "admin" ? "panel" : "web",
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
          fromStartsAt: new Date(booking.startsAt),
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
          startsAt: new Date(booking.startsAt),
          endsAt: new Date(booking.endsAt),
          occupiedUntil: new Date(booking.occupiedUntil),
          durationMinutes: booking.durationMinutes,
          priceCents: booking.priceCents,
          bufferMinutes: booking.bufferMinutes,
          version: booking.version,
          staffId: booking.staffId,
          serviceId: booking.serviceId,
        },
        newValues: {
          startsAt: result.startsAt,
          endsAt: result.endsAt,
          occupiedUntil: result.occupiedUntil,
          bufferMinutes: result.bufferMinutes,
          version: result.version,
          staffId: booking.staffId,
          serviceId: booking.serviceId,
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
      staffId: true,
      serviceId: true,
      status: true,
      startsAt: true,
      staff: { select: { id: true, active: true, archivedAt: true } },
    },
  });
  if (!booking || !booking.staff.active || booking.staff.archivedAt) return [];
  const settings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  const resolved = await resolveStaffService(prisma, {
    staffId: booking.staffId,
    serviceId: booking.serviceId,
  });
  if (!resolved || !resolved.effective.enabled) return [];
  const actions = getCustomerBookingActions(
    { status: booking.status, startsAt: booking.startsAt },
    resolvedPolicy(settings, resolved),
    now,
  );
  if (!actions.canReschedule) return [];

  return prisma.$transaction((tx) =>
    calculateSlotsForStaff(tx, {
      date: input.date,
      service: {
        id: resolved.service.id,
        durationMinutes: resolved.effective.durationMinutes,
        bufferMinutes: resolved.effective.bufferAfterMinutes,
        bufferBeforeMinutes: resolved.effective.bufferBeforeMinutes,
        bufferAfterMinutes: resolved.effective.bufferAfterMinutes,
      },
      staffId: booking.staffId,
      settings: availabilitySettingsFrom(settings),
      now,
      excludeBookingId: booking.id,
    }),
  );
}
