import { Temporal } from "@js-temporal/polyfill";

import { prisma } from "../lib/prisma";
import {
  calculateAvailabilityForStaff,
  calculateResourceOnlyAvailability,
} from "./availability-engine";
import type { Slot } from "./availability";

export interface PublicAvailabilityInput {
  date: string;
  serviceId: string;
  variantId?: string | null;
  staffId?: string | null;
  now?: Date;
}

export async function getPublicAvailability(input: PublicAvailabilityInput): Promise<Slot[]> {
  try {
    Temporal.PlainDate.from(input.date);
  } catch {
    return [];
  }
  const settings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: {
      timezone: true,
      slotMinutes: true,
      minLeadMinutes: true,
      maxLeadDays: true,
      gapMinutes: true,
    },
  });
  const timezone = settings?.timezone ?? "Europe/Madrid";
  const effective = {
    timezone,
    slotMinutes: settings?.slotMinutes ?? 15,
    minLeadMinutes: settings?.minLeadMinutes ?? 60,
    maxLeadDays: settings?.maxLeadDays ?? 30,
    gapMinutes: settings?.gapMinutes ?? 0,
  };

  const service = await prisma.service.findFirst({
    where: { id: input.serviceId, active: true, archivedAt: null },
    select: {
      id: true,
      durationMinutes: true,
      bufferAfterMinutes: true,
      bufferBeforeMinutes: true,
    },
  });
  if (!service) return [];
  if (input.variantId) {
    const variant = await prisma.serviceVariant.findFirst({
      where: {
        id: input.variantId,
        serviceId: service.id,
        active: true,
        archivedAt: null,
      },
      select: { id: true },
    });
    if (!variant) return [];
  }

  const staff = await prisma.staff.findMany({
    where: {
      active: true,
      publiclyBookable: true,
      archivedAt: null,
      ...(input.staffId ? { id: input.staffId } : {}),
      staffServices: { some: { serviceId: service.id } },
    },
    select: { id: true },
  });
  if (staff.length === 0) return [];

  return calculateAvailabilityForStaff(prisma, {
    date: input.date,
    serviceId: service.id,
    variantId: input.variantId ?? null,
    service: {
      durationMinutes: service.durationMinutes,
      bufferAfterMinutes: service.bufferAfterMinutes,
      bufferBeforeMinutes: service.bufferBeforeMinutes,
    },
    staffIds: staff.map((member) => member.id),
    settings: effective,
    now: input.now ?? new Date(),
    onlyBookableOnline: true,
  });
}

export async function getPublicResourceOnlyAvailability(input: {
  date: string;
  serviceId: string;
  variantId?: string | null;
  now?: Date;
}): Promise<Slot[]> {
  try {
    Temporal.PlainDate.from(input.date);
  } catch {
    return [];
  }
  const settings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: { onlineBooking: true, allowResourceOnlyPublicBooking: true },
  });
  if (!settings?.onlineBooking || !settings.allowResourceOnlyPublicBooking) {
    return [];
  }
  return calculateResourceOnlyAvailability(prisma, {
    date: input.date,
    serviceId: input.serviceId,
    variantId: input.variantId ?? null,
    now: input.now,
  });
}
