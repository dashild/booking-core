import { Temporal } from "@js-temporal/polyfill";
import { z } from "zod";

import type { ActionHandler, CurrentUser } from "@dashild/core";
import type { PrismaClient } from "@prisma/client";

import {
  auditRoleFromUser,
} from "../../domain/audit";
import { localTimeToInstant } from "../../domain/availability";
import { BookingError } from "../../domain/bookings";
import type { BookingDisplayStatus } from "../../domain/booking-status-view";
import {
  cancelBookingAsAdmin,
  completeBooking,
  confirmBooking,
  correctBookingStatus,
  expirePendingBooking,
  interruptBooking,
  markBookingNoShow,
  releaseBookingEarly,
  startBooking,
} from "../../domain/booking-lifecycle";
import { rescheduleBookingAsAdmin } from "../../domain/customer-bookings";
import { PermissionDeniedError } from "../../domain/rbac";
import { parseTimeInput } from "../../domain/settings";
import { prisma } from "../../lib/prisma";
import { customerAccountActions } from "./customer-accounts";
import { customerCsvActions } from "./customer-csv";
import { h3BookingActions, h3ServiceActions, h3StaffActions } from "./h3";
import { notificationActions } from "./notifications";
import { staffActions } from "./staff";

const bookingStatuses = [
  "pending",
  "confirmed",
  "in_progress",
  "completed",
  "cancelled",
  "no_show",
  "interrupted",
  "expired",
] as const satisfies readonly BookingDisplayStatus[];

function reasonFromValues(values: Record<string, unknown> | undefined): string | null {
  if (typeof values?.cancellationReason === "string" && values.cancellationReason.trim()) {
    return values.cancellationReason.trim();
  }
  if (typeof values?.reason === "string" && values.reason.trim()) {
    return values.reason.trim();
  }
  return null;
}

type TransitionAction = (input: {
  bookingId: string;
  actorUserId: string;
  actorRole?: string | null;
  reason?: string | null;
  now?: Date;
}) => Promise<unknown>;

const transitionActions: Record<string, TransitionAction> = {
  confirmBooking,
  startBooking,
  completeBooking,
  cancelBooking: cancelBookingAsAdmin,
  noShowBooking: markBookingNoShow,
  interruptBooking,
  expireBooking: (input) =>
    expirePendingBooking({
      bookingId: input.bookingId,
      actorUserId: input.actorUserId,
      reason: input.reason,
      now: input.now,
    }),
};

