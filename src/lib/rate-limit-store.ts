import { createHash } from "node:crypto";

import { prisma } from "./prisma";

export interface RateLimitResult {
  allowed: boolean;
  retryAfterMs: number | null;
}

export function rateLimitKey(identifier: string, scope: string): string {
  const secret = process.env.BETTER_AUTH_SECRET ?? "development-only";
  return createHash("sha256")
    .update(`${identifier}:${secret}:${scope}`)
    .digest("hex");
}

/**
 * Limita intentos por identificador+scope de forma atómica en PostgreSQL.
 * Un advisory lock por clave serializa count+insert y evita carreras entre
 * peticiones concurrentes o instancias serverless. Solo limpia eventos de la
 * propia clave (no hace barridos globales en cada petición).
 */
export async function consumeRateLimit(
  identifier: string,
  scope: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
): Promise<RateLimitResult> {
  if (!Number.isFinite(limit) || limit <= 0 || !Number.isFinite(windowMs) || windowMs <= 0) {
    throw new Error("Límite o ventana de rate limit no válidos.");
  }
  const key = rateLimitKey(identifier, scope);
  const since = new Date(now - windowMs);

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))::text AS locked`;
    await tx.rateLimitEvent.deleteMany({
      where: { key, createdAt: { lt: since } },
    });
    const count = await tx.rateLimitEvent.count({
      where: { key, createdAt: { gte: since } },
    });
    if (count >= limit) {
      const oldest = await tx.rateLimitEvent.findFirst({
        where: { key, createdAt: { gte: since } },
        orderBy: { createdAt: "asc" },
        select: { createdAt: true },
      });
      const retryAfterMs = oldest
        ? Math.max(0, oldest.createdAt.getTime() + windowMs - now)
        : windowMs;
      return { allowed: false, retryAfterMs };
    }
    await tx.rateLimitEvent.create({ data: { key } });
    return { allowed: true, retryAfterMs: null };
  });
}

/**
 * Consulta el estado de una ventana de rate limit sin añadir un intento.
 * Útil para backoff de login que solo cuenta fallos.
 */
export async function peekRateLimit(
  identifier: string,
  scope: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
): Promise<RateLimitResult> {
  if (!Number.isFinite(limit) || limit <= 0 || !Number.isFinite(windowMs) || windowMs <= 0) {
    throw new Error("Límite o ventana de rate limit no válidos.");
  }
  const key = rateLimitKey(identifier, scope);
  const since = new Date(now - windowMs);
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))::text AS locked`;
    await tx.rateLimitEvent.deleteMany({
      where: { key, createdAt: { lt: since } },
    });
    const count = await tx.rateLimitEvent.count({
      where: { key, createdAt: { gte: since } },
    });
    if (count >= limit) {
      const oldest = await tx.rateLimitEvent.findFirst({
        where: { key, createdAt: { gte: since } },
        orderBy: { createdAt: "asc" },
        select: { createdAt: true },
      });
      const retryAfterMs = oldest
        ? Math.max(0, oldest.createdAt.getTime() + windowMs - now)
        : windowMs;
      return { allowed: false, retryAfterMs };
    }
    return { allowed: true, retryAfterMs: null };
  });
}

export async function resetRateLimit(
  identifier: string,
  scope: string,
): Promise<void> {
  await prisma.rateLimitEvent.deleteMany({
    where: { key: rateLimitKey(identifier, scope) },
  });
}
