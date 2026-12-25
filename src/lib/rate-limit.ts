import { headers } from "next/headers";

import { extractClientIp } from "./client-ip";
import { isDemoMode } from "./demo";
import { consumeRateLimit, rateLimitKey } from "./rate-limit-store";

export { rateLimitKey };

export async function clientIp(): Promise<string> {
  const store = await headers();
  return extractClientIp(store);
}

export async function isRateLimitedForIp(
  ip: string,
  scope: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
): Promise<boolean> {
  return !(await consumeRateLimit(ip, scope, limit, windowMs, now)).allowed;
}

export async function isRateLimitedForIdentifier(
  identifier: string,
  scope: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
): Promise<boolean> {
  return !(await consumeRateLimit(identifier, scope, limit, windowMs, now)).allowed;
}

export async function isRateLimited(
  scope: string,
  limit: number,
  windowMs: number,
): Promise<boolean> {
  return isRateLimitedForIp(await clientIp(), scope, limit, windowMs);
}

/**
 * Extra demo-only budgets so anonymous visitors sharing the public admin
 * credential cannot flood writes or media uploads. Non-demo installs return
 * false immediately and keep their existing limits.
 */
export async function isDemoRateLimited(
  scope: string,
  limit: number,
  windowMs: number,
): Promise<boolean> {
  if (!isDemoMode()) return false;
  return isRateLimited(scope, limit, windowMs);
}

export const DEMO_PANEL_WRITE_BUDGET = {
  scope: "demo-panel-write",
  limit: 60,
  windowMs: 10 * 60_000,
} as const;

export const DEMO_UPLOAD_BUDGET = {
  scope: "demo-upload",
  limit: 15,
  windowMs: 10 * 60_000,
} as const;
