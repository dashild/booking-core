import { consumeRateLimit, peekRateLimit, resetRateLimit } from "./rate-limit-store";

/**
 * Backoff compartido en PostgreSQL para fallos de inicio de sesión.
 * - 5 fallos / 5 min por cuenta+IP
 * - 8 fallos / 30 min por cuenta+IP (ventana larga escalonada)
 * - 15 fallos / 15 min por cuenta (cualquier IP)
 * Solo se registran fallos; un login correcto limpia los contadores de la cuenta.
 */
export const LOGIN_FAILURE_RULES = [
  {
    suffix: "account-ip",
    scope: "auth-login-5m",
    limit: 5,
    windowMs: 5 * 60_000,
  },
  {
    suffix: "account-ip",
    scope: "auth-login-30m",
    limit: 8,
    windowMs: 30 * 60_000,
  },
  {
    suffix: "account",
    scope: "auth-login-account",
    limit: 15,
    windowMs: 15 * 60_000,
  },
] as const;

export function normalizeLoginEmail(email: string): string {
  return email.trim().toLowerCase().slice(0, 254);
}

function ruleIdentifier(
  rule: (typeof LOGIN_FAILURE_RULES)[number],
  email: string,
  ip: string,
): string {
  return rule.suffix === "account"
    ? `signin-account:${email}`
    : `signin-account-ip:${email}|${ip}`;
}

export async function checkLoginBackoff(
  emailInput: string,
  ip: string,
  now = Date.now(),
): Promise<{ blocked: boolean; retryAfterSeconds: number }> {
  const email = normalizeLoginEmail(emailInput);
  if (!email) return { blocked: false, retryAfterSeconds: 0 };
  const results = await Promise.all(
    LOGIN_FAILURE_RULES.map((rule) =>
      peekRateLimit(
        ruleIdentifier(rule, email, ip),
        rule.scope,
        rule.limit,
        rule.windowMs,
        now,
      ),
    ),
  );
  let retryAfterMs = 0;
  for (const result of results) {
    if (!result.allowed) {
      retryAfterMs = Math.max(retryAfterMs, result.retryAfterMs ?? 0);
    }
  }
  return {
    blocked: retryAfterMs > 0,
    retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)),
  };
}

export async function recordLoginFailure(
  emailInput: string,
  ip: string,
  now = Date.now(),
): Promise<void> {
  const email = normalizeLoginEmail(emailInput);
  if (!email) return;
  await Promise.all(
    LOGIN_FAILURE_RULES.map((rule) =>
      consumeRateLimit(
        ruleIdentifier(rule, email, ip),
        rule.scope,
        rule.limit,
        rule.windowMs,
        now,
      ),
    ),
  );
}

export async function clearLoginFailures(
  emailInput: string,
  ip: string,
): Promise<void> {
  const email = normalizeLoginEmail(emailInput);
  if (!email) return;
  await Promise.all(
    LOGIN_FAILURE_RULES.map((rule) =>
      resetRateLimit(ruleIdentifier(rule, email, ip), rule.scope),
    ),
  );
}
