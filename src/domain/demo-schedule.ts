export const DEMO_RESET_HOURS = 6;
/** Must match the schedule exported by netlify/functions/demo-reset.mts. */
export const DEMO_RESET_SCHEDULE = "0 */6 * * *";
export const DEMO_RESET_LABEL = `cada ${DEMO_RESET_HOURS} horas`;

/** Next 6-hour UTC boundary (same cadence as the scheduled Netlify function). */
export function nextDemoResetAt(now: Date = new Date()): Date {
  const intervalMs = DEMO_RESET_HOURS * 60 * 60 * 1000;
  return new Date((Math.floor(now.getTime() / intervalMs) + 1) * intervalMs);
}
