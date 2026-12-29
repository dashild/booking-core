import type { Prisma, PrismaClient } from "@prisma/client";
import { Temporal } from "@js-temporal/polyfill";

import { prisma } from "../lib/prisma";
import {
  AUDIT_EVENT_TYPES,
  resolveAuditActor,
  writeAuditEvent,
} from "./audit";
import { BookingError } from "./booking-error";
import { requireUserPermission } from "./rbac";
import { localTimeToInstant, nextLocalDate } from "./time";

type DbClient = Prisma.TransactionClient | PrismaClient;

export interface WeeklyRangeLike {
  dayOfWeek: number;
  opensMinute: number;
  closesMinute: number;
}

export interface ScheduleRuleLike {
  scopeType: "BUSINESS" | "STAFF" | "RESOURCE" | string;
  staffId?: string | null;
  resourceId?: string | null;
  dayOfWeek: number;
  opensMinute: number;
  closesMinute: number;
  active?: boolean;
}

export interface ScheduleSeasonLike {
  scopeType: string;
  staffId?: string | null;
  resourceId?: string | null;
  startsOn: Date | string;
  endsOn: Date | string;
  weekly: unknown;
  active?: boolean;
}

export interface ScheduleExceptionLike {
  scopeType: string;
  staffId?: string | null;
  resourceId?: string | null;
  date: Date | string;
  kind: string;
  opensMinute?: number | null;
  closesMinute?: number | null;
  active?: boolean;
}

export interface ClosureLike {
  startsAt: Date;
  endsAt: Date;
}

export interface MarginOverflowSettings {
  marginOverflowPolicy?: "strict" | "before" | "after" | "both" | null;
}

export function allowsMarginOverflow(
  policy: string | null | undefined,
  side: "before" | "after",
): boolean {
  if (policy === "both") return true;
  if (side === "before") return policy === "before";
  return policy === "after";
}

function dateKey(value: Date | string): string {
  return typeof value === "string" ? value.slice(0, 10) : value.toISOString().slice(0, 10);
}

function weeklyFromSeason(value: unknown): WeeklyRangeLike[] {
  if (!Array.isArray(value)) return [];
  const result: WeeklyRangeLike[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Record<string, unknown>;
    const dayOfWeek = Number(row.dayOfWeek);
    const opensMinute = Number(row.opensMinute);
    const closesMinute = Number(row.closesMinute);
    if (
      Number.isInteger(dayOfWeek) &&
      dayOfWeek >= 0 &&
      dayOfWeek <= 6 &&
      Number.isInteger(opensMinute) &&
      Number.isInteger(closesMinute) &&
      opensMinute >= 0 &&
      closesMinute <= 1440 &&
      opensMinute < closesMinute
    ) {
      result.push({ dayOfWeek, opensMinute, closesMinute });
    }
  }
  return result;
}

function toInstantWindows(
  date: string,
  timezone: string,
  ranges: readonly WeeklyRangeLike[],
): { start: Date; end: Date }[] {
  return ranges.map((range) => ({
    start: localTimeToInstant(date, range.opensMinute, timezone),
    end: localTimeToInstant(date, range.closesMinute, timezone),
  }));
}

function subtractInterval(
  windows: { start: Date; end: Date }[],
  cut: { start: Date; end: Date },
): { start: Date; end: Date }[] {
  const result: { start: Date; end: Date }[] = [];
  for (const window of windows) {
    if (cut.end <= window.start || cut.start >= window.end) {
      result.push(window);
      continue;
    }
    if (cut.start > window.start) {
      result.push({ start: window.start, end: new Date(Math.min(cut.start.getTime(), window.end.getTime())) });
    }
    if (cut.end < window.end) {
      result.push({ start: new Date(Math.max(cut.end.getTime(), window.start.getTime())), end: window.end });
    }
  }
  return result
    .filter((window) => window.start.getTime() < window.end.getTime())
    .sort((left, right) => left.start.getTime() - right.start.getTime());
}

