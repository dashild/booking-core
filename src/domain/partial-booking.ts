import type { BookingGap, Prisma, StaffAllocation } from "@prisma/client";

import { prisma } from "../lib/prisma";
import {
  AUDIT_EVENT_TYPES,
  resolveAuditActor,
  writeAuditEvent,
} from "./audit";
import { BookingError } from "./booking-error";
import { bookingStatusesFor } from "./booking-foundation";
import { assertPanelBookingAccess, lockBookingState } from "./booking-lifecycle";
import {
  itemOccupiedRange,
  primaryBookingStaffId,
  summarizeBookingItemsTime,
} from "./booking-occupancy";
import {
  assertAllowedStatePair,
  summarizeBookingFulfillment,
} from "./booking-status-view";
import { validatePackPartialCancellation } from "./pricing";
import { releaseResourcesForBooking } from "./resources";
import { requireUserPermission } from "./rbac";
import { getCustomerBookingActions } from "./customer-bookings";
import { readBookingPolicySnapshot } from "./booking-policy";
import { notifyWaitlistBestEffort } from "./waitlist";

export interface PartialCancellationResult {
  bookingId: string;
  cancelledItemId: string;
  remainingItems: number;
  gap: BookingGap | null;
  releasedAllocationIds: string[];
}

function occupiedRange(item: {
  startsAt: Date;
  endsAt: Date;
  bufferBeforeMinutes: number;
  bufferAfterMinutes: number;
  gapMinutes: number;
}) {
  const range = itemOccupiedRange(item);
  return {
    from: range.occupiedFrom,
    until: range.occupiedUntil,
    allocationUntil: range.allocationUntil,
  };
}

async function releaseItemAllocations(
  tx: Prisma.TransactionClient,
  input: { bookingId: string; itemId: string; now: Date; reason: string },
): Promise<string[]> {
  const staffAllocations = await tx.staffAllocation.findMany({
    where: { bookingId: input.bookingId, bookingItemId: input.itemId, releasedAt: null },
    select: { id: true },
  });
  if (staffAllocations.length > 0) {
    await tx.staffAllocation.updateMany({
      where: { id: { in: staffAllocations.map((row) => row.id) } },
      data: { releasedAt: input.now, releaseReason: input.reason },
    });
  }
  await releaseResourcesForBooking(tx, {
    bookingId: input.bookingId,
    bookingItemId: input.itemId,
    now: input.now,
    reason: input.reason,
  });
  return staffAllocations.map((row) => row.id);
}

