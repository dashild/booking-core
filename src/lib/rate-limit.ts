import { createHash } from "node:crypto";
import { headers } from "next/headers";

import { prisma } from "./prisma";

export async function clientIp(): Promise<string> {
  const store = await headers();
  return (
    store.get("cf-connecting-ip") ??
    store.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "local"
  );
}

/**
 * Fixed-window rate limit backed by the existing RateLimitEvent table.
 * Returns true when the caller has exhausted the budget.
 */
export async function isRateLimited(
  scope: string,
  limit: number,
  windowMs: number,
): Promise<boolean> {
  const ip = await clientIp();
  const secret = process.env.BETTER_AUTH_SECRET ?? "development-only";
  const key = createHash("sha256")
    .update(`${ip}:${secret}:${scope}`)
    .digest("hex");
  const since = new Date(Date.now() - windowMs);
  await prisma.rateLimitEvent.deleteMany({ where: { createdAt: { lt: since } } });
  const count = await prisma.rateLimitEvent.count({
    where: { key, createdAt: { gte: since } },
  });
  if (count >= limit) return true;
  await prisma.rateLimitEvent.create({ data: { key } });
  return false;
}
