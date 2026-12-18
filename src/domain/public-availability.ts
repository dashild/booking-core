import { Temporal } from "@js-temporal/polyfill";

import { prisma } from "../lib/prisma";
import { calculateAvailability, localTimeToInstant, type Slot, type WeeklyRange } from "./availability";

export interface PublicAvailabilityInput {
  date: string;
  serviceId: string;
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
    where: { id: input.serviceId, active: true },
    select: { id: true, durationMinutes: true, bufferMinutes: true },
  });
  if (!service) return [];

  const staff = await prisma.staff.findMany({
    where: {
      active: true,
      publiclyBookable: true,
      ...(input.staffId ? { id: input.staffId } : {}),
      services: { some: { id: service.id } },
    },
    select: { id: true },
  });
  if (staff.length === 0) return [];
  const staffIds = staff.map((member) => member.id);

  const nextDate = Temporal.PlainDate.from(input.date).add({ days: 1 }).toString();
  const dayStart = localTimeToInstant(input.date, 0, timezone);
  const dayEnd = localTimeToInstant(nextDate, 0, timezone);

  const businessHours = await prisma.businessHour.findMany();
  const staffHours = await prisma.staffHour.findMany({
    where: { staffId: { in: staffIds } },
    select: { staffId: true, dayOfWeek: true, opensMinute: true, closesMinute: true },
  });
  const bookings = await prisma.booking.findMany({
    where: {
      staffId: { in: staffIds },
      status: { not: "cancelled" },
      startsAt: { lt: dayEnd },
      occupiedUntil: { gt: dayStart },
    },
    select: { staffId: true, startsAt: true, occupiedUntil: true, status: true },
  });
  const absences = await prisma.staffAbsence.findMany({
    where: { staffId: { in: staffIds }, startsAt: { lt: dayEnd }, endsAt: { gt: dayStart } },
    select: { staffId: true, startsAt: true, endsAt: true },
  });
  const blocks = await prisma.manualBlock.findMany({
    where: {
      OR: [{ staffId: null }, { staffId: { in: staffIds } }],
      startsAt: { lt: dayEnd },
      endsAt: { gt: dayStart },
    },
    select: { staffId: true, startsAt: true, endsAt: true },
  });
  const closures = await prisma.businessClosure.findMany({
    where: { startsAt: { lt: dayEnd }, endsAt: { gt: dayStart } },
    select: { startsAt: true, endsAt: true },
  });

  const hoursByStaff = new Map<string, WeeklyRange[]>();
  for (const row of staffHours) {
    const list = hoursByStaff.get(row.staffId) ?? [];
    list.push({ dayOfWeek: row.dayOfWeek, opensMinute: row.opensMinute, closesMinute: row.closesMinute });
    hoursByStaff.set(row.staffId, list);
  }

  return calculateAvailability({
    date: input.date,
    service: {
      id: service.id,
      durationMinutes: service.durationMinutes,
      bufferMinutes: service.bufferMinutes,
    },
    staff: staff.map((member) => ({
      id: member.id,
      serviceIds: new Set([service.id]),
      weeklyHours: hoursByStaff.get(member.id),
    })),
    businessHours: businessHours.map((row) => ({
      dayOfWeek: row.dayOfWeek,
      opensMinute: row.opensMinute,
      closesMinute: row.closesMinute,
    })),
    settings: effective,
    now: input.now ?? new Date(),
    bookings: bookings.map((row) => ({
      staffId: row.staffId,
      startsAt: row.startsAt,
      endsAt: row.occupiedUntil,
      status: row.status,
    })),
    absences,
    blocks,
    closures,
  });
}
