import { readdirSync } from "node:fs";
import { join } from "node:path";

import { verifyMigrationData } from "../../lib/migration-verification";
import { isValidTemplateSlug } from "./env";
import { pgErrorCode } from "./pg";
import type { PgClient } from "./pg";

export interface Queryable {
  query(
    text: string,
    params?: unknown[],
  ): Promise<{ rows: Array<Record<string, unknown>> }>;
}

function toIso(value: unknown): string | null {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string" && value.length > 0) return value;
  return null;
}

function toNumber(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

export interface DatabaseConnectionCheck {
  ok: boolean;
  database: string | null;
  serverVersion: string | null;
  errorCode: string | null;
}

export async function checkDatabaseConnection(
  client: PgClient,
): Promise<DatabaseConnectionCheck> {
  try {
    const result = await client.query(
      `SELECT current_database() AS database,
              current_setting('server_version') AS server_version`,
    );
    const row = result.rows[0] ?? {};
    return {
      ok: true,
      database: typeof row.database === "string" ? row.database : null,
      serverVersion:
        typeof row.server_version === "string" ? row.server_version : null,
      errorCode: null,
    };
  } catch (error) {
    return {
      ok: false,
      database: null,
      serverVersion: null,
      errorCode: pgErrorCode(error),
    };
  }
}

export interface BtreeGistCheck {
  ok: boolean;
  installed: boolean;
  version: string | null;
}

export async function checkBtreeGist(
  client: Queryable,
): Promise<BtreeGistCheck> {
  const result = await client.query(
    `SELECT extversion FROM pg_extension WHERE extname = 'btree_gist' LIMIT 1`,
  );
  const version =
    typeof result.rows[0]?.extversion === "string"
      ? (result.rows[0].extversion as string)
      : null;
  return { ok: version !== null, installed: version !== null, version };
}

export async function ensureBtreeGist(client: Queryable): Promise<{
  ok: boolean;
  installed: boolean;
  created: boolean;
  version: string | null;
}> {
  const before = await checkBtreeGist(client);
  if (before.installed) {
    return {
      ok: true,
      installed: true,
      created: false,
      version: before.version,
    };
  }
  await client.query("CREATE EXTENSION IF NOT EXISTS btree_gist");
  const after = await checkBtreeGist(client);
  return {
    ok: after.installed,
    installed: after.installed,
    created: after.installed,
    version: after.version,
  };
}

export function listLocalMigrations(cwd: string): string[] {
  const migrationsDir = join(cwd, "prisma", "migrations");
  try {
    return readdirSync(migrationsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && /^\d+_/.test(entry.name))
      .map((entry) => entry.name)
      .sort();
  } catch {
    return [];
  }
}

export interface AppliedMigrationRow {
  name: string;
  finishedAt: string | null;
  rolledBackAt: string | null;
}

export interface AppliedMigrationsResult {
  ok: boolean;
  tableExists: boolean;
  rows: AppliedMigrationRow[];
  errorCode: string | null;
}

export async function getAppliedMigrations(
  client: Queryable,
): Promise<AppliedMigrationsResult> {
  try {
    const result = await client.query(
      `SELECT migration_name, finished_at, rolled_back_at
       FROM "_prisma_migrations"
       ORDER BY started_at ASC, migration_name ASC`,
    );
    return {
      ok: true,
      tableExists: true,
      rows: result.rows.map((row) => ({
        name: String(row.migration_name ?? ""),
        finishedAt: toIso(row.finished_at),
        rolledBackAt: toIso(row.rolled_back_at),
      })),
      errorCode: null,
    };
  } catch (error) {
    const code = pgErrorCode(error);
    if (code === "42P01") {
      return { ok: true, tableExists: false, rows: [], errorCode: null };
    }
    return { ok: false, tableExists: false, rows: [], errorCode: code };
  }
}

export interface MigrationsCheck {
  ok: boolean;
  tableExists: boolean;
  localCount: number;
  appliedCount: number;
  pending: string[];
  unknownApplied: string[];
  latestLocal: string | null;
  latestApplied: string | null;
  latestAppliedAt: string | null;
  errorCode: string | null;
}

export async function checkMigrations(
  client: Queryable,
  cwd: string,
): Promise<MigrationsCheck> {
  const local = listLocalMigrations(cwd);
  const applied = await getAppliedMigrations(client);
  const appliedNames = new Set(
    applied.rows
      .filter(
        (row) =>
          row.finishedAt !== null &&
          row.rolledBackAt === null &&
          row.name.length > 0,
      )
      .map((row) => row.name),
  );
  const localSet = new Set(local);
  const pending = local.filter((name) => !appliedNames.has(name));
  const unknownApplied = [...appliedNames].filter((name) => !localSet.has(name));
  const appliedSorted = applied.rows
    .filter(
      (row) =>
        row.finishedAt !== null &&
        row.rolledBackAt === null &&
        row.name.length > 0,
    )
    .map((row) => row);
  const latestAppliedRow = appliedSorted.at(-1) ?? null;
  return {
    ok: applied.ok,
    tableExists: applied.tableExists,
    localCount: local.length,
    appliedCount: appliedNames.size,
    pending,
    unknownApplied,
    latestLocal: local.at(-1) ?? null,
    latestApplied: latestAppliedRow?.name ?? null,
    latestAppliedAt: latestAppliedRow?.finishedAt ?? null,
    errorCode: applied.errorCode,
  };
}

export interface OwnerCheck {
  ok: boolean;
  exists: boolean;
  errorCode: string | null;
}

export async function checkOwner(client: Queryable): Promise<OwnerCheck> {
  try {
    const result = await client.query(
      `SELECT EXISTS (
         SELECT 1 FROM "User" WHERE role = 'owner'
       ) AS exists`,
    );
    return {
      ok: true,
      exists: result.rows[0]?.exists === true,
      errorCode: null,
    };
  } catch (error) {
    return { ok: false, exists: false, errorCode: pgErrorCode(error) };
  }
}

export interface TemplateCheck {
  ok: boolean;
  configured: boolean;
  slug: string | null;
  valid: boolean;
  errorCode: string | null;
}

export async function checkTemplate(client: Queryable): Promise<TemplateCheck> {
  try {
    const result = await client.query(
      `SELECT "templateSlug" FROM "BusinessSettings" WHERE id = 1 LIMIT 1`,
    );
    const row = result.rows[0];
    if (!row) {
      return {
        ok: true,
        configured: false,
        slug: null,
        valid: true,
        errorCode: null,
      };
    }
    const slug =
      typeof row.templateSlug === "string" ? row.templateSlug : String(row.templateSlug ?? "");
    return {
      ok: true,
      configured: true,
      slug,
      valid: isValidTemplateSlug(slug),
      errorCode: null,
    };
  } catch (error) {
    return {
      ok: false,
      configured: false,
      slug: null,
      valid: false,
      errorCode: pgErrorCode(error),
    };
  }
}

export interface MediaStorageCheck {
  ok: boolean;
  tableExists: boolean;
  assets: number | null;
  bytes: number | null;
  errorCode: string | null;
}

export async function checkMediaStorage(
  client: Queryable,
  options: { withCount?: boolean } = {},
): Promise<MediaStorageCheck> {
  try {
    const existsResult = await client.query(
      `SELECT to_regclass('"MediaAsset"') IS NOT NULL AS exists`,
    );
    const tableExists = existsResult.rows[0]?.exists === true;
    if (!tableExists) {
      return {
        ok: false,
        tableExists: false,
        assets: null,
        bytes: null,
        errorCode: null,
      };
    }
    if (!options.withCount) {
      return {
        ok: true,
        tableExists: true,
        assets: null,
        bytes: null,
        errorCode: null,
      };
    }
    const counts = await client.query(
      `SELECT count(*)::int AS assets, COALESCE(sum(size), 0)::bigint AS bytes
       FROM "MediaAsset"`,
    );
    return {
      ok: true,
      tableExists: true,
      assets: toNumber(counts.rows[0]?.assets),
      bytes: toNumber(counts.rows[0]?.bytes),
      errorCode: null,
    };
  } catch (error) {
    return {
      ok: false,
      tableExists: false,
      assets: null,
      bytes: null,
      errorCode: pgErrorCode(error),
    };
  }
}

export interface OutboxCheck {
  ok: boolean;
  pending: number;
  failed: number;
  deadLetter: number;
  sent: number;
  superseded: number;
  errorCode: string | null;
}

export async function checkOutbox(client: Queryable): Promise<OutboxCheck> {
  try {
    const result = await client.query(
      `SELECT status::text AS status, count(*)::int AS count
       FROM "NotificationMessage"
       GROUP BY status`,
    );
    const counts: Record<string, number> = {};
    for (const row of result.rows) {
      if (typeof row.status === "string") {
        counts[row.status] = toNumber(row.count);
      }
    }
    return {
      ok: true,
      pending: counts.pending ?? 0,
      failed: counts.failed ?? 0,
      deadLetter: counts.dead_letter ?? 0,
      sent: counts.sent ?? 0,
      superseded: counts.superseded ?? 0,
      errorCode: null,
    };
  } catch (error) {
    return {
      ok: false,
      pending: 0,
      failed: 0,
      deadLetter: 0,
      sent: 0,
      superseded: 0,
      errorCode: pgErrorCode(error),
    };
  }
}

export interface SchedulerActivityCheck {
  ok: boolean;
  lastRetentionRunAt: string | null;
  lastOutboxAttemptAt: string | null;
  errorCode: string | null;
}

export async function checkSchedulerActivity(
  client: Queryable,
): Promise<SchedulerActivityCheck> {
  try {
    const retention = await client.query(
      `SELECT max("createdAt") AS last_run_at FROM "RetentionRun"`,
    );
    const outbox = await client.query(
      `SELECT max("lastAttemptAt") AS last_attempt_at FROM "NotificationMessage"`,
    );
    return {
      ok: true,
      lastRetentionRunAt: toIso(retention.rows[0]?.last_run_at),
      lastOutboxAttemptAt: toIso(outbox.rows[0]?.last_attempt_at),
      errorCode: null,
    };
  } catch (error) {
    return {
      ok: false,
      lastRetentionRunAt: null,
      lastOutboxAttemptAt: null,
      errorCode: pgErrorCode(error),
    };
  }
}

export interface VerificationSummary {
  ok: boolean;
  checkedAt: string;
  issues: string[];
  errorCode: string | null;
}

export async function runMigrationVerification(
  client: PgClient,
): Promise<VerificationSummary> {
  try {
    const report = await verifyMigrationData(client);
    return {
      ok: report.ok,
      checkedAt: report.checkedAt,
      issues: report.issues.map((issue) => issue.code),
      errorCode: null,
    };
  } catch (error) {
    return {
      ok: false,
      checkedAt: new Date().toISOString(),
      issues: ["verification_failed"],
      errorCode: pgErrorCode(error),
    };
  }
}