async function bookingVisibleToActor(
  db: PrismaClient,
  id: string,
): Promise<boolean> {
  try {
    const booking = await db.booking.findFirst({
      where: { id },
      select: { id: true },
    });
    return Boolean(booking);
  } catch (error) {
    console.error("No se pudo resolver el alcance de la reserva", {
      bookingId: id,
      error: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}

function withVisibleBooking(
  handler: ActionHandler<CurrentUser>,
): ActionHandler<CurrentUser> {
  return async (context) => {
    if (!context.id) return { ok: false, message: "Reserva no válida." };
    if (
      !(await bookingVisibleToActor(context.db as PrismaClient, context.id))
    ) {
      return { ok: false, message: "Reserva no encontrada." };
    }
    return handler(context);
  };
}

function handlerFor(actionName: string): ActionHandler<CurrentUser> {
  return async ({ db, id, values, user }) => {
    const action = transitionActions[actionName];
    if (!action || !id) return { ok: false, message: "Acción no válida." };
    if (!(await bookingVisibleToActor(db as PrismaClient, id))) {
      return { ok: false, message: "Reserva no encontrada." };
    }
    try {
      await action({
        bookingId: id,
        actorUserId: user.id,
        actorRole: auditRoleFromUser(user),
        reason: reasonFromValues(values),
      });
      return { ok: true, message: "Estado de la reserva actualizado." };
    } catch (error) {
      if (error instanceof BookingError || error instanceof PermissionDeniedError) {
        return { ok: false, message: error.message };
      }
      console.error("No se pudo cambiar el estado de la reserva", {
        bookingId: id,
        actionName,
        error: error instanceof Error ? error.message : String(error),
      });
      return { ok: false, message: "No se pudo actualizar la reserva." };
    }
  };
}

const releaseEarly: ActionHandler<CurrentUser> = async ({
  db,
  id,
  values,
  user,
}) => {
  if (!id) return { ok: false, message: "Reserva no válida." };
  if (!(await bookingVisibleToActor(db as PrismaClient, id))) {
    return { ok: false, message: "Reserva no encontrada." };
  }
  const reason =
    typeof values?.reason === "string" && values.reason.trim()
      ? values.reason.trim()
      : null;
  try {
    await releaseBookingEarly({
      bookingId: id,
      actorUserId: user.id,
      actorRole: auditRoleFromUser(user),
      confirm: true,
      reason,
    });
    return { ok: true, message: "Ocupación restante liberada." };
  } catch (error) {
    if (error instanceof BookingError || error instanceof PermissionDeniedError) {
      return { ok: false, message: error.message };
    }
    console.error("No se pudo liberar la ocupación restante", {
      bookingId: id,
      error: error instanceof Error ? error.message : String(error),
    });
    return { ok: false, message: "No se pudo liberar la ocupación." };
  }
};

const correctStatus: ActionHandler<CurrentUser> = async ({
  db,
  id,
  values,
  user,
}) => {
  if (!id) return { ok: false, message: "Reserva no válida." };
  if (!(await bookingVisibleToActor(db as PrismaClient, id))) {
    return { ok: false, message: "Reserva no encontrada." };
  }
  const parsed = z
    .object({
      toStatus: z.enum(bookingStatuses),
      reason: z.string().trim().min(1, "Indica el motivo de la corrección.").max(1000),
    })
    .safeParse(values ?? {});
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Revisa la corrección.",
    };
  }
  try {
    await correctBookingStatus({
      bookingId: id,
      toStatus: parsed.data.toStatus,
      actorUserId: user.id,
      actorRole: auditRoleFromUser(user),
      reason: parsed.data.reason,
    });
    return { ok: true, message: "Estado de la reserva corregido y auditado." };
  } catch (error) {
    if (error instanceof BookingError || error instanceof PermissionDeniedError) {
      return { ok: false, message: error.message };
    }
    console.error("No se pudo corregir el estado de la reserva", {
      bookingId: id,
      error: error instanceof Error ? error.message : String(error),
    });
    return { ok: false, message: "No se pudo corregir el estado." };
  }
};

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
  if (!(await bookingVisibleToActor(client, id))) {
    return { ok: false, message: "Reserva no encontrada." };
  }

  const settings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: { timezone: true },
  });
  const timezone = settings?.timezone ?? "Europe/Madrid";
  try {
    Temporal.PlainDate.from(parsed.data.date);
    const startsAt = localTimeToInstant(parsed.data.date, minute, timezone);
    await rescheduleBookingAsAdmin({
      bookingId: id,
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
      bookingId: id,
      error: error instanceof Error ? error.message : String(error),
    });
    return { ok: false, message: "No se pudo reprogramar la reserva." };
  }
};

const customerCombinedActions: Record<string, ActionHandler<CurrentUser>> = {
  ...customerAccountActions,
  ...customerCsvActions,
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
    interruptBooking: handlerFor("interruptBooking"),
    expireBooking: handlerFor("expireBooking"),
    releaseEarly,
    correctBookingStatus: correctStatus,
    rescheduleBooking,
    downloadIcs: h3BookingActions.downloadIcs!,
    cancelBookingItem: withVisibleBooking(h3BookingActions.cancelBookingItem!),
    releaseInternalHole: withVisibleBooking(h3BookingActions.releaseInternalHole!),
    changeBookingTerms: withVisibleBooking(h3BookingActions.changeBookingTerms!),
  },
  Customer: customerCombinedActions,
  Staff: {
    resendStaffInvite: staffActions.resendStaffInvite!,
    saveStaffService: h3StaffActions.saveStaffService!,
    saveStaffServiceVariant: h3StaffActions.saveStaffServiceVariant!,
  },
  Service: {
    createGroupSession: h3ServiceActions.createGroupSession!,
    createScheduleRule: h3ServiceActions.createScheduleRule!,
    createScheduleException: h3ServiceActions.createScheduleException!,
    createScheduleSeason: h3ServiceActions.createScheduleSeason!,
    scheduleImpact: h3ServiceActions.scheduleImpact!,
    previewSeries: h3ServiceActions.previewSeries!,
    createSeries: h3ServiceActions.createSeries!,
    createSessionSeries: h3ServiceActions.createSessionSeries!,
    createWaitlistEntry: h3ServiceActions.createWaitlistEntry!,
    createServiceVariant: h3ServiceActions.createServiceVariant!,
    createResource: h3ServiceActions.createResource!,
    addResourceRequirement: h3ServiceActions.addResourceRequirement!,
  },
  NotificationMessage: notificationActions,
};
