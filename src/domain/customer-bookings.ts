import { Temporal } from "@js-temporal/polyfill";
import type { BookingStatus } from "@prisma/client";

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
  const booking = await cancelCustomerBookingLifecycle({
    bookingId: input.bookingId,
    customerId: input.customerId,
    reason,
    actorUserId: input.actorUserId ?? null,
    now,
    validatePolicy: async (tx, state: LockedBookingState) => {
      const settings = await tx.businessSettings.findUnique({ where: { id: 1 } });
      const resolved =
        state.item.policySnapshot || !state.booking.staffId
          ? null
          : await resolveStaffService(tx, {
              staffId: state.booking.staffId,
              serviceId: state.booking.serviceId,
            });
      const policy = storedOrResolvedPolicy(
        settings,
        resolved,
        state.booking.policySnapshot,
        state.item.policySnapshot,
      );
      const actions = getCustomerBookingActions(
        {
          status: state.booking.status,
          startsAt: state.booking.startsAt,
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
        staffId: true,
        serviceId: true,
        status: true,
        startsAt: true,
        policySnapshot: true,
        items: {
          where: { order: 1 },
          take: 1,
          select: { policySnapshot: true },
        },
      },
    });
    if (!initial) throw new BookingError("Reserva no encontrada.", "invalid");
    if (input.customerId && initial.customerId !== input.customerId) {
      throw new BookingError("Reserva no encontrada.", "invalid");
    }
    if (!initial.staffId) {
      throw new BookingError(
        "La reserva no tiene profesional asignado para reprogramar.",
        "unavailable",
      );
    }
    if (initial.status !== "pending" && initial.status !== "confirmed") {
      throw new BookingError(
        "Solo se pueden reprogramar reservas pendientes o confirmadas.",
        "unavailable",
      );
    }
    if (initial.startsAt.getTime() === input.startsAt.getTime()) {
      throw new BookingError("Elige un horario distinto al actual.", "invalid");
    }
    if (input.actor === "customer") {
      const settings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
      const resolved = await resolveStaffService(prisma, {
        staffId: initial.staffId,
        serviceId: initial.serviceId,
      });
      const actions = getCustomerBookingActions(
        { status: initial.status, startsAt: initial.startsAt },
        storedOrResolvedPolicy(
          settings,
          resolved,
          initial.policySnapshot ?? undefined,
          initial.items[0]?.policySnapshot,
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

  let updated: { id: string; startsAt: Date; endsAt: Date };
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
      if (initial.staffId) {
        await lockOccupancyScopes(tx, [{ type: "Staff", id: initial.staffId }]);
      }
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
      if (!booking.staffId) {
        throw new BookingError(
          "La reserva no tiene profesional asignado para reprogramar.",
          "unavailable",
        );
      }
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
      if (
        !resolved ||
        !resolved.staff ||
        !resolved.staff.active ||
        resolved.staff.archivedAt ||
        !booking.staffId
      ) {
        throw new BookingError("El profesional ya no está disponible.", "unavailable");
      }
      const policyItem = await tx.bookingItem.findFirst({
        where: { bookingId: booking.id, order: 1 },
        select: { policySnapshot: true },
      });
      if (!booking.staffId) {
        throw new BookingError("La reserva no tiene profesional asignado.", "unavailable");
      }
      if (input.actor === "customer") {
        const actions = getCustomerBookingActions(
          { status: booking.status as BookingStatus, startsAt: new Date(booking.startsAt) },
          storedOrResolvedPolicy(
            settings,
            resolved,
            undefined,
            policyItem?.policySnapshot,
          ),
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
      const foundationItem = await tx.bookingItem.findFirst({
        where: { bookingId: booking.id, order: 1 },
        select: { id: true, serviceId: true, variantId: true },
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
      const oldStartsAt = new Date(booking.startsAt);
      const oldOccupiedUntil = new Date(booking.occupiedUntil);
      await releaseResourcesForBooking(tx, {
        bookingId: booking.id,
        now,
        reason: "Reprogramada",
      });
      await allocateResourcesForBookingItem(tx, {
        bookingId: booking.id,
        bookingItemId: foundationItem?.id ?? null,
        serviceId: foundationItem?.serviceId ?? booking.serviceId,
        variantId: foundationItem?.variantId ?? null,
        occupiedFrom: slot.occupiedFrom,
        occupiedUntil: slot.allocationUntil,
        timezone: availabilitySettings.timezone,
        actor: auditActor,
      });
      await notifyWaitlistBestEffort(tx, {
        startsAt: oldStartsAt,
        endsAt: oldOccupiedUntil,
        staffId: booking.staffId,
        serviceId: booking.serviceId,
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
      policySnapshot: true,
      items: {
        where: { order: 1 },
        orderBy: { order: "asc" },
        select: { policySnapshot: true },
        take: 1,
      },
      staff: { select: { id: true, active: true, archivedAt: true } },
    },
  });
  if (!booking || !booking.staff || !booking.staff.active || booking.staff.archivedAt) {
    return [];
  }
  const settings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  if (!booking.staffId) return [];
  const resolved = await resolveStaffService(prisma, {
    staffId: booking.staffId,
    serviceId: booking.serviceId,
  });
  if (!resolved || !resolved.effective.enabled) return [];
  const actions = getCustomerBookingActions(
    { status: booking.status, startsAt: booking.startsAt },
    storedOrResolvedPolicy(
      settings,
      resolved,
      booking.policySnapshot,
      booking.items[0]?.policySnapshot,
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
        bufferMinutes: resolved.effective.bufferAfterMinutes,
        bufferBeforeMinutes: resolved.effective.bufferBeforeMinutes,
        bufferAfterMinutes: resolved.effective.bufferAfterMinutes,
      },
      staffId: booking.staffId!,
      settings: availabilitySettingsFrom(settings),
      now,
      excludeBookingId: booking.id,
    }),
  );
}
