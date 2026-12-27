export type EnvRecord = Record<string, string | undefined>;

const SECRET_KEY_PATTERN =
  /(SECRET|PASSWORD|PASS$|PASS_|TOKEN|API_KEY|PRIVATE_KEY|ENCRYPTION_KEY|DATABASE_URL|DIRECT_URL|RESTORE_DATABASE_URL|SMTP_URL|SMTP_PASS|RESEND_API_KEY)/i;

const POSTGRES_URL_PATTERN = /postgres(?:ql)?:\/\/[^\s'"]+/gi;
const AUTH_SCHEME_PATTERN = /Bearer\s+[A-Za-z0-9._~+/-]+=*/gi;
const USERINFO_URL_PATTERN = /(smtps?|https?):\/\/[^@\s/]+@/gi;

/** Valores sensibles del entorno que nunca deben aparecer en salidas o errores. */
export function collectSecretValues(env: EnvRecord): string[] {
  const values = new Set<string>();
  for (const [key, raw] of Object.entries(env)) {
    if (typeof raw !== "string") continue;
    if (!SECRET_KEY_PATTERN.test(key)) continue;
    const value = raw.trim();
    if (value.length >= 6) values.add(value);
  }
  return [...values].sort((left, right) => right.length - left.length);
}

export function redactText(text: string, env: EnvRecord): string {
  let output = text;
  for (const secret of collectSecretValues(env)) {
    output = output.replaceAll(secret, "[redacted]");
  }
  output = output
    .replace(POSTGRES_URL_PATTERN, "postgresql://[redacted]")
    .replace(USERINFO_URL_PATTERN, "$1://[redacted]@")
    .replace(AUTH_SCHEME_PATTERN, "Bearer [redacted]");
  return output;
}

export function sanitizeError(error: unknown, env: EnvRecord): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === "object" && error !== null && "message" in error
        ? String((error as { message?: unknown }).message ?? "")
        : String(error);
  const compact = raw.replace(/\s+/g, " ").trim();
  return redactText(compact, env).slice(0, 800);
}

export function redactDeep(value: unknown, env: EnvRecord): unknown {
  if (typeof value === "string") return redactText(value, env);
  if (Array.isArray(value)) return value.map((entry) => redactDeep(entry, env));
  if (value && typeof value === "object") {
    const result: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      result[key] = redactDeep(entry, env);
    }
    return result;
  }
  return value;
}

export function renderJson(value: unknown, env: EnvRecord): string {
  return JSON.stringify(redactDeep(value, env), null, 2);
}
