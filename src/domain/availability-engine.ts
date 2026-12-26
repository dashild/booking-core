import type { Prisma, PrismaClient } from "@prisma/client";

import {
  calculateAvailability,
  serviceBuffers,
  type AvailabilitySettings,
  type Slot,
  type WeeklyRange,
} from "./availability";
import { dayBounds } from "./time";
import { resolveEffectiveForStaffIds } from "./effective-service";

type DbClient = Prisma.TransactionClient | PrismaClient;

export async function loadStaffHours(
  db: DbClient,
  staffIds: readonly string[],
): Promise<Map<string, WeeklyRange[]>> {
  const rows = await db.staffHour.findMany({
    where: { staffId: { in: [...staffIds] } },
    select: { staffId: true, dayOfWeek: true, opensMinute: true, closesMinute: true },
  });
  const map = new Map<string, WeeklyRange[]>();
  for (const row of rows) {
    const list = map.get(row.staffId) ?? [];
    list.push({
      dayOfWeek: row.dayOfWeek,
      opensMinute: row.opensMinute,
      closesMinute: row.closesMinute,
    });
    map.set(row.staffId, list);
  }
  return map;
}

/**
 * Motor único de disponibilidad: carga horarios, ocupaciones (bookings legacy,
 * allocations, envelopes, holds activos no vencidos), ausencias/bloqueos/cierres
 * y resuelve los valores efectivos por profesional (StaffService). Usado por
 * la web pública, el panel y la creación/reprogramación de reservas.
 */
export async function calculateAvailabilityForStaff(
  db: DbClient,
  input: {
    date: string;
    serviceId: string;
    service: {
      durationMinutes: number;
      bufferMinutes?: number;
      bufferBeforeMinutes?: number;
      bufferAfterMinutes?: number;
    };
    staffIds: readonly string[];
    settings: AvailabilitySettings;
    now: Date;
    excludeBookingId?: string;
    onlyBookableOnline?: boolean;
  },
): Promise<Slot[]> {
  if (input.staffIds.length === 0) return [];
  const timezone = input.settings.timezone;
  const bounds = dayBounds(input.date, timezone);
  const effectiveByStaff = await resolveEffectiveForStaffIds(db, {
    staffIds: input.staffIds,
    serviceId: input.serviceId,
  });
  const eligibleStaff = input.staffIds.filter((staffId) => {
    const effective = effectiveByStaff.get(staffId);
    if (!effective || !effective.enabled) return false;
    if (input.onlyBookableOnline && !effective.bookableOnline) return false;
    return true;
  });
  if (eligibleStaff.length === 0) return [];

  const businessHours = await db.businessHour.findMany();
  const staffHoursMap = await loadStaffHours(db, eligibleStaff);
  const bookings = await db.booking.findMany({
    where: {
      staffId: { in: eligibleStaff },
      status: { notIn: ["cancelled", "expired"] },
      startsAt: { lt: bounds.end },
      occupiedUntil: { gt: bounds.start },
      ...(input.excludeBookingId ? { id: { not: input.excludeBookingId } } : {}),
    },
    select: { staffId: true, startsAt: true, occupiedUntil: true, status: true },
  });
  const allocations = await db.staffAllocation.findMany({
    where: {
      staffId: { in: eligibleStaff },
      releasedAt: null,
      occupiedFrom: { lt: bounds.end },
      occupiedUntil: { gt: bounds.start },
      ...(input.excludeBookingId ? { bookingId: { not: input.excludeBookingId } } : {}),
    },
    select: { staffId: true, occupiedFrom: true, occupiedUntil: true },
  });
  const envelopes = await db.bookingEnvelope.findMany({
    where: {
      booking: {
        staffId: { in: eligibleStaff },
        status: { notIn: ["cancelled", "expired"] },
      },
      envelopeFrom: { lt: bounds.end },
      envelopeUntil: { gt: bounds.start },
      ...(input.excludeBookingId
        ? { bookingId: { not: input.excludeBookingId } }
        : {}),
    },
    select: {
      envelopeFrom: true,
      envelopeUntil: true,
      booking: { select: { staffId: true } },
    },
  });
  const holds = await db.hold.findMany({
    where: {
      status: "active",
      expiresAt: { gt: input.now },
      OR: [{ staffId: { in: eligibleStaff } }, { staffId: null }],
      startsAt: { lt: bounds.end },
      endsAt: { gt: bounds.start },
    },
    select: { staffId: true, startsAt: true, endsAt: true },
  });
  const absences = await db.staffAbsence.findMany({
    where: {
      staffId: { in: eligibleStaff },
      startsAt: { lt: bounds.end },
      endsAt: { gt: bounds.start },
    },
    select: { staffId: true, startsAt: true, endsAt: true },
  });
  const blocks = await db.manualBlock.findMany({
    where: {
      OR: [{ staffId: null }, { staffId: { in: eligibleStaff } }],
      startsAt: { lt: bounds.end },
      endsAt: { gt: bounds.start },
    },
    select: { staffId: true, startsAt: true, endsAt: true },
  });
  const closures = await db.businessClosure.findMany({
    where: { startsAt: { lt: bounds.end }, endsAt: { gt: bounds.start } },
    select: { startsAt: true, endsAt: true },
  });

  const baseService = { id: input.serviceId, ...input.service };
  const baseBuffers = serviceBuffers(baseService);
  return calculateAvailability({
    date: input.date,
    service: {
      id: input.serviceId,
      durationMinutes: input.service.durationMinutes,
      ...baseBuffers,
    },
    staff: eligibleStaff.map((staffId) => {
      const effective = effectiveByStaff.get(staffId)!;
      return {
        id: staffId,
        serviceIds: new Set([input.serviceId]),
        weeklyHours: staffHoursMap.get(staffId),
        service: {
          durationMinutes: effective.durationMinutes,
          bufferBeforeMinutes: effective.bufferBeforeMinutes,
          bufferAfterMinutes: effective.bufferAfterMinutes,
        },
      };
    }),
    businessHours: businessHours.map((row) => ({
      dayOfWeek: row.dayOfWeek,
      opensMinute: row.opensMinute,
      closesMinute: row.closesMinute,
    })),
    settings: input.settings,
    now: input.now,
    bookings: bookings.map((row) => ({
      staffId: row.staffId,
      startsAt: row.startsAt,
      endsAt: row.occupiedUntil,
      status: row.status,
    })),
    allocations: allocations.map((row) => ({
      staffId: row.staffId,
      startsAt: row.occupiedFrom,
      endsAt: row.occupiedUntil,
    })),
    envelopes: envelopes.map((row) => ({
      staffId: row.booking.staffId,
      startsAt: row.envelopeFrom,
      endsAt: row.envelopeUntil,
    })),
    holds: holds.map((row) => ({
      staffId: row.staffId,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
    })),
    absences: absences.map((row) => ({
      staffId: row.staffId,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
    })),
    blocks: blocks.map((row) => ({
      staffId: row.staffId,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
    })),
    closures: closures.map((row) => ({
      startsAt: row.startsAt,
      endsAt: row.endsAt,
    })),
  });
}
