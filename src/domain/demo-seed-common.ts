import type { Temporal } from "@js-temporal/polyfill";

export const DEMO_TIMEZONE = "Europe/Madrid";

/** Devuelve fechas locales abiertas avanzando desde `startOffset` con `step`. */
export function nextOpenDates(
  today: Temporal.PlainDate,
  openDays: ReadonlySet<number>,
  startOffset: number,
  step: number,
  count: number,
): string[] {
  const result: string[] = [];
  let offset = startOffset;
  while (result.length < count && Math.abs(offset) < 120) {
    const date = today.add({ days: offset });
    if (openDays.has(date.dayOfWeek % 7)) result.push(date.toString());
    offset += step;
  }
  return result;
}

/** Primera fecha abierta a partir de `startOffset` dentro de los días permitidos. */
export function nextDateMatching(
  today: Temporal.PlainDate,
  allowedDays: ReadonlySet<number>,
  startOffset: number,
): string {
  let offset = startOffset;
  for (let guard = 0; guard < 120; guard += 1) {
    const date = today.add({ days: offset });
    if (allowedDays.has(date.dayOfWeek % 7)) return date.toString();
    offset += 1;
  }
  throw new Error("No se encontró una fecha abierta para la demo.");
}