function intersectWindows(
  ...sets: { start: Date; end: Date }[][]
): { start: Date; end: Date }[] {
  if (sets.length === 0) return [];
  let current = sets[0];
  for (const next of sets.slice(1)) {
    const merged: { start: Date; end: Date }[] = [];
    for (const left of current) {
      for (const right of next) {
        const start = new Date(Math.max(left.start.getTime(), right.start.getTime()));
        const end = new Date(Math.min(left.end.getTime(), right.end.getTime()));
        if (start.getTime() < end.getTime()) merged.push({ start, end });
      }
    }
    const unique = new Map<string, { start: Date; end: Date }>();
    for (const window of merged) {
      unique.set(`${window.start.getTime()}-${window.end.getTime()}`, window);
    }
    current = [...unique.values()];
  }
  return current.sort((left, right) => left.start.getTime() - right.start.getTime());
}

function scopeMatches(
  entry: { scopeType: string; staffId?: string | null; resourceId?: string | null },
  scopeType: string,
  staffId?: string | null,
  resourceId?: string | null,
): boolean {
  if (entry.scopeType !== scopeType) return false;
  if (scopeType === "STAFF") return Boolean(staffId) && entry.staffId === staffId && !entry.resourceId;
  if (scopeType === "RESOURCE") return Boolean(resourceId) && entry.resourceId === resourceId && !entry.staffId;
  return !entry.staffId && !entry.resourceId;
}

export interface EffectiveScheduleInput {
  date: string;
  timezone: string;
  businessHours: readonly WeeklyRangeLike[];
  staffHoursByStaff?: ReadonlyMap<string, readonly WeeklyRangeLike[]>;
  resourceHoursByResource?: ReadonlyMap<string, readonly WeeklyRangeLike[]>;
  rules?: readonly ScheduleRuleLike[];
  seasons?: readonly ScheduleSeasonLike[];
  exceptions?: readonly ScheduleExceptionLike[];
  closures?: readonly ClosureLike[];
  staffId?: string | null;
  resourceId?: string | null;
}

/**
 * Resolver determinista de ventanas efectivas: excepción de fecha > temporada
 * activa > regla semanal del ámbito > horario base heredado. Cierres/festivos
 * restan del negocio salvo excepción positiva expresa; ausencias/bloqueos se
 * restan en el motor de disponibilidad. Todos los ámbitos se intersectan.
 */
