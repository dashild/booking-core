export function normalizePhone(raw: string): string | null {
  const compact = raw.trim().replace(/[\s().-]/g, "");
  const international = compact.startsWith("00")
    ? `+${compact.slice(2)}`
    : compact;
  return /^\+?[0-9]{6,15}$/.test(international) ? international : null;
}

export function normalizeOptionalEmail(raw: unknown): unknown {
  if (raw === "") return null;
  return typeof raw === "string" ? raw.trim().toLowerCase() : raw;
}
