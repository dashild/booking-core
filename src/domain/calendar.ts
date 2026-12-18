import { Temporal } from "@js-temporal/polyfill";

import { dateInTimeZone, localTimeToInstant } from "./availability";

export type CalendarView = "day" | "week" | "month" | "agenda";

export function parseCalendarView(value: string | string[] | undefined): CalendarView {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw === "week" || raw === "month" || raw === "agenda" ? raw : "day";
}

export function parseCalendarDate(value: string | string[] | undefined, timezone: string, now = new Date()): string {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw && /^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    try {
      Temporal.PlainDate.from(raw);
      return raw;
    } catch {
      // Fall through to today's local date.
    }
  }
  return dateInTimeZone(now, timezone);
}

export function getCalendarRange(view: CalendarView, date: string, timezone: string) {
  const current = Temporal.PlainDate.from(date);
  let first: Temporal.PlainDate;
  let dayCount: number;
  let previous: Temporal.PlainDate;
  let next: Temporal.PlainDate;

  if (view === "week") {
    first = current.subtract({ days: current.dayOfWeek - 1 });
    dayCount = 7;
    previous = first.subtract({ days: 7 });
    next = first.add({ days: 7 });
  } else if (view === "month") {
    first = current.with({ day: 1 });
    const nextMonth = first.add({ months: 1 });
    dayCount = first.until(nextMonth, { largestUnit: "days" }).days;
    previous = first.subtract({ months: 1 });
    next = nextMonth;
  } else if (view === "agenda") {
    first = current;
    dayCount = 30;
    previous = current.subtract({ days: 30 });
    next = current.add({ days: 30 });
  } else {
    first = current;
    dayCount = 1;
    previous = current.subtract({ days: 1 });
    next = current.add({ days: 1 });
  }

  const days = Array.from({ length: dayCount }, (_, index) => first.add({ days: index }));
  const end = first.add({ days: dayCount });
  return {
    days: days.map((day) => day.toString()),
    start: localTimeToInstant(first.toString(), 0, timezone),
    end: localTimeToInstant(end.toString(), 0, timezone),
    previous: previous.toString(),
    next: next.toString(),
  };
}

/**
 * Wide enough for a whole month grid (including leading/trailing days), a
 * week around the focused date and the 30-day agenda from CalendarKit Pro.
 */
export function getCalendarFetchRange(date: string, timezone: string) {
  const current = Temporal.PlainDate.from(date);
  const monthStart = current.with({ day: 1 });
  const startDate = monthStart.subtract({ days: 7 });
  let endDate = monthStart.add({ months: 1 }).add({ days: 7 });
  const agendaEnd = current.add({ days: 45 });
  if (Temporal.PlainDate.compare(agendaEnd, endDate) > 0) endDate = agendaEnd;
  return {
    start: localTimeToInstant(startDate.toString(), 0, timezone),
    end: localTimeToInstant(endDate.toString(), 0, timezone),
  };
}

export function dateKeyInTimeZone(instant: Date, timezone: string): string {
  return dateInTimeZone(instant, timezone);
}

export function formatTime(instant: Date, timezone: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
  }).format(instant);
}

export function formatCalendarDate(date: string, locale: string, options?: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "long",
    year: "numeric",
    ...options,
  }).format(new Date(`${date}T12:00:00Z`));
}

export function dayName(date: string, locale: string, width: "short" | "long" = "short"): string {
  return new Intl.DateTimeFormat(locale, { weekday: width }).format(new Date(`${date}T12:00:00Z`));
}