export function resolveEffectiveScheduleWindows(
  input: EffectiveScheduleInput,
): { start: Date; end: Date }[] {
  const rules = input.rules ?? [];
  const seasons = input.seasons ?? [];
  const exceptions = input.exceptions ?? [];
  const closures = input.closures ?? [];
  const weekday = Temporal.PlainDate.from(input.date).dayOfWeek % 7;

  const windowsForScope = (
    scopeType: "BUSINESS" | "STAFF" | "RESOURCE",
    staffId?: string | null,
    resourceId?: string | null,
    fallback: readonly WeeklyRangeLike[] = [],
  ): { windows: { start: Date; end: Date }[]; hadOpenException: boolean } => {
    const dateExceptions = exceptions.filter(
      (entry) =>
        entry.active !== false &&
        dateKey(entry.date) === input.date &&
        scopeMatches(entry, scopeType, staffId, resourceId),
    );
    if (dateExceptions.length > 0) {
      // Un cierre explícito de fecha tiene prioridad determinista sobre
      // aperturas puntuales coexistentes para el mismo ámbito y día.
      if (dateExceptions.some((entry) => entry.kind === "closed")) {
        return { windows: [], hadOpenException: false };
      }
      const open = dateExceptions.filter(
        (entry) =>
          entry.kind === "open" &&
          typeof entry.opensMinute === "number" &&
          typeof entry.closesMinute === "number" &&
          entry.opensMinute < entry.closesMinute,
      );
      if (open.length > 0) {
        return {
          windows: toInstantWindows(
            input.date,
            input.timezone,
            open.map((entry) => ({
              dayOfWeek: weekday,
              opensMinute: entry.opensMinute as number,
              closesMinute: entry.closesMinute as number,
            })),
          ),
          hadOpenException: true,
        };
      }
      return { windows: [], hadOpenException: false };
    }
    const activeSeason = seasons.find(
      (entry) =>
        entry.active !== false &&
        scopeMatches(entry, scopeType, staffId, resourceId) &&
        dateKey(entry.startsOn) <= input.date &&
        dateKey(entry.endsOn) >= input.date,
    );
    if (activeSeason) {
      const ranges = weeklyFromSeason(activeSeason.weekly).filter(
        (range) => range.dayOfWeek === weekday,
      );
      return {
        windows: toInstantWindows(input.date, input.timezone, ranges),
        hadOpenException: false,
      };
    }
    const scopeRules = rules.filter(
      (entry) =>
        entry.active !== false &&
        entry.dayOfWeek === weekday &&
        scopeMatches(entry, scopeType, staffId, resourceId),
    );
    if (scopeRules.length > 0) {
      return {
        windows: toInstantWindows(input.date, input.timezone, scopeRules),
        hadOpenException: false,
      };
    }
    const fallbackDay = fallback.filter((range) => range.dayOfWeek === weekday);
    return {
      windows: toInstantWindows(input.date, input.timezone, fallbackDay),
      hadOpenException: false,
    };
  };

  const business = windowsForScope("BUSINESS", null, null, input.businessHours);
  let businessWindows = business.windows;
  if (businessWindows.length > 0 && !business.hadOpenException) {
    const dayStart = localTimeToInstant(input.date, 0, input.timezone);
    const dayEnd = localTimeToInstant(nextLocalDate(input.date), 0, input.timezone);
    for (const closure of closures) {
      if (closure.endsAt <= dayStart || closure.startsAt >= dayEnd) continue;
      businessWindows = subtractInterval(businessWindows, {
        start: closure.startsAt,
        end: closure.endsAt,
      });
    }
  }
  if (businessWindows.length === 0) return [];

  const rawStaffFallback =
    input.staffId && input.staffHoursByStaff?.has(input.staffId)
      ? input.staffHoursByStaff.get(input.staffId) ?? []
      : [];
  const staffFallback =
    rawStaffFallback.length > 0 ? rawStaffFallback : input.businessHours;
  const staff = input.staffId
    ? windowsForScope("STAFF", input.staffId, null, staffFallback)
    : { windows: businessWindows, hadOpenException: false };
  const staffWindows = staff.windows.length > 0 ? staff.windows : [];

  const rawResourceFallback =
    input.resourceId && input.resourceHoursByResource?.has(input.resourceId)
      ? input.resourceHoursByResource.get(input.resourceId) ?? []
      : [];
  const resourceFallback =
    rawResourceFallback.length > 0
      ? rawResourceFallback
      : input.businessHours;
  const resource = input.resourceId
    ? windowsForScope("RESOURCE", null, input.resourceId, resourceFallback)
    : { windows: businessWindows, hadOpenException: false };

  const sets = [businessWindows];
  if (input.staffId) sets.push(staffWindows);
  if (input.resourceId) sets.push(resource.windows);
  return intersectWindows(...sets);
}

