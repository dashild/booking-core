import { parseHealthArgs } from "../args";
import {
  checkDatabaseConnection,
  checkMigrations,
  checkOutbox,
  checkSchedulerActivity,
} from "../checks";
import type { CommandResult } from "../command";
import {
  resolveSchedulerConfigReport,
  validateDatabaseEnv,
  validateOpsHealthToken,
  type EnvRecord,
} from "../env";
import { readAppMeta } from "../meta";
import { pgErrorCode, withPgClient } from "../pg";
import { sanitizeError } from "../report";

export interface HealthOptions {
  env?: EnvRecord;
  argv?: readonly string[];
  cwd?: string;
  fetchImpl?: typeof fetch;
}

interface HttpHealthResult {
  ok: boolean;
  statusCode: number | null;
  status: string | null;
  body: Record<string, unknown> | null;
  error: string | null;
}

async function checkHttpHealth(
  url: string,
  token: string,
  fetchImpl: typeof fetch,
  env: EnvRecord,
): Promise<HttpHealthResult> {
  try {
    const response = await fetchImpl(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    let body: Record<string, unknown> | null = null;
    try {
      const parsed: unknown = await response.json();
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const record = parsed as Record<string, unknown>;
        body = {
          ok: record.ok ?? null,
          status: record.status ?? null,
          version: record.version ?? null,
          checks:
            record.checks && typeof record.checks === "object"
              ? record.checks
              : null,
        };
      }
    } catch {
      body = null;
    }
    const bodyOk = body?.ok !== false;
    return {
      ok: response.ok && bodyOk,
      statusCode: response.status,
      status: typeof body?.status === "string" ? body.status : null,
      body,
      error: null,
    };
  } catch (error) {
    return {
      ok: false,
      statusCode: null,
      status: null,
      body: null,
      error: sanitizeError(error, env),
    };
  }
}

