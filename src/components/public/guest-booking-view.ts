import type {
  BookingCommercialStatus,
  BookingFulfillmentStatus,
} from "@prisma/client";

import { prisma } from "../../lib/prisma";
import {
  mapBookingCardData,
  type CustomerBookingCardData,
} from "../account/booking-view";

export interface GuestBookingBase {
  id: string;
  reference: string;
  commercialStatus: BookingCommercialStatus;
  fulfillmentStatus: BookingFulfillmentStatus;
  priceCents: number;
  currency: string;
}

/**
 * Completa la vista pública de una reserva con sus items y envelope. La
 * autorización del enlace/token se valida antes en `getBookingForGuestToken`;
 * aquí solo se proyectan datos de presentación.
 */
export async function loadGuestBookingView(
  booking: GuestBookingBase,
): Promise<CustomerBookingCardData> {
  const details = await prisma.booking.findUnique({
    where: { id: booking.id },
    select: {
      envelope: { select: { envelopeFrom: true, envelopeUntil: true } },
      items: {
        orderBy: { order: "asc" },
        select: {
          id: true,
          order: true,
          startsAt: true,
          endsAt: true,
          durationMinutes: true,
          priceCents: true,
          currency: true,
          serviceNameSnapshot: true,
          staffNameSnapshot: true,
          fulfillment: true,
          service: { select: { name: true } },
          staff: { select: { firstName: true, lastName: true } },
          resourceExclusiveAllocations: {
            where: { releasedAt: null },
            select: {
              releasedAt: true,
              resource: { select: { name: true, visibleToCustomer: true } },
            },
          },
          resourceSharedUsages: {
            where: { releasedAt: null },
            select: {
              releasedAt: true,
              resource: { select: { name: true, visibleToCustomer: true } },
            },
          },
        },
      },
    },
  });
  return mapBookingCardData(
    {
      id: booking.id,
      reference: booking.reference,
      commercialStatus: booking.commercialStatus,
      fulfillmentStatus: booking.fulfillmentStatus,
      priceCents: booking.priceCents,
      currency: booking.currency,
      envelope: details?.envelope ?? null,
      items: details?.items ?? [],
    },
    booking.currency || "EUR",
  );
}
