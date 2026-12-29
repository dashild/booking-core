import type { Prisma } from "@prisma/client";

import {
  statePairForDisplayStatus,
  type BookingDisplayStatus,
  type BookingStatePair,
} from "./booking-status-view";

/**
 * Pareja persistida (`commercialStatus`, `fulfillmentStatus`) correspondiente a
 * un estado de presentación. Sustituye al antiguo enum `BookingStatus`.
 */
export function bookingStatusesFor(
  status: BookingDisplayStatus,
): BookingStatePair {
  return statePairForDisplayStatus(status);
}

export async function createBookingFoundation(
  tx: Prisma.TransactionClient,
  input: {
    bookingId: string;
    service: {
      id: string;
      name: string;
      durationMinutes: number;
      priceCents: number;
    };
    variant?: { id: string; name: string } | null;
    staff: { id: string; firstName: string; lastName: string };
    startsAt: Date;
    endsAt: Date;
    occupiedFrom: Date;
    allocationUntil: Date;
    occupiedUntil: Date;
    bufferBeforeMinutes: number;
    bufferAfterMinutes: number;
    gapMinutes: number;
    currency: string;
    policySnapshot: Prisma.InputJsonValue;
    status: BookingDisplayStatus;
    now: Date;
  },
): Promise<{ itemId: string; allocationId: string; envelopeId: string }> {
  const { fulfillmentStatus } = statePairForDisplayStatus(input.status);
  const item = await tx.bookingItem.create({
    data: {
      bookingId: input.bookingId,
      serviceId: input.service.id,
      variantId: input.variant?.id ?? null,
      staffId: input.staff.id,
      order: 1,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      originalStartsAt: input.startsAt,
      originalEndsAt: input.endsAt,
      durationMinutes: input.service.durationMinutes,
      bufferBeforeMinutes: input.bufferBeforeMinutes,
      bufferAfterMinutes: input.bufferAfterMinutes,
      gapMinutes: input.gapMinutes,
      priceCents: input.service.priceCents,
      currency: input.currency,
      policySnapshot: input.policySnapshot,
      serviceNameSnapshot: input.variant
        ? `${input.service.name} · ${input.variant.name}`
        : input.service.name,
      staffNameSnapshot: `${input.staff.firstName} ${input.staff.lastName}`.trim(),
      fulfillment: fulfillmentStatus,
      createdAt: input.now,
      updatedAt: input.now,
    },
    select: { id: true },
  });
  const allocation = await tx.staffAllocation.create({
    data: {
      bookingId: input.bookingId,
      bookingItemId: item.id,
      staffId: input.staff.id,
      occupiedFrom: input.occupiedFrom,
      occupiedUntil: input.allocationUntil,
      createdAt: input.now,
      updatedAt: input.now,
    },
    select: { id: true },
  });
  const envelope = await tx.bookingEnvelope.create({
    data: {
      bookingId: input.bookingId,
      staffId: input.staff.id,
      envelopeFrom: input.occupiedFrom,
      envelopeUntil: input.occupiedUntil,
      gapMinutes: input.gapMinutes,
      createdAt: input.now,
      updatedAt: input.now,
    },
    select: { id: true },
  });
  return {
    itemId: item.id,
    allocationId: allocation.id,
    envelopeId: envelope.id,
  };
}

export async function updateBookingFoundationTime(
  tx: Prisma.TransactionClient,
  input: {
    bookingId: string;
    startsAt: Date;
    endsAt: Date;
    occupiedFrom: Date;
    allocationUntil: Date;
    occupiedUntil: Date;
    now: Date;
  },
): Promise<void> {
  await tx.bookingItem.updateMany({
    where: {
      bookingId: input.bookingId,
      fulfillment: { not: "cancelled" },
    },
    data: {
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      version: { increment: 1 },
    },
  });
  await tx.staffAllocation.updateMany({
    where: { bookingId: input.bookingId, releasedAt: null },
    data: {
      occupiedFrom: input.occupiedFrom,
      occupiedUntil: input.allocationUntil,
    },
  });
  await tx.bookingEnvelope.updateMany({
    where: { bookingId: input.bookingId },
    data: {
      envelopeFrom: input.occupiedFrom,
      envelopeUntil: input.occupiedUntil,
    },
  });
}

export async function applyBookingFoundationStatus(
  tx: Prisma.TransactionClient,
  input: {
    bookingId: string;
    status: BookingDisplayStatus;
    now: Date;
    reason?: string | null;
  },
): Promise<void> {
  const pair = statePairForDisplayStatus(input.status);
  const releases =
    input.status === "cancelled" || input.status === "expired";
  await tx.booking.update({
    where: { id: input.bookingId },
    data: {
      commercialStatus: pair.commercialStatus,
      fulfillmentStatus: pair.fulfillmentStatus,
      version: { increment: 1 },
      ...(releases
        ? {
            cancelledAt: input.now,
            cancellationReason:
              input.reason?.trim().slice(0, 1000) ||
              (input.status === "expired" ? "expired" : "cancelled"),
          }
        : {}),
      ...(input.status === "expired" ? { expiredAt: input.now } : {}),
    },
  });
  await tx.bookingItem.updateMany({
    where: {
      bookingId: input.bookingId,
      fulfillment: { not: "cancelled" },
    },
    data: {
      fulfillment: pair.fulfillmentStatus,
      ...(releases
        ? {
            cancelledAt: input.now,
            cancellationReason:
              input.reason?.trim().slice(0, 1000) ||
              (input.status === "expired" ? "expired" : "cancelled"),
          }
        : {}),
    },
  });
  if (releases) {
    await tx.staffAllocation.updateMany({
      where: { bookingId: input.bookingId, releasedAt: null },
      data: {
        releasedAt: input.now,
        releaseReason:
          input.reason?.trim().slice(0, 500) ||
          (input.status === "expired" ? "expired" : "cancelled"),
      },
    });
  }
}