export async function runHealthCommand(
  options: HealthOptions = {},
): Promise<CommandResult<Record<string, unknown>>> {
  const env = options.env ?? process.env;
  const cwd = options.cwd ?? process.cwd();
  const args = parseHealthArgs(options.argv ?? []);
  const format = args.values.get("format");
  const human = args.flags.has("human") || format === "human";
  const strict = args.flags.has("strict");
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;

  const meta = readAppMeta(cwd);
  const dbEnv = validateDatabaseEnv(env);
  const schedulerConfig = resolveSchedulerConfigReport(env);
  const healthToken = validateOpsHealthToken(env);
  const errors: string[] = [];
  const degradedReasons: string[] = [];

  const checks: Record<string, unknown> = {
    healthToken: {
      configured: healthToken.configured,
      ok: healthToken.ok,
      issueCodes: healthToken.issues.map((issue) => issue.code),
    },
  };
  for (const issue of healthToken.issues) {
    if (issue.severity === "error") errors.push(issue.code);
    else degradedReasons.push(issue.code);
  }
  if (!dbEnv.ok || !dbEnv.directUrl) {
    checks.database = { ok: false, errorCode: dbEnv.errors[0]?.code ?? "database_url_missing" };
    checks.migrations = { ok: false };
    checks.outbox = { ok: false };
    checks.scheduler = { mode: schedulerConfig.mode, lastRunAt: null };
    errors.push("database_unavailable");
  } else {
    try {
      await withPgClient(dbEnv.directUrl, async (client) => {
        const connection = await checkDatabaseConnection(client);
        checks.database = {
          ok: connection.ok,
          database: connection.database,
          serverVersion: connection.serverVersion,
          errorCode: connection.errorCode,
        };
        if (!connection.ok) {
          errors.push("database_unavailable");
          checks.migrations = { ok: false };
          checks.outbox = { ok: false };
          checks.scheduler = { mode: schedulerConfig.mode, lastRunAt: null };
          return;
        }

        const migrations = await checkMigrations(client, cwd);
        checks.migrations = {
          ok: migrations.ok,
          appliedCount: migrations.appliedCount,
          latestApplied: migrations.latestApplied,
          latestAppliedAt: migrations.latestAppliedAt,
          pendingCount: migrations.pending.length,
          errorCode: migrations.errorCode,
        };
        if (!migrations.ok) errors.push("migrations_check_failed");
        else if (migrations.appliedCount === 0) errors.push("migrations_not_applied");
        else if (migrations.pending.length > 0) {
          degradedReasons.push("migrations_pending");
        }

        const outbox = await checkOutbox(client);
        checks.outbox = {
          ok: outbox.ok,
          pending: outbox.pending,
          failed: outbox.failed,
          deadLetter: outbox.deadLetter,
          sent: outbox.sent,
          superseded: outbox.superseded,
          errorCode: outbox.errorCode,
        };
        if (!outbox.ok) errors.push("outbox_check_failed");
        else {
          if (outbox.deadLetter > 0) degradedReasons.push("outbox_dead_letter");
          if (outbox.failed > 0) degradedReasons.push("outbox_failed");
        }

        const activity = await checkSchedulerActivity(client);
        checks.scheduler = {
          mode: schedulerConfig.mode,
          secretConfigured: schedulerConfig.secretConfigured,
          lastRunAt: activity.lastRetentionRunAt,
          lastOutboxAttemptAt: activity.lastOutboxAttemptAt,
          activityOk: activity.ok,
        };
        if (!activity.ok) degradedReasons.push("scheduler_activity_unavailable");
        for (const issue of schedulerConfig.issues) {
          if (issue.severity === "error") errors.push(issue.code);
          else degradedReasons.push(issue.code);
        }
      });
    } catch (error) {
      checks.database = {
        ok: false,
        errorCode: pgErrorCode(error),
      };
      errors.push("database_unavailable");
    }
  }

  const healthUrl = args.values.get("url") ?? env.OPS_HEALTH_URL?.trim() ?? null;
  const token = env.OPS_HEALTH_TOKEN?.trim() ?? "";
  let http: HttpHealthResult | null = null;
  if (healthUrl) {
    if (!token) {
      errors.push("health_token_missing");
      http = {
        ok: false,
        statusCode: null,
        status: null,
        body: null,
        error: "Falta OPS_HEALTH_TOKEN para la comprobación HTTP.",
      };
    } else {
      http = await checkHttpHealth(healthUrl, token, fetchImpl, env);
      if (!http.ok) errors.push("http_health_failed");
      if (http.status === "degraded") degradedReasons.push("http_degraded");
    }
  }

  const uniqueErrors = [...new Set(errors)];
  const uniqueDegraded = [...new Set(degradedReasons)];
  const ok = uniqueErrors.length === 0;
  const status = !ok ? "error" : uniqueDegraded.length > 0 ? "degraded" : "ok";
  const exitCode = !ok || (strict && uniqueDegraded.length > 0) ? 1 : 0;

  const report: Record<string, unknown> = {
    ok,
    command: "ops:health",
    status,
    checkedAt: new Date().toISOString(),
    version: {
      app: meta.appVersion,
      dashild: meta.dashild?.stackVersion ?? null,
    },
    checks,
    ...(http ? { http } : {}),
    degradedReasons: uniqueDegraded,
    errors: uniqueErrors,
  };

  if (!human) return { report, exitCode };

  const lines = [
    `Booking Core health: ${status}`,
    `DB: ${(checks.database as { ok?: boolean }).ok ? "ok" : "error"}`,
    `Outbox: ${JSON.stringify((checks.outbox as Record<string, unknown>) ?? {})}`,
    `Scheduler: ${JSON.stringify((checks.scheduler as Record<string, unknown>) ?? {})}`,
    ...(http
      ? [`HTTP: ${http.ok ? "ok" : "error"} (status ${http.statusCode ?? "n/d"})`]
      : []),
    ...(uniqueErrors.length > 0 ? [`Errores: ${uniqueErrors.join(", ")}`] : []),
    ...(uniqueDegraded.length > 0
      ? [`Degradado: ${uniqueDegraded.join(", ")}`]
      : []),
  ];
  return { report, exitCode, human: lines.join("\n") };
}
