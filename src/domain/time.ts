import { Temporal } from "@js-temporal/polyfill";

export function localTimeToInstant(
  date: string,
  minuteOfDay: number,
  timezone: string,
): Date {
  const [year, month, day] = date.split("-").map(Number);
  if (!year || !month || !day) throw new Error("Fecha local no válida.");
  const milliseconds = Temporal.PlainDateTime.from({ year, month, day })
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

export function nextLocalDate(date: string): string {
  return Temporal.PlainDate.from(date).add({ days: 1 }).toString();
}

export function dayBounds(date: string, timezone: string) {
  return {
    start: localTimeToInstant(date, 0, timezone),
    end: localTimeToInstant(nextLocalDate(date), 0, timezone),
  };
}
