import type {
  BookingCommercialStatus,
  BookingFulfillmentStatus,
  BookingStatus,
  Prisma,
} from "@prisma/client";

export function bookingStatusesFor(status: BookingStatus): {
  commercialStatus: BookingCommercialStatus;
  fulfillmentStatus: BookingFulfillmentStatus;
} {
  switch (status) {
    case "pending":
      return { commercialStatus: "pending", fulfillmentStatus: "scheduled" };
    case "confirmed":
      return { commercialStatus: "confirmed", fulfillmentStatus: "scheduled" };
    case "in_progress":
      return { commercialStatus: "confirmed", fulfillmentStatus: "in_progress" };
    case "completed":
      return { commercialStatus: "confirmed", fulfillmentStatus: "completed" };
    case "no_show":
      return { commercialStatus: "confirmed", fulfillmentStatus: "no_show" };
    case "interrupted":
      return { commercialStatus: "confirmed", fulfillmentStatus: "interrupted" };
    case "cancelled":
      return { commercialStatus: "cancelled", fulfillmentStatus: "cancelled" };
    case "expired":
      return { commercialStatus: "expired", fulfillmentStatus: "cancelled" };
  }
}

export async function createBookingFoundation(
  tx: Prisma.TransactionClient,
  input: {
    bookingId: string;
    service: {
      id: string;
      name: string;
      durationMinutes: number;
      bufferMinutes: number;
      priceCents: number;
    };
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
    policySnapshot?: Prisma.InputJsonValue | null;
    status: BookingStatus;
    now: Date;
  },
): Promise<{ itemId: string; allocationId: string; envelopeId: string }> {
  const { fulfillmentStatus } = bookingStatusesFor(input.status);
  const item = await tx.bookingItem.create({
    data: {
      bookingId: input.bookingId,
      serviceId: input.service.id,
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
      ...(input.policySnapshot ? { policySnapshot: input.policySnapshot } : {}),
      serviceNameSnapshot: input.service.name,
      staffNameSnapshot: `${input.staff.firstName} ${input.staff.lastName}`.trim(),
      snapshotStatus: "complete",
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
      envelopeFrom: input.occupiedFrom,
      envelopeUntil: input.occupiedUntil,
      gapMinutes: input.gapMinutes,
      snapshotStatus: "complete",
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
    where: { bookingId: input.bookingId, order: 1 },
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
    status: BookingStatus;
    now: Date;
    reason?: string | null;
  },
): Promise<void> {
  const { fulfillmentStatus } = bookingStatusesFor(input.status);
  const releases =
    input.status === "cancelled" || input.status === "expired";
  await tx.bookingItem.updateMany({
    where: { bookingId: input.bookingId },
    data: {
      fulfillment: fulfillmentStatus,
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
