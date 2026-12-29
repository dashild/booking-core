import type { Prisma, PrismaClient } from "@prisma/client";

import {
  calculateAvailability,
  serviceBuffers,
  type AvailabilitySettings,
  type Slot,
  type WeeklyRange,
} from "./availability";
import { dayBounds } from "./time";
import { resolveEffectiveService } from "./catalog";
import { resolveEffectiveForStaffIds } from "./effective-service";
import { fitsSharedCapacity } from "./capacity";
import { loadEffectiveScheduleWindows } from "./h3-schedules";
import { loadRequirementsForService } from "./resources";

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
 * Motor único de disponibilidad: carga horarios, ocupación del profesional
 * (StaffAllocation activas + BookingGap no liberados), holds activos no
 * vencidos, ausencias/bloqueos/cierres y resuelve los valores efectivos por
 * profesional (StaffService). El BookingEnvelope es envolvente de lectura y no
 * bloquea disponibilidad. Usado por la web pública, el panel y la
 * creación/reprogramación de reservas.
 */
export async function calculateAvailabilityForStaff(
  db: DbClient,
  input: {
    date: string;
    serviceId: string;
    variantId?: string | null;
    service: {
      durationMinutes: number;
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
    variantId: input.variantId ?? null,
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
  const gaps = await db.bookingGap.findMany({
    where: {
      releasedAt: null,
      staffId: { in: eligibleStaff },
      startsAt: { lt: bounds.end },
      endsAt: { gt: bounds.start },
      ...(input.excludeBookingId
        ? { bookingId: { not: input.excludeBookingId } }
        : {}),
    },
    select: {
      staffId: true,
      startsAt: true,
      endsAt: true,
    },
  });
  const closures = await db.businessClosure.findMany({
    where: { startsAt: { lt: bounds.end }, endsAt: { gt: bounds.start } },
    select: { startsAt: true, endsAt: true },
  });

  const businessSettings = await db.businessSettings.findUnique({
    where: { id: 1 },
    select: { marginOverflowPolicy: true },
  });
  const windowsByStaff = new Map<string, Array<{ start: Date; end: Date }>>();
  await Promise.all(
    eligibleStaff.map(async (staffId) => {
      const windows = await loadEffectiveScheduleWindows(db, {
        date: input.date,
        timezone,
        staffId,
      });
      windowsByStaff.set(staffId, windows);
    }),
  );
  const baseService = { id: input.serviceId, ...input.service };
  const baseBuffers = serviceBuffers(baseService);
  const slots = calculateAvailability({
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
        windowsForDay: windowsByStaff.get(staffId),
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
    settings: {
      ...input.settings,
      marginOverflowPolicy:
        businessSettings?.marginOverflowPolicy ??
        input.settings.marginOverflowPolicy ??
        "strict",
    },
    now: input.now,
    allocations: allocations.map((row) => ({
      staffId: row.staffId,
      startsAt: row.occupiedFrom,
      endsAt: row.occupiedUntil,
    })),
    gaps: gaps
      .filter((row) => row.staffId !== null)
      .map((row) => ({
        staffId: row.staffId as string,
        startsAt: row.startsAt,
        endsAt: row.endsAt,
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
  return filterSlotsByResourceAvailability(db, {
    slots,
    date: input.date,
    timezone,
    serviceId: input.serviceId,
    variantId: input.variantId ?? null,
    bounds,
  });
}

async function filterSlotsByResourceAvailability(
  db: DbClient,
  input: {
    slots: Slot[];
    date: string;
    timezone: string;
    serviceId: string;
    variantId?: string | null;
    bounds: { start: Date; end: Date };
  },
): Promise<Slot[]> {
  if (input.slots.length === 0) return input.slots;
  const requirements = await loadRequirementsForService(db, {
    serviceId: input.serviceId,
    variantId: input.variantId ?? null,
  });
  if (requirements.length === 0) return input.slots;
  const [resources, groupMembers] = await Promise.all([
    db.resource.findMany({
      where: { active: true, archivedAt: null },
    }),
    db.resourceGroupMember.findMany({
      where: { group: { active: true, archivedAt: null } },
      select: { groupId: true, resourceId: true },
    }),
  ]);
  const resourceById = new Map(resources.map((row) => [row.id, row]));
  const membersByGroup = new Map<string, string[]>();
  for (const member of groupMembers) {
    const list = membersByGroup.get(member.groupId) ?? [];
    list.push(member.resourceId);
    membersByGroup.set(member.groupId, list);
  }
  const candidateIds = new Set<string>();
  for (const requirement of requirements) {
    if (requirement.resourceId) candidateIds.add(requirement.resourceId);
    if (requirement.groupId) {
      for (const id of membersByGroup.get(requirement.groupId) ?? []) {
        candidateIds.add(id);
      }
    }
  }
  const ids = [...candidateIds];
  if (ids.length === 0) return [];
  const [resourceBlocks, exclusiveRows, sharedRows, windowsByResource] =
    await Promise.all([
      db.resourceBlock.findMany({
        where: {
          resourceId: { in: ids },
          startsAt: { lt: input.bounds.end },
          endsAt: { gt: input.bounds.start },
        },
        select: { resourceId: true, startsAt: true, endsAt: true },
      }),
      db.resourceExclusiveAllocation.findMany({
        where: {
          resourceId: { in: ids },
          releasedAt: null,
          occupiedFrom: { lt: input.bounds.end },
          occupiedUntil: { gt: input.bounds.start },
        },
        select: { resourceId: true, occupiedFrom: true, occupiedUntil: true },
      }),
      db.resourceSharedUsage.findMany({
        where: {
          resourceId: { in: ids },
          releasedAt: null,
          startsAt: { lt: input.bounds.end },
          endsAt: { gt: input.bounds.start },
        },
        select: { resourceId: true, startsAt: true, endsAt: true, quantity: true },
      }),
      Promise.all(
        ids.map(async (resourceId) => ({
          resourceId,
          windows: await loadEffectiveScheduleWindows(db, {
            date: input.date,
            timezone: input.timezone,
            resourceId,
          }),
        })),
      ),
    ]);
  const windowsMap = new Map(
    windowsByResource.map((entry) => [entry.resourceId, entry.windows]),
  );
  const overlaps = (
    start: Date,
    end: Date,
    otherStart: Date,
    otherEnd: Date,
  ) => otherStart < end && otherEnd > start;
  const canUse = (
    resourceId: string,
    from: Date,
    until: Date,
    quantity: number,
  ): boolean => {
    const resource = resourceById.get(resourceId);
    if (!resource) return false;
    const windows = windowsMap.get(resourceId) ?? [];
    const fitsWindow = windows.some(
      (window) =>
        window.start.getTime() <= from.getTime() &&
        window.end.getTime() >= until.getTime(),
    );
    if (!fitsWindow) return false;
    if (
      resourceBlocks.some(
        (block) =>
          block.resourceId === resourceId &&
          overlaps(from, until, block.startsAt, block.endsAt),
      )
    ) {
      return false;
    }
    const exclusiveBusy = exclusiveRows.some(
      (row) =>
        row.resourceId === resourceId &&
        overlaps(from, until, row.occupiedFrom, row.occupiedUntil),
    );
    if (exclusiveBusy) return false;
    const usages = sharedRows.filter(
      (row) =>
        row.resourceId === resourceId &&
        overlaps(from, until, row.startsAt, row.endsAt),
    );
    if (resource.kind === "exclusive") {
      if (quantity !== 1) return false;
      return usages.length === 0;
    }
    return fitsSharedCapacity({
      existing: usages.map((row) => ({
        start: row.startsAt,
        end: row.endsAt,
        quantity: row.quantity,
      })),
      candidate: { start: from, end: until, quantity },
      capacity: resource.capacity,
    });
  };
  return input.slots.filter((slot) => {
    const from = slot.occupiedFrom;
    const until = slot.allocationUntil;
    for (const requirement of requirements) {
      if (requirement.resourceId) {
        if (
          !canUse(
            requirement.resourceId,
            from,
            until,
            requirement.quantity,
          )
        ) {
          return false;
        }
        continue;
      }
      if (!requirement.groupId) return false;
      const candidates = membersByGroup.get(requirement.groupId) ?? [];
      let available = 0;
      for (const resourceId of candidates) {
        if (canUse(resourceId, from, until, 1)) available += 1;
        if (available >= requirement.quantity) break;
      }
      if (available < requirement.quantity) return false;
    }
    return true;
  });
}

/**
 * Disponibilidad para reservas resource-only (sin profesional): genera franjas
 * con el horario del negocio y las filtra por requisitos de recursos, horarios
 * propios, bloqueos/mantenimiento y capacidad shared.
 */
export async function calculateResourceOnlyAvailability(
  db: DbClient,
  input: {
    date: string;
    serviceId: string;
    variantId?: string | null;
    now?: Date;
  },
): Promise<Slot[]> {
  const now = input.now ?? new Date();
  const settings = await db.businessSettings.findUnique({
    where: { id: 1 },
    select: {
      timezone: true,
      slotMinutes: true,
      minLeadMinutes: true,
      maxLeadDays: true,
      gapMinutes: true,
      marginOverflowPolicy: true,
    },
  });
  const timezone = settings?.timezone ?? "Europe/Madrid";
  const service = await db.service.findUnique({
    where: { id: input.serviceId },
    select: {
      id: true,
      priceCents: true,
      durationMinutes: true,
      bufferBeforeMinutes: true,
      bufferAfterMinutes: true,
      bookableOnline: true,
      active: true,
      archivedAt: true,
    },
  });
  if (!service || !service.active || service.archivedAt || !service.bookableOnline) {
    return [];
  }
  const variant = input.variantId
    ? await db.serviceVariant.findFirst({
        where: {
          id: input.variantId,
          serviceId: service.id,
          active: true,
          archivedAt: null,
        },
        select: {
          id: true,
          active: true,
          archivedAt: true,
          priceCents: true,
          durationMinutes: true,
          bufferBeforeMinutes: true,
          bufferAfterMinutes: true,
        },
      })
    : null;
  if (input.variantId && !variant) return [];
  const effective = resolveEffectiveService({
    service: {
      priceCents: service.priceCents,
      durationMinutes: service.durationMinutes,
      bufferBeforeMinutes: service.bufferBeforeMinutes,
      bufferAfterMinutes: service.bufferAfterMinutes,
      bookableOnline: service.bookableOnline,
      active: service.active,
      archivedAt: service.archivedAt,
    },
    variant,
  });
  if (!effective.enabled || !effective.bookableOnline) return [];
  const requirements = await loadRequirementsForService(db, {
    serviceId: service.id,
    variantId: variant?.id ?? null,
  });
  if (requirements.length === 0) return [];
  const bounds = dayBounds(input.date, timezone);
  const [businessHours, closures, holds, blocks] = await Promise.all([
    db.businessHour.findMany(),
    db.businessClosure.findMany({
      where: { startsAt: { lt: bounds.end }, endsAt: { gt: bounds.start } },
      select: { startsAt: true, endsAt: true },
    }),
    db.hold.findMany({
      where: {
        status: "active",
        expiresAt: { gt: now },
        staffId: null,
        startsAt: { lt: bounds.end },
        endsAt: { gt: bounds.start },
      },
      select: { startsAt: true, endsAt: true },
    }),
    db.manualBlock.findMany({
      where: {
        staffId: null,
        startsAt: { lt: bounds.end },
        endsAt: { gt: bounds.start },
      },
      select: { startsAt: true, endsAt: true },
    }),
  ]);
  const availability = {
    timezone,
    slotMinutes: settings?.slotMinutes ?? 15,
    minLeadMinutes: settings?.minLeadMinutes ?? 60,
    maxLeadDays: settings?.maxLeadDays ?? 30,
    gapMinutes: settings?.gapMinutes ?? 0,
    marginOverflowPolicy: settings?.marginOverflowPolicy ?? "strict",
  };
  const serviceSnapshot = {
    id: service.id,
    durationMinutes: effective.durationMinutes,
    bufferBeforeMinutes: effective.bufferBeforeMinutes,
    bufferAfterMinutes: effective.bufferAfterMinutes,
  };
  const slots = calculateAvailability({
    date: input.date,
    service: serviceSnapshot,
    staff: [
      {
        id: "resource",
        serviceIds: new Set([service.id]),
        service: serviceSnapshot,
      },
    ],
    businessHours: businessHours.map((row) => ({
      dayOfWeek: row.dayOfWeek,
      opensMinute: row.opensMinute,
      closesMinute: row.closesMinute,
    })),
    settings: availability,
    now,
    holds: holds.map((row) => ({
      staffId: null,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
    })),
    absences: [],
    blocks: blocks.map((row) => ({
      staffId: null,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
    })),
    closures: closures.map((row) => ({
      startsAt: row.startsAt,
      endsAt: row.endsAt,
    })),
  });
  return filterSlotsByResourceAvailability(db, {
    slots,
    date: input.date,
    timezone,
    serviceId: service.id,
    variantId: variant?.id ?? null,
    bounds,
  });
}
