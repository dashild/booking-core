import { Temporal } from "@js-temporal/polyfill";

export interface WeeklyRange {
  dayOfWeek: number;
  opensMinute: number;
  closesMinute: number;
}

export interface ServiceSnapshot {
  id: string;
  durationMinutes: number;
  bufferMinutes: number;
}

export interface StaffSchedule {
  id: string;
  active?: boolean;
  publiclyBookable?: boolean;
  serviceIds: ReadonlySet<string>;
  /** When present and non-empty, replaces the business weekly template. */
  weeklyHours?: WeeklyRange[];
}

export interface AvailabilitySettings {
  timezone: string;
  slotMinutes: number;
  minLeadMinutes: number;
  maxLeadDays: number;
  gapMinutes: number;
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
  bookings: Array<OccupiedInterval & { staffId: string; status: string }>;
  absences: Array<OccupiedInterval & { staffId: string }>;
  blocks: Array<OccupiedInterval & { staffId: string | null }>;
  closures: OccupiedInterval[];
}

export interface Slot {
  staffId: string;
  startsAt: Date;
  endsAt: Date;
  occupiedUntil: Date;
}

export function localTimeToInstant(
  date: string,
  minuteOfDay: number,
  timezone: string,
): Date {
  const [year, month, day] = date.split("-").map(Number);
  if (!year || !month || !day) throw new Error("Fecha local no válida.");
  const milliseconds = Temporal.PlainDateTime.from({
    year,
    month,
    day,
  })
    .add({ minutes: minuteOfDay })
    .toZonedDateTime(timezone, { disambiguation: "compatible" })
    .toInstant().epochMilliseconds;
  return new Date(milliseconds);
}

export function dateInTimeZone(instant: Date, timezone: string): string {
  return Temporal.Instant.fromEpochMilliseconds(instant.getTime())
    .toZonedDateTimeISO(timezone)
    .toPlainDate()
    .toString();
}

export function occupiedMinutes(service: ServiceSnapshot, settings: AvailabilitySettings): number {
  return service.bufferMinutes + settings.gapMinutes;
}

function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && aEnd > bStart;
}

export function calculateAvailability(input: AvailabilityInput): Slot[] {
  const { date, service, businessHours, settings, now } = input;
  const weekday = Temporal.PlainDate.from(date).dayOfWeek % 7;
  const dayBusiness = businessHours.filter((range) => range.dayOfWeek === weekday);
  if (dayBusiness.length === 0) return [];

  const localWindows = dayBusiness.map((range) => ({
    start: localTimeToInstant(date, range.opensMinute, settings.timezone).getTime(),
    end: localTimeToInstant(date, range.closesMinute, settings.timezone).getTime(),
  }));

  const earliest = now.getTime() + settings.minLeadMinutes * 60_000;
  const latest = now.getTime() + settings.maxLeadDays * 86_400_000;
  const extra = occupiedMinutes(service, settings);
  const slots: Slot[] = [];

  for (const member of input.staff) {
    if (!member.serviceIds.has(service.id)) continue;
    const staffDay = (member.weeklyHours ?? []).filter((range) => range.dayOfWeek === weekday);
    const staffWindows = (member.weeklyHours?.length ?? 0) > 0
      ? staffDay.map((range) => ({
          start: localTimeToInstant(date, range.opensMinute, settings.timezone).getTime(),
          end: localTimeToInstant(date, range.closesMinute, settings.timezone).getTime(),
        }))
      : localWindows;
    const windows = Array.from(
      new Map(
        staffWindows
          .flatMap((staffWindow) =>
            localWindows
              .map((businessWindow) => ({
                start: Math.max(staffWindow.start, businessWindow.start),
                end: Math.min(staffWindow.end, businessWindow.end),
              }))
              .filter((window) => window.start < window.end),
          )
          .map((window) => [`${window.start}-${window.end}`, window]),
      ).values(),
    );

    const occupied: Array<{ start: number; end: number }> = [];
    for (const booking of input.bookings) {
      if (booking.staffId === member.id && booking.status !== "cancelled") {
        occupied.push({ start: booking.startsAt.getTime(), end: booking.endsAt.getTime() });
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

    for (const window of windows) {
      const firstSlot = window.start;
      for (let start = firstSlot; start + service.durationMinutes * 60_000 <= window.end; start += settings.slotMinutes * 60_000) {
        const occupancyEnd = start + (service.durationMinutes + extra) * 60_000;
        if (occupancyEnd > window.end) continue;
        if (start < earliest || start > latest) continue;
        if (occupied.some((busy) => overlaps(start, occupancyEnd, busy.start, busy.end))) continue;
        const end = start + service.durationMinutes * 60_000;
        slots.push({
          staffId: member.id,
          startsAt: new Date(start),
          endsAt: new Date(end),
          occupiedUntil: new Date(occupancyEnd),
        });
      }
    }
  }

  return slots.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime() || a.staffId.localeCompare(b.staffId));
}