export async function loadEffectiveScheduleWindows(
  db: DbClient,
  input: {
    date: string;
    timezone: string;
    staffId?: string | null;
    resourceId?: string | null;
  },
): Promise<{ start: Date; end: Date }[]> {
  const dateValue = new Date(`${input.date}T00:00:00.000Z`);
  const nextDateValue = new Date(`${nextLocalDate(input.date)}T00:00:00.000Z`);
  const dayStart = localTimeToInstant(input.date, 0, input.timezone);
  const dayEnd = localTimeToInstant(nextLocalDate(input.date), 0, input.timezone);
  const [businessRows, staffRows, ruleRows, seasonRows, exceptionRows, closureRows] =
    await Promise.all([
      db.businessHour.findMany({
        orderBy: [{ dayOfWeek: "asc" }, { opensMinute: "asc" }],
      }),
      input.staffId
        ? db.staffHour.findMany({
            where: { staffId: input.staffId },
            orderBy: [{ dayOfWeek: "asc" }, { opensMinute: "asc" }],
          })
        : Promise.resolve([]),
      db.scheduleRule.findMany({
        where: {
          active: true,
          OR: [
            { scopeType: "BUSINESS" },
            ...(input.staffId
              ? [{ scopeType: "STAFF" as const, staffId: input.staffId }]
              : []),
            ...(input.resourceId
              ? [{ scopeType: "RESOURCE" as const, resourceId: input.resourceId }]
              : []),
          ],
        },
      }),
      db.scheduleSeason.findMany({
        where: {
          active: true,
          startsOn: { lte: dateValue },
          endsOn: { gte: dateValue },
          OR: [
            { scopeType: "BUSINESS" },
            ...(input.staffId
              ? [{ scopeType: "STAFF" as const, staffId: input.staffId }]
              : []),
            ...(input.resourceId
              ? [{ scopeType: "RESOURCE" as const, resourceId: input.resourceId }]
              : []),
          ],
        },
      }),
      db.scheduleException.findMany({
        where: {
          active: true,
          date: { gte: dateValue, lt: nextDateValue },
          OR: [
            { scopeType: "BUSINESS" },
            ...(input.staffId
              ? [{ scopeType: "STAFF" as const, staffId: input.staffId }]
              : []),
            ...(input.resourceId
              ? [{ scopeType: "RESOURCE" as const, resourceId: input.resourceId }]
              : []),
          ],
        },
      }),
      db.businessClosure.findMany({
        where: { startsAt: { lt: dayEnd }, endsAt: { gt: dayStart } },
      }),
    ]);
  const staffHoursByStaff = new Map<string, WeeklyRangeLike[]>();
  if (input.staffId) {
    staffHoursByStaff.set(
      input.staffId,
      staffRows.map((row) => ({
        dayOfWeek: row.dayOfWeek,
        opensMinute: row.opensMinute,
        closesMinute: row.closesMinute,
      })),
    );
  }
  return resolveEffectiveScheduleWindows({
    date: input.date,
    timezone: input.timezone,
    businessHours: businessRows,
    staffHoursByStaff,
    rules: ruleRows,
    seasons: seasonRows,
    exceptions: exceptionRows,
    closures: closureRows,
    staffId: input.staffId ?? null,
    resourceId: input.resourceId ?? null,
  });
}

export async function createScheduleRule(
  input: {
    scopeType: "BUSINESS" | "STAFF" | "RESOURCE";
    staffId?: string | null;
    resourceId?: string | null;
    dayOfWeek: number;
    opensMinute: number;
    closesMinute: number;
    actorUserId: string;
  },
) {
  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "availability.manage");
    const row = await tx.scheduleRule.create({
      data: {
        scopeType: input.scopeType,
        staffId: input.scopeType === "STAFF" ? input.staffId ?? null : null,
        resourceId: input.scopeType === "RESOURCE" ? input.resourceId ?? null : null,
        dayOfWeek: input.dayOfWeek,
        opensMinute: input.opensMinute,
        closesMinute: input.closesMinute,
        active: true,
      },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.scheduleUpdated,
      entityType: "ScheduleRule",
      entityId: row.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        channel: "panel",
      }),
      reason: "Regla semanal de horario creada",
      newValues: {
        scopeType: row.scopeType,
        dayOfWeek: row.dayOfWeek,
        opensMinute: row.opensMinute,
        closesMinute: row.closesMinute,
      },
    });
    return row;
  });
}

export async function createScheduleException(
  input: {
    scopeType: "BUSINESS" | "STAFF" | "RESOURCE";
    staffId?: string | null;
    resourceId?: string | null;
    date: string;
    kind: "closed" | "open";
    opensMinute?: number | null;
    closesMinute?: number | null;
    reason: string;
    actorUserId: string;
  },
) {
  const reason = input.reason.trim();
  if (!reason) throw new BookingError("El motivo de la excepción es obligatorio.", "invalid");
  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "availability.manage");
    const row = await tx.scheduleException.create({
      data: {
        scopeType: input.scopeType,
        staffId: input.scopeType === "STAFF" ? input.staffId ?? null : null,
        resourceId: input.scopeType === "RESOURCE" ? input.resourceId ?? null : null,
        date: new Date(`${input.date}T00:00:00.000Z`),
        kind: input.kind,
        opensMinute: input.kind === "open" ? input.opensMinute ?? null : null,
        closesMinute: input.kind === "open" ? input.closesMinute ?? null : null,
        reason: reason.slice(0, 500),
        authorizedByUserId: input.actorUserId,
      },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.scheduleUpdated,
      entityType: "ScheduleException",
      entityId: row.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        channel: "panel",
      }),
      reason,
      newValues: {
        scopeType: row.scopeType,
        kind: row.kind,
        opensMinute: row.opensMinute,
        closesMinute: row.closesMinute,
      },
    });
    return row;
  });
}

