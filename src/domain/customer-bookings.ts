import { Temporal } from "@js-temporal/polyfill";
import type { BookingStatus } from "@prisma/client";

import { notifyBookingModified, notifyBookingStatus } from "../lib/booking-notifications";
import { prisma } from "../lib/prisma";
import { dateInTimeZone, type Slot } from "./availability";
import {
  BookingError,
  availabilitySettingsFrom,
  calculateSlotsForStaff,
} from "./bookings";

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
    const rows = await tx.$queryRaw<
      Array<{ id: string; customerId: string; status: string; startsAt: Date }>
    >`
      SELECT "id", "customerId", "status"::text AS "status", "startsAt"
      FROM "Booking"
      WHERE "id" = ${input.bookingId} AND "customerId" = ${input.customerId}
      FOR UPDATE
    `;
    const booking = rows[0];
    if (!booking) throw new BookingError("Reserva no encontrada.", "invalid");

    const settings = await tx.businessSettings.findUnique({ where: { id: 1 } });
    const actions = getCustomerBookingActions(
      { status: booking.status as BookingStatus, startsAt: new Date(booking.startsAt) },
      {
        allowCancellation: settings?.allowCancellation ?? false,
        allowRescheduling: settings?.allowRescheduling ?? false,
        cancellationMinutes: settings?.cancellationMinutes ?? 1440,
        reschedulingMinutes: settings?.reschedulingMinutes ?? 1440,
      },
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
    await tx.bookingNotification.deleteMany({
      where: {
        bookingId: booking.id,
        kind: "booking_reminder",
        status: { in: ["pending", "failed"] },
      },
    });
    return { id: booking.id };
  });

  await notifyBookingStatus(cancelled.id, "cancelled", reason).catch((error: unknown) => {
    console.error("No se pudo encolar el correo de cancelación", {
      bookingId: cancelled.id,
      error: error instanceof Error ? error.message : String(error),
    });
  });
  return cancelled;
}

async function rescheduleBookingCore(input: {
  bookingId: string;
  customerId?: string;
  startsAt: Date;
  actor: "customer" | "admin";
  actorUserId?: string | null;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  if (Number.isNaN(input.startsAt.getTime())) {
    throw new BookingError("La nueva fecha u hora no es válida.", "invalid");
  }

  let updated: { id: string; startsAt: Date; endsAt: Date };
  try {
    updated = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<
        Array<{
          id: string;
          customerId: string;
          staffId: string;
          serviceId: string;
          status: string;
          startsAt: Date;
        }>
      >`
        SELECT "id", "customerId", "staffId", "serviceId", "status"::text AS "status", "startsAt"
        FROM "Booking"
        WHERE "id" = ${input.bookingId}
        FOR UPDATE
      `;
      const booking = rows[0];
      if (!booking || (input.customerId && booking.customerId !== input.customerId)) {
        throw new BookingError("Reserva no encontrada.", "invalid");
      }

      // Same lock order as createBooking: Staff row first when changing a slot.
      const staffRows = await tx.$queryRaw<Array<{ id: string; active: boolean }>>`
        SELECT "id", "active" FROM "Staff" WHERE "id" = ${booking.staffId} FOR UPDATE
      `;
      const staff = staffRows[0];
      if (!staff || !staff.active) {
        throw new BookingError("El profesional ya no está disponible.", "unavailable");
      }

      const settings = await tx.businessSettings.findUnique({ where: { id: 1 } });
      if (input.actor === "customer") {
        const actions = getCustomerBookingActions(
          { status: booking.status as BookingStatus, startsAt: new Date(booking.startsAt) },
          {
            allowCancellation: settings?.allowCancellation ?? false,
            allowRescheduling: settings?.allowRescheduling ?? false,
            cancellationMinutes: settings?.cancellationMinutes ?? 1440,
            reschedulingMinutes: settings?.reschedulingMinutes ?? 1440,
          },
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

      const service = await tx.service.findUnique({ where: { id: booking.serviceId } });
      if (!service) throw new BookingError("El servicio ya no está disponible.", "unavailable");

      const availabilitySettings = availabilitySettingsFrom(settings);
      const date = dateInTimeZone(input.startsAt, availabilitySettings.timezone);
      const slots = await calculateSlotsForStaff(tx, {
        date,
        service: {
          id: service.id,
          durationMinutes: service.durationMinutes,
          bufferMinutes: service.bufferMinutes,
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
        },
        select: { id: true, startsAt: true, endsAt: true },
      });
      await tx.bookingEvent.create({
        data: {
          bookingId: booking.id,
          type: "modified",
          actor: input.actor,
          actorUserId: input.actorUserId ?? null,
          fromStartsAt: new Date(booking.startsAt),
          toStartsAt: slot.startsAt,
          reason:
            input.actor === "customer"
              ? "Reprogramada por el cliente"
              : "Reprogramada por el negocio",
          createdAt: now,
        },
      });
      await tx.bookingNotification.deleteMany({
        where: {
          bookingId: booking.id,
          kind: "booking_reminder",
          status: { in: ["pending", "failed"] },
        },
      });
      return result;
    });
  } catch (error) {
    if (error instanceof BookingError) throw error;
    if (error instanceof Error && error.message.includes("Booking_staff_no_overlap")) {
      throw new BookingError("La franja acaba de ocuparse. Elige otra hora.", "conflict");
    }
    throw error;
  }

  await notifyBookingModified(updated.id).catch((error: unknown) => {
    console.error("No se pudo encolar el correo de modificación", {
      bookingId: updated.id,
      error: error instanceof Error ? error.message : String(error),
    });
  });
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
    include: {
      service: {
        select: { id: true, durationMinutes: true, bufferMinutes: true },
      },
      staff: { select: { id: true, active: true } },
    },
  });
  if (!booking || !booking.staff.active) return [];
  const settings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  const actions = getCustomerBookingActions(
    booking,
    {
      allowCancellation: settings?.allowCancellation ?? false,
      allowRescheduling: settings?.allowRescheduling ?? false,
      cancellationMinutes: settings?.cancellationMinutes ?? 1440,
      reschedulingMinutes: settings?.reschedulingMinutes ?? 1440,
    },
    now,
  );
  if (!actions.canReschedule) return [];

  return prisma.$transaction((tx) =>
    calculateSlotsForStaff(tx, {
      date: input.date,
      service: booking.service,
      staffId: booking.staffId,
      settings: availabilitySettingsFrom(settings),
      now,
      excludeBookingId: booking.id,
    }),
  );
}
