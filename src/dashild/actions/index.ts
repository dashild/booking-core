import type { ActionHandler, CurrentUser } from "@dashild/core";
import type { BookingStatus, PrismaClient } from "@prisma/client";

import { canTransitionBooking } from "../../domain/booking-status";
import { notifyBookingStatus } from "../../lib/booking-notifications";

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
      select: { id: true, status: true },
    });
    if (!booking) return { ok: false, message: "Reserva no encontrada." };
    if (!canTransitionBooking(booking.status, target)) {
      return { ok: false, message: "Ese cambio de estado no está permitido." };
    }
    const requestedReason =
      typeof values?.cancellationReason === "string"
        ? values.cancellationReason.trim()
        : "";
    const cancellationReason =
      requestedReason || "Cancelada manualmente desde el panel";
    await client.$transaction(async (tx) => {
      await tx.booking.update({
        where: { id: booking.id },
        data: {
          status: target,
          ...(target === "cancelled"
            ? { cancelledAt: new Date(), cancellationReason }
            : {}),
        },
      });
      if (target === "confirmed" || target === "cancelled") {
        await tx.bookingEvent.create({
          data: {
            bookingId: booking.id,
            type: target,
            actor: "admin",
            actorUserId: user.id,
            ...(target === "cancelled" ? { reason: cancellationReason } : {}),
          },
        });
      }
      if (target === "cancelled") {
        await tx.bookingNotification.deleteMany({
          where: {
            bookingId: booking.id,
            kind: "booking_reminder",
            status: { in: ["pending", "failed"] },
          },
        });
      }
    });
    if (target === "confirmed" || target === "cancelled") {
      await notifyBookingStatus(
        booking.id,
        target,
        target === "cancelled" ? cancellationReason : undefined,
      ).catch((error: unknown) => {
        console.error("No se pudo encolar el correo de cambio de estado", {
          bookingId: booking.id,
          error: error instanceof Error ? error.message : String(error),
        });
      });
    }
    return { ok: true, message: "Estado de la reserva actualizado." };
  };
}

export const resourceActions: Record<
  string,
  Record<string, ActionHandler<CurrentUser>>
> = {
  Booking: {
    confirmBooking: handlerFor("confirmBooking"),
    startBooking: handlerFor("startBooking"),
    completeBooking: handlerFor("completeBooking"),
    cancelBooking: handlerFor("cancelBooking"),
    noShowBooking: handlerFor("noShowBooking"),
  },
};
