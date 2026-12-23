import { createHash } from "node:crypto";
import { headers } from "next/headers";

import { isDemoMode } from "./demo";
import { prisma } from "./prisma";

export async function clientIp(): Promise<string> {
  const store = await headers();
  return (
    store.get("x-nf-client-connection-ip") ??
    store.get("cf-connecting-ip") ??
    store.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "local"
  );
}

export function rateLimitKey(ip: string, scope: string): string {
  const secret = process.env.BETTER_AUTH_SECRET ?? "development-only";
  return createHash("sha256")
    .update(`${ip}:${secret}:${scope}`)
    .digest("hex");
}

/**
 * Fixed-window rate limit backed by the existing RateLimitEvent table.
 * Returns true when the caller has exhausted the budget.
 */
export async function isRateLimitedForIp(
  ip: string,
  scope: string,
  limit: number,
  windowMs: number,
): Promise<boolean> {
  const key = rateLimitKey(ip, scope);
  const since = new Date(Date.now() - windowMs);
  await prisma.rateLimitEvent.deleteMany({ where: { createdAt: { lt: since } } });
  const count = await prisma.rateLimitEvent.count({
    where: { key, createdAt: { gte: since } },
  });
  if (count >= limit) return true;
  await prisma.rateLimitEvent.create({ data: { key } });
  return false;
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