export async function cancelBookingItem(input: {
  bookingId: string;
  itemId?: string | null;
  order?: number | null;
  actorUserId?: string | null;
  actorRole?: string | null;
  customerId?: string | null;
  reason: string;
  now?: Date;
}): Promise<PartialCancellationResult> {
  const now = input.now ?? new Date();
  const reason = input.reason.trim().slice(0, 1000);
  if (!reason) throw new BookingError("Indica el motivo de la cancelación parcial.", "invalid");
  if (!input.customerId && !input.actorUserId) {
    throw new BookingError(
      "No hay un actor autorizado para cancelar el item.",
      "invalid",
    );
  }
  return prisma.$transaction(async (tx) => {
    const customerMode = Boolean(input.customerId);
    const actor = customerMode
      ? await resolveAuditActor(tx, {
          actorUserId: input.actorUserId ?? null,
          actorType: "customer",
          actorRole: "customer",
          channel: "web",
        })
      : await resolveAuditActor(tx, {
          actorUserId: input.actorUserId ?? null,
          actorRole: input.actorRole ?? null,
          channel: "panel",
        });
    const authorization = customerMode
      ? null
      : await requireUserPermission(
          tx,
          input.actorUserId!,
          "booking.change_status",
        );
    const state = await lockBookingState(tx, input.bookingId, now);
    if (customerMode) {
      if (state.booking.customerId !== input.customerId) {
        throw new BookingError("Reserva no encontrada.", "invalid");
      }
    } else {
      await assertPanelBookingAccess(
        tx,
        { userId: input.actorUserId!, authorization: authorization! },
        state.staffIds,
      );
    }
    const items = state.items;
    const target = input.itemId
      ? items.find((item) => item.id === input.itemId)
      : items.find((item) => item.order === input.order);
    if (!target) throw new BookingError("Item de reserva no encontrado.", "invalid");
    if (target.fulfillment === "cancelled") {
      throw new BookingError("El item ya está cancelado.", "conflict");
    }
    if (customerMode) {
      const settings = await tx.businessSettings.findUnique({ where: { id: 1 } });
      const stored =
        readBookingPolicySnapshot(state.booking.policySnapshot) ??
        readBookingPolicySnapshot(target.policySnapshot) ??
        readBookingPolicySnapshot(state.item.policySnapshot);
      const policy = stored ?? {
        allowCancellation: settings?.allowCancellation ?? false,
        allowRescheduling: settings?.allowRescheduling ?? false,
        cancellationMinutes: settings?.cancellationMinutes ?? 1440,
        reschedulingMinutes: settings?.reschedulingMinutes ?? 1440,
      };
      const firstStartsAt = state.item.startsAt;
      const actions = getCustomerBookingActions(
        {
          commercialStatus: state.booking.commercialStatus,
          fulfillmentStatus: state.booking.fulfillmentStatus,
          startsAt: firstStartsAt,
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
    }
    const activeItems = items.filter((item) => item.fulfillment !== "cancelled");
    const remaining = activeItems.filter((item) => item.id !== target.id);
    const targetStaffId =
      target.staffId ??
      primaryBookingStaffId(remaining) ??
      primaryBookingStaffId(items);
    const oldSummary = summarizeBookingItemsTime(
      items,
      state.envelope,
    );
    if (remaining.length === 0) {
      // Cancelar el último item equivale a cancelar la reserva completa.
      await tx.bookingItem.update({
        where: { id: target.id },
        data: {
          fulfillment: "cancelled",
          cancelledAt: now,
          cancellationReason: reason,
          version: { increment: 1 },
        },
      });
      const released = await releaseItemAllocations(tx, {
        bookingId: input.bookingId,
        itemId: target.id,
        now,
        reason,
      });
      const statuses = bookingStatusesFor("cancelled");
      await tx.booking.update({
        where: { id: input.bookingId },
        data: {
          commercialStatus: statuses.commercialStatus,
          fulfillmentStatus: statuses.fulfillmentStatus,
          priceCents: 0,
          cancelledAt: now,
          cancellationReason: reason,
          version: { increment: 1 },
        },
      });
      await tx.staffAllocation.updateMany({
        where: { bookingId: input.bookingId, releasedAt: null },
        data: { releasedAt: now, releaseReason: reason },
      });
      await releaseResourcesForBooking(tx, {
        bookingId: input.bookingId,
        now,
        reason,
      });
      await tx.bookingEnvelope.updateMany({
        where: { bookingId: input.bookingId },
        data: { staffId: targetStaffId ?? null },
      });
      await writeAuditEvent(tx, {
        eventType: AUDIT_EVENT_TYPES.bookingItemCancelled,
        entityType: "Booking",
        entityId: input.bookingId,
        bookingId: input.bookingId,
        actor,
        reason,
        oldValues: {
          itemOrder: target.order,
          remainingItems: 0,
          priceCents: state.booking.priceCents,
          occupiedUntil: oldSummary?.occupiedUntil ?? null,
        },
        newValues: {
          status: "cancelled",
          itemOrder: target.order,
          priceCents: 0,
        },
        customerVisible: true,
        createdAt: now,
      });
      return {
        bookingId: input.bookingId,
        cancelledItemId: target.id,
        remainingItems: 0,
        gap: null,
        releasedAllocationIds: released,
      };
    }
    if (state.booking.packId) {
      const pack = await tx.pack.findUnique({
        where: { id: state.booking.packId },
        select: { divisible: true },
      });
      validatePackPartialCancellation({
        divisible: pack?.divisible ?? false,
        cancelledCount: 1,
        totalCount: activeItems.length,
      });
    }
    await tx.bookingItem.update({
      where: { id: target.id },
      data: {
        fulfillment: "cancelled",
        cancelledAt: now,
        cancellationReason: reason,
        version: { increment: 1 },
      },
    });
    const released = await releaseItemAllocations(tx, {
      bookingId: input.bookingId,
      itemId: target.id,
      now,
      reason,
    });
    const first = remaining[0]!;
    const last = remaining[remaining.length - 1]!;
    const firstRange = occupiedRange(first);
    const lastRange = occupiedRange(last);
    const targetRange = occupiedRange(target);
    const internal = target.order > first.order && target.order < last.order;
    const envelopeStaffId =
      primaryBookingStaffId(remaining) ?? targetStaffId ?? null;
    let gap: BookingGap | null = null;
    if (internal) {
      gap = await tx.bookingGap.create({
        data: {
          bookingId: input.bookingId,
          staffId: target.staffId ?? targetStaffId ?? null,
          startsAt: targetRange.from,
          endsAt: targetRange.allocationUntil,
          reason,
          createdAt: now,
          updatedAt: now,
        },
      });
    }
    await tx.bookingEnvelope.upsert({
      where: { bookingId: input.bookingId },
      update: {
        staffId: envelopeStaffId,
        envelopeFrom: firstRange.from,
        envelopeUntil: lastRange.until,
        gapMinutes: last.gapMinutes,
      },
      create: {
        bookingId: input.bookingId,
        staffId: envelopeStaffId,
        envelopeFrom: firstRange.from,
        envelopeUntil: lastRange.until,
        gapMinutes: last.gapMinutes,
        createdAt: now,
        updatedAt: now,
      },
    });
    const totalPrice = remaining.reduce((sum, item) => sum + item.priceCents, 0);
    const nextFulfillment = summarizeBookingFulfillment(
      items.map((item) =>
        item.id === target.id ? "cancelled" : item.fulfillment,
      ),
    );
    const nextPair = assertAllowedStatePair({
      commercialStatus: state.booking.commercialStatus,
      fulfillmentStatus: nextFulfillment,
    });
    await tx.booking.update({
      where: { id: input.bookingId },
      data: {
        priceCents: totalPrice,
        fulfillmentStatus: nextPair.fulfillmentStatus,
        version: { increment: 1 },
      },
    });
    await notifyWaitlistBestEffort(tx, {
      startsAt: targetRange.from,
      endsAt: targetRange.until,
      staffId: targetStaffId,
      serviceId: target.serviceId,
      now,
      actorUserId: input.actorUserId ?? null,
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.bookingItemCancelled,
      entityType: "Booking",
      entityId: input.bookingId,
      bookingId: input.bookingId,
      actor,
      reason,
      oldValues: {
        itemOrder: target.order,
        priceCents: state.booking.priceCents,
        occupiedUntil: oldSummary?.occupiedUntil ?? null,
      },
      newValues: {
        itemOrder: target.order,
        remainingItems: remaining.length,
        priceCents: totalPrice,
        fulfillmentStatus: nextPair.fulfillmentStatus,
        occupiedUntil: lastRange.until,
        gapId: gap?.id ?? null,
      },
      customerVisible: true,
      createdAt: now,
    });
    return {
      bookingId: input.bookingId,
      cancelledItemId: target.id,
      remainingItems: remaining.length,
      gap,
      releasedAllocationIds: released,
    };
  });
}

export async function releaseInternalHole(input: {
  bookingId: string;
  gapId: string;
  actorUserId: string;
  actorRole?: string | null;
  reason: string;
  confirm: boolean;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  if (!input.confirm) {
    throw new BookingError(
      "La liberación de un hueco interno requiere confirmación explícita.",
      "invalid",
    );
  }
  const reason = input.reason.trim().slice(0, 1000);
  if (!reason) throw new BookingError("Indica el motivo de la liberación.", "invalid");
  return prisma.$transaction(async (tx) => {
    const actor = await resolveAuditActor(tx, {
      actorUserId: input.actorUserId,
      actorRole: input.actorRole ?? null,
      channel: "panel",
    });
    const authorization = await requireUserPermission(
      tx,
      input.actorUserId,
      "booking.change_status",
    );
    const state = await lockBookingState(tx, input.bookingId, now);
    await assertPanelBookingAccess(
      tx,
      { userId: input.actorUserId, authorization },
      state.staffIds,
    );
    const gap = await tx.bookingGap.findFirst({
      where: { id: input.gapId, bookingId: input.bookingId },
    });
    if (!gap) throw new BookingError("Hueco interno no encontrado.", "invalid");
    if (gap.releasedAt) throw new BookingError("El hueco ya está liberado.", "conflict");
    const staffId = gap.staffId;
    const conflicts = await Promise.all([
      staffId
        ? tx.staffAllocation.findFirst({
            where: {
              staffId,
              bookingId: { not: input.bookingId },
              releasedAt: null,
              occupiedFrom: { lt: gap.endsAt },
              occupiedUntil: { gt: gap.startsAt },
            },
            select: { id: true },
          })
        : Promise.resolve(null),
      staffId
        ? tx.bookingGap.findFirst({
            where: {
              staffId,
              bookingId: { not: input.bookingId },
              releasedAt: null,
              startsAt: { lt: gap.endsAt },
              endsAt: { gt: gap.startsAt },
            },
            select: { id: true },
          })
        : Promise.resolve(null),
      tx.manualBlock.findFirst({
        where: {
          OR: [{ staffId: null }, ...(staffId ? [{ staffId }] : [])],
          startsAt: { lt: gap.endsAt },
          endsAt: { gt: gap.startsAt },
        },
        select: { id: true },
      }),
      staffId
        ? tx.staffAbsence.findFirst({
            where: {
              staffId,
              startsAt: { lt: gap.endsAt },
              endsAt: { gt: gap.startsAt },
            },
            select: { id: true },
          })
        : Promise.resolve(null),
      tx.businessClosure.findFirst({
        where: { startsAt: { lt: gap.endsAt }, endsAt: { gt: gap.startsAt } },
        select: { id: true },
      }),
      tx.hold.findFirst({
        where: {
          status: "active",
          expiresAt: { gt: now },
          OR: [{ staffId: null }, ...(staffId ? [{ staffId }] : [])],
          startsAt: { lt: gap.endsAt },
          endsAt: { gt: gap.startsAt },
        },
        select: { id: true },
      }),
      tx.resourceExclusiveAllocation.findFirst({
        where: {
          releasedAt: null,
          occupiedFrom: { lt: gap.endsAt },
          occupiedUntil: { gt: gap.startsAt },
        },
        select: { id: true },
      }),
      tx.resourceSharedUsage.findFirst({
        where: {
          releasedAt: null,
          startsAt: { lt: gap.endsAt },
          endsAt: { gt: gap.startsAt },
        },
        select: { id: true },
      }),
    ]);
    if (conflicts.some(Boolean)) {
      throw new BookingError(
        "El hueco no puede liberarse: existe ocupación o bloqueo compatible en ese tramo.",
        "conflict",
      );
    }
    const released = await tx.bookingGap.update({
      where: { id: gap.id },
      data: { releasedAt: now, reason },
    });
    await notifyWaitlistBestEffort(tx, {
      startsAt: gap.startsAt,
      endsAt: gap.endsAt,
      staffId,
      serviceId: state.item.serviceId,
      now,
      actorUserId: input.actorUserId,
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.bookingHoleReleased,
      entityType: "Booking",
      entityId: input.bookingId,
      bookingId: input.bookingId,
      actor,
      reason,
      oldValues: { gapId: gap.id, releasedAt: null },
      newValues: { gapId: gap.id, releasedAt: now },
      customerVisible: false,
      createdAt: now,
    });
    return released;
  });
}

export async function listBookingGaps(bookingId: string): Promise<BookingGap[]> {
  return prisma.bookingGap.findMany({
    where: { bookingId },
    orderBy: { startsAt: "asc" },
  });
}

export type { StaffAllocation };