export async function createScheduleSeason(input: {
  name: string;
  scopeType: "BUSINESS" | "STAFF" | "RESOURCE";
  staffId?: string | null;
  resourceId?: string | null;
  startsOn: string;
  endsOn: string;
  weekly: readonly WeeklyRangeLike[];
  actorUserId: string;
}) {
  const name = input.name.trim().slice(0, 160);
  if (!name) throw new BookingError("El nombre de la temporada es obligatorio.", "invalid");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.startsOn) || !/^\d{4}-\d{2}-\d{2}$/.test(input.endsOn)) {
    throw new BookingError("El rango de fechas de la temporada no es válido.", "invalid");
  }
  if (input.startsOn > input.endsOn) {
    throw new BookingError("La temporada no puede terminar antes de empezar.", "invalid");
  }
  const weekly = weeklyFromSeason(input.weekly);
  if (weekly.length !== input.weekly.length || weekly.length === 0) {
    throw new BookingError("Las franjas semanales de la temporada no son válidas.", "invalid");
  }
  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "availability.manage");
    const row = await tx.scheduleSeason.create({
      data: {
        name,
        scopeType: input.scopeType,
        staffId: input.scopeType === "STAFF" ? input.staffId ?? null : null,
        resourceId:
          input.scopeType === "RESOURCE" ? input.resourceId ?? null : null,
        startsOn: new Date(`${input.startsOn}T00:00:00.000Z`),
        endsOn: new Date(`${input.endsOn}T00:00:00.000Z`),
        weekly: weekly as unknown as Prisma.InputJsonValue,
        active: true,
      },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.scheduleUpdated,
      entityType: "ScheduleSeason",
      entityId: row.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        channel: "panel",
      }),
      reason: "Temporada de horario creada",
      newValues: {
        name: row.name,
        scopeType: row.scopeType,
        startsOn: input.startsOn,
        endsOn: input.endsOn,
        weekly,
      },
    });
    return row;
  });
}

