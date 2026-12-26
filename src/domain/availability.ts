import { resolveScheduleWindows, type WeeklyRange } from "./schedule";
import { dateInTimeZone, localTimeToInstant } from "./time";

export { dateInTimeZone, localTimeToInstant };
export type { WeeklyRange };

export interface ServiceSnapshot {
  id: string;
  durationMinutes: number;
  bufferMinutes?: number;
  bufferBeforeMinutes?: number;
  bufferAfterMinutes?: number;
}

export interface StaffSchedule {
  id: string;
  active?: boolean;
  publiclyBookable?: boolean;
  serviceIds: ReadonlySet<string>;
  /** When present and non-empty, replaces the business weekly template. */
  weeklyHours?: WeeklyRange[];
  /** Effective windows resolved by the advanced schedule engine for one day. */
  windowsForDay?: Array<{ start: Date; end: Date }>;
  /** Effective service values for this staff member (catalog overrides). */
  service?: {
    durationMinutes: number;
    bufferMinutes?: number;
    bufferBeforeMinutes?: number;
    bufferAfterMinutes?: number;
  };
}

export interface AvailabilitySettings {
  timezone: string;
  slotMinutes: number;
  minLeadMinutes: number;
  maxLeadDays: number;
  gapMinutes: number;
  marginOverflowPolicy?: "strict" | "before" | "after" | "both" | null;
}

export interface OccupiedInterval {
  startsAt: Date;
  endsAt: Date;
}

export interface AvailabilityInput {
  date: string;
  service: ServiceSnapshot;
  staff: StaffSchedule[];
  businessHours: WeeklyRange[];
  settings: AvailabilitySettings;
  now: Date;
  bookings: Array<OccupiedInterval & { staffId: string | null; status: string }>;
  allocations?: Array<OccupiedInterval & { staffId: string }>;
  envelopes?: Array<OccupiedInterval & { staffId: string }>;
  holds?: Array<OccupiedInterval & { staffId: string | null }>;
  absences: Array<OccupiedInterval & { staffId: string }>;
  blocks: Array<OccupiedInterval & { staffId: string | null }>;
  closures: OccupiedInterval[];
}

export interface Slot {
  staffId: string;
  startsAt: Date;
  endsAt: Date;
  /** Inicio de la ocupación incluyendo el margen previo (`Bpre`). */
  occupiedFrom: Date;
  /** Fin de la ocupación del recurso/staff sin el gap global (`G`). */
  allocationUntil: Date;
  /** Fin de la ocupación/envelope incluyendo el gap global (`G`). */
  occupiedUntil: Date;
}

export function serviceBuffers(service: {
  bufferMinutes?: number | null;
  bufferBeforeMinutes?: number | null;
  bufferAfterMinutes?: number | null;
}): {
  bufferBeforeMinutes: number;
  bufferAfterMinutes: number;
} {
  return {
    bufferBeforeMinutes: service.bufferBeforeMinutes ?? 0,
    bufferAfterMinutes:
      service.bufferAfterMinutes ?? service.bufferMinutes ?? 0,
  };
}

export function occupiedMinutes(
  service: ServiceSnapshot,
  settings: AvailabilitySettings,
): number {
  const { bufferBeforeMinutes, bufferAfterMinutes } = serviceBuffers(service);
  return bufferBeforeMinutes + bufferAfterMinutes + settings.gapMinutes;
}

function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && aEnd > bStart;
}

export function calculateAvailability(input: AvailabilityInput): Slot[] {
  const { date, businessHours, settings, now } = input;
  const windowsByStaff = new Map<string, ReturnType<typeof resolveScheduleWindows>>();
  const earliest = now.getTime() + settings.minLeadMinutes * 60_000;
  const latest = now.getTime() + settings.maxLeadDays * 86_400_000;
  const slots: Slot[] = [];

  for (const member of input.staff) {
    if (!member.serviceIds.has(input.service.id)) continue;
    const service = {
      ...input.service,
      ...(member.service ?? {}),
    };
    const { bufferBeforeMinutes, bufferAfterMinutes } = serviceBuffers(service);
    const beforeMs = bufferBeforeMinutes * 60_000;
    const afterMs = bufferAfterMinutes * 60_000;
    const gapMs = settings.gapMinutes * 60_000;
    const windows =
      windowsByStaff.get(member.id) ??
      (member.windowsForDay
        ? member.windowsForDay.map((window) => ({
            start: window.start.getTime(),
            end: window.end.getTime(),
          }))
        : resolveScheduleWindows({
            date,
            timezone: settings.timezone,
            businessHours,
            scopeHours: member.weeklyHours,
          }));
    windowsByStaff.set(member.id, windows);
    if (windows.length === 0) continue;

    const occupied: Array<{ start: number; end: number }> = [];
    for (const booking of input.bookings) {
      if (
        booking.staffId === member.id &&
        booking.status !== "cancelled" &&
        booking.status !== "expired"
      ) {
        occupied.push({ start: booking.startsAt.getTime(), end: booking.endsAt.getTime() });
      }
    }
    for (const allocation of input.allocations ?? []) {
      if (allocation.staffId === member.id) {
        occupied.push({ start: allocation.startsAt.getTime(), end: allocation.endsAt.getTime() });
      }
    }
    for (const envelope of input.envelopes ?? []) {
      if (envelope.staffId === member.id) {
        occupied.push({ start: envelope.startsAt.getTime(), end: envelope.endsAt.getTime() });
      }
    }
    for (const hold of input.holds ?? []) {
      if (hold.staffId === null || hold.staffId === member.id) {
        occupied.push({ start: hold.startsAt.getTime(), end: hold.endsAt.getTime() });
      }
    }
    for (const absence of input.absences) {
      if (absence.staffId === member.id) {
        occupied.push({ start: absence.startsAt.getTime(), end: absence.endsAt.getTime() });
      }
    }
    for (const block of input.blocks) {
      if (block.staffId === null || block.staffId === member.id) {
        occupied.push({ start: block.startsAt.getTime(), end: block.endsAt.getTime() });
      }
    }
    for (const closure of input.closures) {
      occupied.push({ start: closure.startsAt.getTime(), end: closure.endsAt.getTime() });
    }

    const durationMs = service.durationMinutes * 60_000;
    for (const window of windows) {
      for (
        let start = window.start;
        start + durationMs <= window.end;
        start += settings.slotMinutes * 60_000
      ) {
        const occupiedFrom = start - beforeMs;
        const end = start + durationMs;
        const allocationUntil = end + afterMs;
        const occupiedUntil = allocationUntil + gapMs;
        // Márgenes estrictos por defecto; overflow configurable antes/después.
        if (
          occupiedFrom < window.start &&
          settings.marginOverflowPolicy !== "before" &&
          settings.marginOverflowPolicy !== "both"
        ) {
          continue;
        }
        if (
          occupiedUntil > window.end &&
          settings.marginOverflowPolicy !== "after" &&
          settings.marginOverflowPolicy !== "both"
        ) {
          continue;
        }
        if (start < earliest || start > latest) continue;
        if (occupied.some((busy) => overlaps(occupiedFrom, occupiedUntil, busy.start, busy.end))) {
          continue;
        }
        slots.push({
          staffId: member.id,
          startsAt: new Date(start),
          endsAt: new Date(end),
          occupiedFrom: new Date(occupiedFrom),
          allocationUntil: new Date(allocationUntil),
          occupiedUntil: new Date(occupiedUntil),
        });
      }
    }
  }

  return slots.sort(
    (a, b) =>
      a.startsAt.getTime() - b.startsAt.getTime() ||
      a.staffId.localeCompare(b.staffId),
  );
}
