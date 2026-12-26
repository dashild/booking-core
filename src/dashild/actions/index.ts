import { Temporal } from "@js-temporal/polyfill";
import { z } from "zod";

import type { ActionHandler, CurrentUser } from "@dashild/core";
import type { BookingStatus, PrismaClient } from "@prisma/client";

import {
  auditActorFromUser,
  auditRoleFromUser,
  writeBookingStatusAudit,
} from "../../domain/audit";
import { localTimeToInstant } from "../../domain/availability";
import { canTransitionBooking } from "../../domain/booking-status";
import { applyBookingFoundationStatus } from "../../domain/booking-foundation";
import { BookingError } from "../../domain/bookings";
import { rescheduleBookingAsAdmin } from "../../domain/customer-bookings";
import { parseTimeInput } from "../../domain/settings";
import { enqueueBookingNotification } from "../../lib/booking-notifications";
import { prisma } from "../../lib/prisma";
import { customerAccountActions } from "./customer-accounts";
import { notificationActions } from "./notifications";
import { staffActions } from "./staff";

const targets: Record<string, BookingStatus> = {
  confirmBooking: "confirmed",
  startBooking: "in_progress",
  completeBooking: "completed",
  cancelBooking: "cancelled",
  noShowBooking: "no_show",
};

function handlerFor(actionName: string): ActionHandler<CurrentUser> {
  return async ({ db, id, values, user }) => {
    const target = targets[actionName];
    if (!target || !id) return { ok: false, message: "Acción no válida." };
    const client = db as PrismaClient;
    const booking = await client.booking.findFirst({
      where: { id },
      select: { id: true, status: true, startsAt: true },
    });
    if (!booking) return { ok: false, message: "Reserva no encontrada." };
    if (!canTransitionBooking(booking.status, target)) {
      return { ok: false, message: "Ese cambio de estado no está permitido." };
    }
    const requestedReason =
      typeof values?.cancellationReason === "string"
        ? values.cancellationReason.trim()
        : "";
    const genericReason =
      typeof values?.reason === "string" ? values.reason.trim() : "";
    const cancellationReason =
      requestedReason || "Cancelada manualmente desde el panel";
    const transitionReason =
      target === "cancelled"
        ? cancellationReason
        : genericReason
          ? genericReason.slice(0, 1000)
          : null;
    const now = new Date();
    await client.$transaction(async (tx) => {
      await tx.booking.update({
        where: { id: booking.id },
        data: {
          status: target,
          ...(target === "cancelled"
            ? { cancelledAt: now, cancellationReason }
            : {}),
        },
      });
      await applyBookingFoundationStatus(tx, {
        bookingId: booking.id,
        status: target,
        now,
        reason: target === "cancelled" ? cancellationReason : undefined,
      });
      await writeBookingStatusAudit(tx, {
        bookingId: booking.id,
        fromStatus: booking.status,
        toStatus: target,
        actor: auditActorFromUser(user, { channel: "panel" }),
        reason: transitionReason,
        oldValues: { startsAt: booking.startsAt },
        newValues: {
          startsAt: booking.startsAt,
          ...(target === "cancelled" ? { cancelledAt: now } : {}),
        },
        customerVisible: true,
        createdAt: now,
      });
      if (target === "confirmed" || target === "cancelled") {
        await tx.bookingEvent.create({
          data: {
            bookingId: booking.id,
            type: target,
            actor: "admin",
            actorUserId: user.id,
            ...(target === "cancelled"
              ? { reason: cancellationReason, createdAt: now }
              : { createdAt: now }),
          },
        });
        await enqueueBookingNotification(
          tx,
          booking.id,
          target === "confirmed" ? "booking_confirmed" : "booking_cancelled",
          {
            reason: target === "cancelled" ? cancellationReason : undefined,
            now,
          },
        );
      }
    });
    return { ok: true, message: "Estado de la reserva actualizado." };
  };
}

const rescheduleSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha no es válida."),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "La hora debe tener formato HH:MM."),
});

const rescheduleBooking: ActionHandler<CurrentUser> = async ({
  db,
  id,
  values,
  user,
}) => {
  if (!id) return { ok: false, message: "Reserva no válida." };
  const parsed = rescheduleSchema.safeParse(values ?? {});
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Indica una fecha y hora válidas.",
    };
  }
  const minute = parseTimeInput(parsed.data.time);
  if (minute === null) {
    return { ok: false, message: "La hora debe tener formato HH:MM." };
  }
  const client = db as PrismaClient;
  const booking = await client.booking.findFirst({
    where: { id },
    select: { id: true },
  });
  if (!booking) return { ok: false, message: "Reserva no encontrada." };

  const settings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: { timezone: true },
  });
  const timezone = settings?.timezone ?? "Europe/Madrid";
  try {
    Temporal.PlainDate.from(parsed.data.date);
    const startsAt = localTimeToInstant(parsed.data.date, minute, timezone);
    await rescheduleBookingAsAdmin({
      bookingId: booking.id,
      startsAt,
      actorUserId: user.id,
      actorRole: auditRoleFromUser(user),
    });
    return {
      ok: true,
      message: "Reserva reprogramada. Se encoló el aviso al cliente.",
    };
  } catch (error) {
    if (error instanceof BookingError) {
      return { ok: false, message: error.message };
    }
    if (error instanceof RangeError) {
      return { ok: false, message: "La fecha u hora no es válida." };
    }
    console.error("No se pudo reprogramar la reserva desde el panel", {
      bookingId: booking.id,
      error: error instanceof Error ? error.message : String(error),
    });
    return { ok: false, message: "No se pudo reprogramar la reserva." };
  }
};

export const resourceActions: Record<
  string,
  Record<string, ActionHandler<CurrentUser>>
> = {
  Booking: {
    newBooking: async () => ({ ok: true, href: "/dashboard/calendar?new=1" }),
    confirmBooking: handlerFor("confirmBooking"),
    startBooking: handlerFor("startBooking"),
    completeBooking: handlerFor("completeBooking"),
    cancelBooking: handlerFor("cancelBooking"),
    noShowBooking: handlerFor("noShowBooking"),
    rescheduleBooking,
  },
  Customer: customerAccountActions,
  Staff: staffActions,
  NotificationMessage: notificationActions,
};