export async function analyzeScheduleImpact(input: {
  staffId?: string | null;
  date: string;
  timezone: string;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  const dayStart = localTimeToInstant(input.date, 0, input.timezone);
  const dayEnd = localTimeToInstant(nextLocalDate(input.date), 0, input.timezone);
  // Ocupación real por items activos (no hay columnas legacy en Booking).
  const bookings = await prisma.booking.findMany({
    where: {
      items: {
        some: {
          fulfillment: { not: "cancelled" },
          startsAt: { lt: dayEnd },
          endsAt: { gt: dayStart },
          ...(input.staffId ? { staffId: input.staffId } : {}),
        },
      },
    },
    select: {
      id: true,
      reference: true,
      items: {
        where: {
          fulfillment: { not: "cancelled" },
          startsAt: { lt: dayEnd },
          endsAt: { gt: dayStart },
          ...(input.staffId ? { staffId: input.staffId } : {}),
        },
        select: {
          staffId: true,
          startsAt: true,
          endsAt: true,
          bufferBeforeMinutes: true,
          bufferAfterMinutes: true,
          gapMinutes: true,
        },
      },
    },
  });
  const impact: Array<{
    bookingId: string;
    reference: string;
    reason: string;
  }> = [];
  const windowsByStaff = new Map<string, Array<{ start: Date; end: Date }>>();
  for (const booking of bookings) {
    let affected = false;
    for (const item of booking.items) {
      const occupiedFrom = new Date(
        item.startsAt.getTime() - item.bufferBeforeMinutes * 60_000,
      );
      const occupiedUntil = new Date(
        item.endsAt.getTime() +
          (item.bufferAfterMinutes + item.gapMinutes) * 60_000,
      );
      const staffKey = item.staffId ?? "__business__";
      let windows = windowsByStaff.get(staffKey);
      if (!windows) {
        windows = await loadEffectiveScheduleWindows(prisma, {
          date: input.date,
          timezone: input.timezone,
          staffId: item.staffId,
        });
        windowsByStaff.set(staffKey, windows);
      }
      const fits = windows.some(
        (window) =>
          window.start.getTime() <= occupiedFrom.getTime() &&
          window.end.getTime() >= occupiedUntil.getTime(),
      );
      if (!fits) {
        affected = true;
        break;
      }
    }
    if (affected) {
      impact.push({
        bookingId: booking.id,
        reference: booking.reference,
        reason: "La reserva queda fuera del horario efectivo tras el cambio.",
      });
    }
  }
  return { checkedAt: now, date: input.date, impacted: impact };
}

function normalizedScope(input: {
  scopeType: "BUSINESS" | "STAFF" | "RESOURCE";
  staffId?: string | null;
  resourceId?: string | null;
}): { scopeType: "BUSINESS" | "STAFF" | "RESOURCE"; staffId: string | null; resourceId: string | null } {
  if (input.scopeType === "STAFF") {
    const staffId = input.staffId?.trim();
    if (!staffId) {
      throw new BookingError("Selecciona un profesional para el ámbito indicado.", "invalid");
    }
    return { scopeType: "STAFF", staffId, resourceId: null };
  }
  if (input.scopeType === "RESOURCE") {
    const resourceId = input.resourceId?.trim();
    if (!resourceId) {
      throw new BookingError("Selecciona un recurso para el ámbito indicado.", "invalid");
    }
    return { scopeType: "RESOURCE", staffId: null, resourceId };
  }
  return { scopeType: "BUSINESS", staffId: null, resourceId: null };
}

async function assertScopeReferences(
  tx: Prisma.TransactionClient,
  scope: { scopeType: string; staffId: string | null; resourceId: string | null },
): Promise<void> {
  if (scope.staffId) {
    const staff = await tx.staff.findUnique({ where: { id: scope.staffId }, select: { id: true } });
    if (!staff) throw new BookingError("El profesional indicado no existe.", "invalid");
  }
  if (scope.resourceId) {
    const resource = await tx.resource.findUnique({ where: { id: scope.resourceId }, select: { id: true } });
    if (!resource) throw new BookingError("El recurso indicado no existe.", "invalid");
  }
}

function assertTimeRange(opensMinute: number, closesMinute: number, label: string): void {
  if (
    !Number.isInteger(opensMinute) ||
    !Number.isInteger(closesMinute) ||
    opensMinute < 0 ||
    closesMinute > 1440 ||
    opensMinute >= closesMinute
  ) {
    throw new BookingError(`La franja de ${label} no es válida.`, "invalid");
  }
}

export async function updateScheduleRule(input: {
  id: string;
  scopeType: "BUSINESS" | "STAFF" | "RESOURCE";
  staffId?: string | null;
  resourceId?: string | null;
  dayOfWeek: number;
  opensMinute: number;
  closesMinute: number;
  active?: boolean;
  actorUserId: string;
}) {
  if (!Number.isInteger(input.dayOfWeek) || input.dayOfWeek < 0 || input.dayOfWeek > 6) {
    throw new BookingError("El día de la regla no es válido.", "invalid");
  }
  assertTimeRange(input.opensMinute, input.closesMinute, "la regla semanal");
  const scope = normalizedScope(input);
  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "availability.manage");
    const existing = await tx.scheduleRule.findUnique({ where: { id: input.id } });
    if (!existing) throw new BookingError("Regla semanal no encontrada.", "invalid");
    await assertScopeReferences(tx, scope);
    const row = await tx.scheduleRule.update({
      where: { id: existing.id },
      data: {
        scopeType: scope.scopeType,
        staffId: scope.staffId,
        resourceId: scope.resourceId,
        dayOfWeek: input.dayOfWeek,
        opensMinute: input.opensMinute,
        closesMinute: input.closesMinute,
        ...(input.active !== undefined ? { active: input.active } : {}),
      },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.scheduleUpdated,
      entityType: "ScheduleRule",
      entityId: row.id,
      actor: await resolveAuditActor(tx, { actorUserId: input.actorUserId, channel: "panel" }),
      reason: "Regla semanal de horario editada",
      oldValues: {
        scopeType: existing.scopeType,
        staffId: existing.staffId,
        resourceId: existing.resourceId,
        dayOfWeek: existing.dayOfWeek,
        opensMinute: existing.opensMinute,
        closesMinute: existing.closesMinute,
        active: existing.active,
      },
      newValues: {
        scopeType: row.scopeType,
        staffId: row.staffId,
        resourceId: row.resourceId,
        dayOfWeek: row.dayOfWeek,
        opensMinute: row.opensMinute,
        closesMinute: row.closesMinute,
        active: row.active,
      },
    });
    return row;
  });
}

