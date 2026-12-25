import { Temporal } from "@js-temporal/polyfill";

import { localTimeToInstant } from "./time";

export interface WeeklyRange {
  dayOfWeek: number;
  opensMinute: number;
  closesMinute: number;
}

export interface InstantWindow {
  start: number;
  end: number;
}

/**
 * Resuelve las ventanas efectivas de un día combinando el horario semanal base
 * (negocio o ámbito) con las franjas propias del profesional/recurso. Si el
 * ámbito no declara franjas, hereda las del negocio. La intersección nunca
 * recorta; solo produce ventanas no vacías.
 */
export function resolveScheduleWindows(input: {
  date: string;
  timezone: string;
  businessHours: readonly WeeklyRange[];
  scopeHours?: readonly WeeklyRange[] | null;
}): InstantWindow[] {
  const weekday = Temporal.PlainDate.from(input.date).dayOfWeek % 7;
  const businessDay = input.businessHours.filter(
    (range) => range.dayOfWeek === weekday,
  );
  if (businessDay.length === 0) return [];

  const businessWindows = businessDay.map((range) => ({
    start: localTimeToInstant(input.date, range.opensMinute, input.timezone).getTime(),
    end: localTimeToInstant(input.date, range.closesMinute, input.timezone).getTime(),
  }));

  const scope = input.scopeHours ?? [];
  const scopeDay = scope.filter((range) => range.dayOfWeek === weekday);
  const scopeWindows =
    scope.length > 0
      ? scopeDay.map((range) => ({
          start: localTimeToInstant(input.date, range.opensMinute, input.timezone).getTime(),
          end: localTimeToInstant(input.date, range.closesMinute, input.timezone).getTime(),
        }))
      : businessWindows;

  const unique = new Map<string, InstantWindow>();
  for (const scopeWindow of scopeWindows) {
    for (const businessWindow of businessWindows) {
      const start = Math.max(scopeWindow.start, businessWindow.start);
      const end = Math.min(scopeWindow.end, businessWindow.end);
      if (start < end) unique.set(`${start}-${end}`, { start, end });
    }
  }
  return [...unique.values()];
}
