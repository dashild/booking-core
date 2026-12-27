import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

import packageJson from "../../../../package.json";
import dashildJson from "../../../../dashild.json";
import { prisma } from "../../../lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const revalidate = 0;

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
  Pragma: "no-cache",
} as const;

function notFound(): NextResponse {
  return NextResponse.json(
    { ok: false },
    { status: 404, headers: NO_STORE_HEADERS },
  );
}

function safeEqual(provided: string, expected: string): boolean {
  const left = createHash("sha256").update(provided).digest();
  const right = createHash("sha256").update(expected).digest();
  return timingSafeEqual(left, right);
}

function bearerToken(request: NextRequest): string | null {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  const token = match?.[1]?.trim();
  return token && token.length > 0 ? token : null;
}

function resolveSchedulerMode(): "netlify" | "external" | "none" {
  const raw = process.env.SCHEDULER_MODE?.trim().toLowerCase();
  if (!raw) return "netlify";
  if (raw === "netlify" || raw === "external" || raw === "none") return raw;
  return "none";
}

function asIso(value: unknown): string | null {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string" && value.length > 0) return value;
  return null;
}

async function queryRows(
  sql: string,
): Promise<Array<Record<string, unknown>>> {
  const rows = await prisma.$queryRawUnsafe(sql);
  return Array.isArray(rows) ? (rows as Array<Record<string, unknown>>) : [];
}

/**
 * Healthcheck protegido para operación/monitorización.
 *
 * - Requiere `Authorization: Bearer <OPS_HEALTH_TOKEN>`; sin token, con token
 *   incorrecto o si `OPS_HEALTH_TOKEN` no está configurado responde 404.
 * - Devuelve versión, estado de BD, última migración, outbox/DLQ y última
 *   actividad del scheduler (si existe). No incluye PII, credenciales ni URLs.
 * - `Cache-Control: no-store`.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const expected = process.env.OPS_HEALTH_TOKEN?.trim() ?? "";
  if (!expected) return notFound();
  const provided = bearerToken(request);
  if (!provided || !safeEqual(provided, expected)) return notFound();

  const checkedAt = new Date().toISOString();
  const version = {
    app: packageJson.version,
    dashild:
      typeof dashildJson.stackVersion === "string"
        ? dashildJson.stackVersion
        : null,
  };
  const degradedReasons: string[] = [];

  const startedDb = Date.now();
  let database: Record<string, unknown>;
  try {
    const rows = await queryRows(
      `SELECT current_setting('server_version') AS server_version`,
    );
    database = {
      ok: true,
      serverVersion:
        typeof rows[0]?.server_version === "string"
          ? (rows[0].server_version as string)
          : null,
      latencyMs: Date.now() - startedDb,
    };
  } catch {
    return NextResponse.json(
      {
        ok: false,
        status: "error",
        checkedAt,
        version,
        checks: {
          database: { ok: false, latencyMs: Date.now() - startedDb },
        },
      },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

  try {
    const migrationLatest = await queryRows(
      `SELECT migration_name, finished_at
       FROM "_prisma_migrations"
       WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
       ORDER BY finished_at DESC, migration_name DESC
       LIMIT 1`,
    );
    const migrationCount = await queryRows(
      `SELECT count(*)::int AS count
       FROM "_prisma_migrations"
       WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`,
    );
    const outboxRows = await queryRows(
      `SELECT status::text AS status, count(*)::int AS count
       FROM "NotificationMessage"
       GROUP BY status`,
    );
    const outboxCounts: Record<string, number> = {};
    for (const row of outboxRows) {
      if (typeof row.status === "string") {
        const count = Number(row.count ?? 0);
        outboxCounts[row.status] = Number.isFinite(count) ? count : 0;
      }
    }
    const retentionRows = await queryRows(
      `SELECT max("createdAt") AS last_run_at FROM "RetentionRun"`,
    );
    const attemptsRows = await queryRows(
      `SELECT max("lastAttemptAt") AS last_attempt_at FROM "NotificationMessage"`,
    );

    const deadLetter = outboxCounts.dead_letter ?? 0;
    const failed = outboxCounts.failed ?? 0;
    if (deadLetter > 0) degradedReasons.push("outbox_dead_letter");
    if (failed > 0) degradedReasons.push("outbox_failed");

    const status = degradedReasons.length > 0 ? "degraded" : "ok";
    return NextResponse.json(
      {
        ok: true,
        status,
        checkedAt,
        version,
        checks: {
          database,
          migrations: {
            ok: true,
            appliedCount: Number(migrationCount[0]?.count ?? 0) || 0,
            latestApplied:
              typeof migrationLatest[0]?.migration_name === "string"
                ? (migrationLatest[0].migration_name as string)
                : null,
            latestAppliedAt: asIso(migrationLatest[0]?.finished_at),
          },
          outbox: {
            pending: outboxCounts.pending ?? 0,
            failed,
            deadLetter,
          },
          scheduler: {
            mode: resolveSchedulerMode(),
            lastRunAt: asIso(retentionRows[0]?.last_run_at),
            lastOutboxAttemptAt: asIso(attemptsRows[0]?.last_attempt_at),
          },
        },
        degradedReasons,
      },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  } catch {
    return NextResponse.json(
      {
        ok: false,
        status: "error",
        checkedAt,
        version,
        checks: {
          database,
          schema: { ok: false },
        },
        errors: ["schema_query_failed"],
      },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }
}