export async function deleteScheduleRule(input: { id: string; actorUserId: string }) {
  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "availability.manage");
    const existing = await tx.scheduleRule.findUnique({ where: { id: input.id } });
    if (!existing) throw new BookingError("Regla semanal no encontrada.", "invalid");
    await tx.scheduleRule.delete({ where: { id: existing.id } });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.scheduleUpdated,
      entityType: "ScheduleRule",
      entityId: existing.id,
      actor: await resolveAuditActor(tx, { actorUserId: input.actorUserId, channel: "panel" }),
      reason: "Regla semanal de horario eliminada",
      oldValues: {
        scopeType: existing.scopeType,
        staffId: existing.staffId,
        resourceId: existing.resourceId,
        dayOfWeek: existing.dayOfWeek,
        opensMinute: existing.opensMinute,
        closesMinute: existing.closesMinute,
        active: existing.active,
      },
    });
    return existing;
  });
}

export async function updateScheduleException(input: {
  id: string;
  scopeType: "BUSINESS" | "STAFF" | "RESOURCE";
  staffId?: string | null;
  resourceId?: string | null;
  date: string;
  kind: "closed" | "open";
  opensMinute?: number | null;
  closesMinute?: number | null;
  reason: string;
  active?: boolean;
  actorUserId: string;
}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) {
    throw new BookingError("La fecha de la excepción no es válida.", "invalid");
  }
  const reason = input.reason.trim().slice(0, 500);
  if (!reason) throw new BookingError("El motivo de la excepción es obligatorio.", "invalid");
  if (input.kind === "open") {
    if (typeof input.opensMinute !== "number" || typeof input.closesMinute !== "number") {
      throw new BookingError("La apertura excepcional necesita apertura y cierre.", "invalid");
    }
    assertTimeRange(input.opensMinute, input.closesMinute, "la excepción");
  }
  const scope = normalizedScope(input);
  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "availability.manage");
    const existing = await tx.scheduleException.findUnique({ where: { id: input.id } });
    if (!existing) throw new BookingError("Excepción de fecha no encontrada.", "invalid");
    await assertScopeReferences(tx, scope);
    const row = await tx.scheduleException.update({
      where: { id: existing.id },
      data: {
        scopeType: scope.scopeType,
        staffId: scope.staffId,
        resourceId: scope.resourceId,
        date: new Date(`${input.date}T00:00:00.000Z`),
        kind: input.kind,
        opensMinute: input.kind === "open" ? input.opensMinute ?? null : null,
        closesMinute: input.kind === "open" ? input.closesMinute ?? null : null,
        reason,
        authorizedByUserId: input.actorUserId,
        ...(input.active !== undefined ? { active: input.active } : {}),
      },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.scheduleUpdated,
      entityType: "ScheduleException",
      entityId: row.id,
      actor: await resolveAuditActor(tx, { actorUserId: input.actorUserId, channel: "panel" }),
      reason,
      oldValues: {
        scopeType: existing.scopeType,
        staffId: existing.staffId,
        resourceId: existing.resourceId,
        date: dateKey(existing.date),
        kind: existing.kind,
        opensMinute: existing.opensMinute,
        closesMinute: existing.closesMinute,
        active: existing.active,
      },
      newValues: {
        scopeType: row.scopeType,
        staffId: row.staffId,
        resourceId: row.resourceId,
        date: input.date,
        kind: row.kind,
        opensMinute: row.opensMinute,
        closesMinute: row.closesMinute,
        active: row.active,
      },
    });
    return row;
  });
}

export async function deleteScheduleException(input: { id: string; actorUserId: string }) {
  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "availability.manage");
    const existing = await tx.scheduleException.findUnique({ where: { id: input.id } });
    if (!existing) throw new BookingError("Excepción de fecha no encontrada.", "invalid");
    await tx.scheduleException.delete({ where: { id: existing.id } });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.scheduleUpdated,
      entityType: "ScheduleException",
      entityId: existing.id,
      actor: await resolveAuditActor(tx, { actorUserId: input.actorUserId, channel: "panel" }),
      reason: "Excepción de fecha eliminada",
      oldValues: {
        scopeType: existing.scopeType,
        staffId: existing.staffId,
        resourceId: existing.resourceId,
        date: dateKey(existing.date),
        kind: existing.kind,
        opensMinute: existing.opensMinute,
        closesMinute: existing.closesMinute,
        active: existing.active,
      },
    });
    return existing;
  });
}

export async function updateScheduleSeason(input: {
  id: string;
  name: string;
  scopeType: "BUSINESS" | "STAFF" | "RESOURCE";
  staffId?: string | null;
  resourceId?: string | null;
  startsOn: string;
  endsOn: string;
  weekly: readonly WeeklyRangeLike[];
  active?: boolean;
  actorUserId: string;
}) {
  const name = input.name.trim().slice(0, 160);
  if (!name) throw new BookingError("El nombre de la temporada es obligatorio.", "invalid");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.startsOn) || !/^\d{4}-\d{2}-\d{2}$/.test(input.endsOn)) {
    throw new BookingError("El rango de fechas de la temporada no es válido.", "invalid");
  }
  if (input.startsOn > input.endsOn) {
    throw new BookingError("La temporada no puede terminar antes de empezar.", "invalid");
  }
  const weekly = weeklyFromSeason(input.weekly);
  if (weekly.length !== input.weekly.length || weekly.length === 0) {
    throw new BookingError("Las franjas semanales de la temporada no son válidas.", "invalid");
  }
  const scope = normalizedScope(input);
  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "availability.manage");
    const existing = await tx.scheduleSeason.findUnique({ where: { id: input.id } });
    if (!existing) throw new BookingError("Temporada no encontrada.", "invalid");
    await assertScopeReferences(tx, scope);
    const row = await tx.scheduleSeason.update({
      where: { id: existing.id },
      data: {
        name,
        scopeType: scope.scopeType,
        staffId: scope.staffId,
        resourceId: scope.resourceId,
        startsOn: new Date(`${input.startsOn}T00:00:00.000Z`),
        endsOn: new Date(`${input.endsOn}T00:00:00.000Z`),
        weekly: weekly as unknown as Prisma.InputJsonValue,
        ...(input.active !== undefined ? { active: input.active } : {}),
      },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.scheduleUpdated,
      entityType: "ScheduleSeason",
      entityId: row.id,
      actor: await resolveAuditActor(tx, { actorUserId: input.actorUserId, channel: "panel" }),
      reason: "Temporada de horario editada",
      oldValues: {
        name: existing.name,
        scopeType: existing.scopeType,
        staffId: existing.staffId,
        resourceId: existing.resourceId,
        startsOn: dateKey(existing.startsOn),
        endsOn: dateKey(existing.endsOn),
        weekly: weeklyFromSeason(existing.weekly),
        active: existing.active,
      },
      newValues: {
        name: row.name,
        scopeType: row.scopeType,
        staffId: row.staffId,
        resourceId: row.resourceId,
        startsOn: input.startsOn,
        endsOn: input.endsOn,
        weekly,
        active: row.active,
      },
    });
    return row;
  });
}

export async function deleteScheduleSeason(input: { id: string; actorUserId: string }) {
  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "availability.manage");
    const existing = await tx.scheduleSeason.findUnique({ where: { id: input.id } });
    if (!existing) throw new BookingError("Temporada no encontrada.", "invalid");
    await tx.scheduleSeason.delete({ where: { id: existing.id } });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.scheduleUpdated,
      entityType: "ScheduleSeason",
      entityId: existing.id,
      actor: await resolveAuditActor(tx, { actorUserId: input.actorUserId, channel: "panel" }),
      reason: "Temporada de horario eliminada",
      oldValues: {
        name: existing.name,
        scopeType: existing.scopeType,
        staffId: existing.staffId,
        resourceId: existing.resourceId,
        startsOn: dateKey(existing.startsOn),
        endsOn: dateKey(existing.endsOn),
        weekly: weeklyFromSeason(existing.weekly),
        active: existing.active,
      },
    });
    return existing;
  });
}
