import { accessSync, constants, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";

import { parseUpgradeArgs } from "../args";
import {
  pgToolBinary,
  probePgTool,
  type PgToolKind,
  type PgToolProbe,
} from "../backup";
import type { BackupReport } from "./backup";
import type { CommandResult } from "../command";
import {
  checkBtreeGist,
  checkDatabaseConnection,
  checkMigrations,
  checkOwner,
  checkTemplate,
  runMigrationVerification,
  type BtreeGistCheck,
  type DatabaseConnectionCheck,
  type MigrationsCheck,
  type OwnerCheck,
  type TemplateCheck,
} from "../checks";
import {
  checkNodeVersion,
  validateAuthSecret,
  validateDatabaseEnv,
  validateTemplateEnv,
  type EnvRecord,
} from "../env";
import { readAppMeta } from "../meta";
import { pgErrorCode, withPgClient } from "../pg";
import {
  runBuild,
  runCommand,
  runPrismaMigrateDeploy,
  tailText,
  type CommandResult as ProcessResult,
} from "../process";
import { sanitizeError } from "../report";
import {
  renderChecksHuman,
  summarizeChecks,
  type OpsCheck,
} from "../status";
import {
  buildRollbackInstructions,
  buildUpgradePlan,
} from "../upgrade";
import { runBackupCommand } from "./backup";

export interface UpgradeDbChecks {
  ok: boolean;
  errorCode: string | null;
  database?: DatabaseConnectionCheck;
  btreeGist?: BtreeGistCheck;
  migrations?: MigrationsCheck;
  owner?: OwnerCheck;
  template?: TemplateCheck;
}

export interface UpgradeSmokeResult {
  ok: boolean;
  databaseVerification: {
    ok: boolean;
    issues: string[];
    errorCode: string | null;
  };
  http: {
    skipped: boolean;
    ok: boolean;
    checks: Array<{ path: string; ok: boolean; status: number | null; error: string | null }>;
  };
}

export interface UpgradeDeps {
  probeTool?: (kind: PgToolKind, env: EnvRecord) => PgToolProbe;
  collectDatabaseChecks?: (input: {
    url: string;
    cwd: string;
  }) => Promise<UpgradeDbChecks>;
  checkDirWritable?: (dir: string) => { ok: boolean; error: string | null };
  createBackup?: (input: {
    env: EnvRecord;
    cwd: string;
    backupDir: string | null;
  }) => Promise<{ ok: boolean; report: BackupReport | null; error?: string }>;
  migrate?: (input: {
    cwd: string;
    env: EnvRecord;
    databaseUrl: string;
    directUrl: string;
  }) => ProcessResult;
  build?: (input: { cwd: string; env: EnvRecord }) => ProcessResult;
  smoke?: (input: {
    env: EnvRecord;
    cwd: string;
    smokeUrl: string | null;
    databaseUrl: string;
    directUrl: string;
  }) => Promise<UpgradeSmokeResult>;
  fetchImpl?: typeof fetch;
}

export interface UpgradeOptions {
  env?: EnvRecord;
  argv?: readonly string[];
  cwd?: string;
  deps?: UpgradeDeps;
}

export async function defaultCollectDatabaseChecks(input: {
  url: string;
  cwd: string;
}): Promise<UpgradeDbChecks> {
  try {
    return await withPgClient(input.url, async (client) => {
      const database = await checkDatabaseConnection(client);
      if (!database.ok) {
        return {
          ok: false,
          errorCode: database.errorCode,
          database,
        };
      }
      const btreeGist = await checkBtreeGist(client);
      const migrations = await checkMigrations(client, input.cwd);
      const owner = await checkOwner(client);
      const template = await checkTemplate(client);
      return {
        ok: migrations.ok,
        errorCode: migrations.errorCode,
        database,
        btreeGist,
        migrations,
        owner,
        template,
      };
    });
  } catch (error) {
    return { ok: false, errorCode: pgErrorCode(error) };
  }
}

function checkDirectoryWritable(dir: string): {
  ok: boolean;
  error: string | null;
} {
  let current = dir;
  while (!existsSync(current)) {
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  try {
    accessSync(current, constants.W_OK);
    return { ok: true, error: null };
  } catch {
    return {
      ok: false,
      error: "El directorio de backups no tiene permisos de escritura.",
    };
  }
}

export async function defaultSmoke(input: {
  env: EnvRecord;
  cwd: string;
  smokeUrl: string | null;
  databaseUrl: string;
  directUrl: string;
  fetchImpl?: typeof fetch;
}): Promise<UpgradeSmokeResult> {
  let databaseVerification: UpgradeSmokeResult["databaseVerification"];
  try {
    const verification = await withPgClient(input.directUrl, (client) =>
      runMigrationVerification(client),
    );
    databaseVerification = {
      ok: verification.ok,
      issues: verification.issues,
      errorCode: verification.errorCode,
    };
  } catch (error) {
    databaseVerification = {
      ok: false,
      issues: ["verification_connection_failed"],
      errorCode: pgErrorCode(error),
    };
  }

  if (!input.smokeUrl) {
    return {
      ok: databaseVerification.ok,
      databaseVerification,
      http: { skipped: true, ok: true, checks: [] },
    };
  }

  const fetchImpl = input.fetchImpl ?? globalThis.fetch;
  const checks: UpgradeSmokeResult["http"]["checks"] = [];
  const healthToken = input.env.OPS_HEALTH_TOKEN?.trim() ?? "";
  const targets: Array<{ path: string; token: string | null }> = [
    { path: "/", token: null },
    { path: "/reservar", token: null },
    ...(healthToken ? [{ path: "/api/health", token: healthToken }] : []),
  ];
  for (const target of targets) {
    const url = new URL(target.path, input.smokeUrl).toString();
    try {
      const response = await fetchImpl(url, {
        method: "GET",
        headers: target.token
          ? { Authorization: `Bearer ${target.token}`, Accept: "application/json" }
          : undefined,
        signal: AbortSignal.timeout(10_000),
        redirect: "follow",
      });
      checks.push({
        path: target.path,
        ok: response.ok,
        status: response.status,
        error: response.ok ? null : `HTTP ${response.status}`,
      });
    } catch (error) {
      checks.push({
        path: target.path,
        ok: false,
        status: null,
        error: sanitizeError(error, input.env),
      });
    }
  }
  const httpOk = checks.every((check) => check.ok);
  return {
    ok: databaseVerification.ok && httpOk,
    databaseVerification,
    http: { skipped: false, ok: httpOk, checks },
  };
}

async function defaultCreateBackup(input: {
  env: EnvRecord;
  cwd: string;
  backupDir: string | null;
}): Promise<{ ok: boolean; report: BackupReport | null; error?: string }> {
  const argv = input.backupDir ? ["--backup-dir", input.backupDir] : [];
  const result = await runBackupCommand({
    env: input.env,
    argv,
    cwd: input.cwd,
  });
  const report = result.report;
  if (!report.ok || !report.backup) {
    return {
      ok: false,
      report,
      error: report.errors[0]?.code ?? "backup_failed",
    };
  }
  if (!report.backup.listVerified) {
    return {
      ok: false,
      report,
      error: "backup_not_verified_with_pg_restore_list",
    };
  }
  return { ok: true, report };
}

export async function runUpgradeCommand(
  options: UpgradeOptions = {},
): Promise<CommandResult<Record<string, unknown>>> {
  const env = options.env ?? process.env;
  const cwd = options.cwd ?? process.cwd();
  const args = parseUpgradeArgs(options.argv ?? []);
  const deps = options.deps ?? {};
  const startedAt = new Date();
  const meta = readAppMeta(cwd);
  const checks: OpsCheck[] = [];
  const warnings: string[] = [];
  const errors: Array<{ code: string; message: string }> = [];
  const actions: string[] = [];

  const add = (
    id: string,
    status: OpsCheck["status"],
    message: string,
    details?: Record<string, unknown>,
  ) => checks.push({ id, status, message, ...(details ? { details } : {}) });

  const node = checkNodeVersion();
  add(
    "node",
    node.ok ? "ok" : "error",
    node.ok ? `Node ${node.version} >= 22.` : `Node ${node.version} no cumple >=22.`,
  );

  const dbEnv = validateDatabaseEnv(env);
  add(
    "env_database",
    dbEnv.ok ? "ok" : "error",
    dbEnv.ok
      ? "DATABASE_URL/DIRECT_URL válidos."
      : dbEnv.errors.map((issue) => issue.message).join(" "),
  );
  const authSecret = validateAuthSecret(env);
  add(
    "env_better_auth_secret",
    authSecret.ok ? "ok" : "error",
    authSecret.ok
      ? "BETTER_AUTH_SECRET con longitud suficiente."
      : authSecret.issues.map((issue) => issue.message).join(" "),
  );
  const templateEnv = validateTemplateEnv(env);
  if (templateEnv.issues.some((issue) => issue.severity === "error")) {
    add(
      "template_env",
      "error",
      templateEnv.issues.map((issue) => issue.message).join(" "),
    );
  }

  const probeTool =
    deps.probeTool ?? ((kind: PgToolKind, currentEnv: EnvRecord) => probePgTool(pgToolBinary(kind, currentEnv)));
  const pgDumpProbe = probeTool("pg_dump", env);
  add(
    "pg_dump",
    pgDumpProbe.ok ? "ok" : "error",
    pgDumpProbe.ok
      ? `pg_dump disponible (${pgDumpProbe.version ?? "versión desconocida"}).`
      : `pg_dump no disponible: ${pgDumpProbe.error ?? "error"}.`,
  );
  const pgRestoreProbe = probeTool("pg_restore", env);
  add(
    "pg_restore",
    pgRestoreProbe.ok ? "ok" : "error",
    pgRestoreProbe.ok
      ? `pg_restore disponible (${pgRestoreProbe.version ?? "versión desconocida"}).`
      : `pg_restore no disponible: ${pgRestoreProbe.error ?? "error"}.`,
  );

  if (!args.skipBuild) {
    const pnpmProbe = runCommand("pnpm", ["--version"], { cwd });
    add(
      "build_tool",
      pnpmProbe.ok ? "ok" : "error",
      pnpmProbe.ok
        ? `pnpm disponible (${pnpmProbe.stdout.trim().split(/\r?\n/)[0] ?? "?"}).`
        : "pnpm no disponible para pnpm build; usa --skip-build solo si compilas fuera.",
    );
  }

  let dbChecks: UpgradeDbChecks | null = null;
  if (dbEnv.ok && dbEnv.directUrl) {
    const collect = deps.collectDatabaseChecks ?? defaultCollectDatabaseChecks;
    dbChecks = await collect({ url: dbEnv.directUrl, cwd });
    add(
      "database",
      dbChecks.database?.ok ? "ok" : "error",
      dbChecks.database?.ok
        ? `Conectado a PostgreSQL ${dbChecks.database.serverVersion ?? "desconocido"}.`
        : "No se pudo conectar o consultar PostgreSQL.",
      { errorCode: dbChecks.errorCode },
    );
    if (dbChecks.database?.ok) {
      add(
        "btree_gist",
        dbChecks.btreeGist?.ok ? "ok" : "error",
        dbChecks.btreeGist?.ok
          ? "Extensión btree_gist instalada."
          : "Falta la extensión btree_gist.",
      );
      add(
        "migrations",
        dbChecks.migrations?.ok ? "ok" : "error",
        dbChecks.migrations?.ok
          ? `${dbChecks.migrations.pending.length} migración(es) pendientes de ${dbChecks.migrations.localCount}.`
          : "No se pudo leer el estado de migraciones.",
        {
          pending: dbChecks.migrations?.pending ?? [],
          latestApplied: dbChecks.migrations?.latestApplied ?? null,
        },
      );
      if (dbChecks.owner && !dbChecks.owner.exists) {
        warnings.push("owner_missing");
        add(
          "owner",
          "warning",
          "No existe usuario owner; ejecuta pnpm ops:bootstrap o owner:create.",
        );
      } else {
        add("owner", "ok", "Propietario comprobado.");
      }
      if (dbChecks.template && dbChecks.template.ok) {
        const envMatch =
          dbChecks.template.configured && templateEnv.slug
            ? dbChecks.template.slug === templateEnv.slug
            : null;
        add(
          "template",
          !dbChecks.template.configured
            ? "warning"
            : !dbChecks.template.valid
              ? "error"
              : envMatch === false
                ? "warning"
                : "ok",
          !dbChecks.template.configured
            ? "BusinessSettings aún no configurado."
            : !dbChecks.template.valid
              ? "BusinessSettings.templateSlug inválido."
              : envMatch === false
                ? "TEMPLATE_SLUG no coincide con BusinessSettings.templateSlug."
                : `Plantilla válida: ${dbChecks.template.slug}.`,
        );
      } else {
        add("template", "error", "No se pudo validar BusinessSettings.templateSlug.");
      }
    }
  }

  const backupDir = resolve(
    cwd,
    args.backupDir ?? env.BACKUP_DIR?.trim() ?? "backups",
  );
  const dirCheck = (deps.checkDirWritable ?? checkDirectoryWritable)(backupDir);
  add(
    "backup_dir",
    dirCheck.ok ? "ok" : "error",
    dirCheck.ok
      ? "Directorio de backups accesible para escritura."
      : dirCheck.error ?? "Directorio de backups no escribible.",
  );

  const summary = summarizeChecks(checks);
  const preflight = {
    ok: summary.ok,
    checks,
    summary,
    current: {
      appVersion: meta.appVersion,
      latestAppliedMigration:
        dbChecks?.migrations?.latestApplied ?? null,
      localMigrations: dbChecks?.migrations?.localCount ?? null,
      pendingMigrations: dbChecks?.migrations?.pending ?? [],
    },
  };

  const report: Record<string, unknown> = {
    ok: false,
    command: "ops:upgrade",
    dryRun: args.dryRun,
    startedAt: startedAt.toISOString(),
    preflight,
    plan: buildUpgradePlan({ skipBuild: args.skipBuild }),
    backup: null,
    migrations: null,
    build: null,
    smoke: null,
    rollback: null,
    actions,
    warnings,
    errors,
  };

  const finish = (): CommandResult<Record<string, unknown>> => {
    const ok = errors.length === 0 && summary.ok;
    report.ok = ok;
    report.finishedAt = new Date().toISOString();
    const human = args.human;
    return {
      report,
      exitCode: ok ? 0 : 1,
      ...(human
        ? {
            human: renderChecksHuman(
              `Booking Core upgrade${args.dryRun ? " (dry-run)" : ""} — app ${meta.appVersion}`,
              checks,
            ),
          }
        : {}),
    };
  };

  if (!summary.ok || !dbEnv.databaseUrl || !dbEnv.directUrl) {
    if (!summary.ok) {
      errors.push({
        code: "preflight_failed",
        message: "El preflight tiene errores; no se aplicaron cambios.",
      });
    }
    return finish();
  }

  if (args.dryRun) {
    errors.length = 0;
    report.ok = true;
    report.finishedAt = new Date().toISOString();
    return {
      report,
      exitCode: 0,
      ...(args.human
        ? {
            human: renderChecksHuman(
              `Booking Core upgrade (dry-run) — app ${meta.appVersion}`,
              checks,
            ),
          }
        : {}),
    };
  }

  const databaseUrl = dbEnv.databaseUrl;
  const directUrl = dbEnv.directUrl;
  const previousVersion = env.OPS_PREVIOUS_VERSION?.trim() || null;

  const createBackup = deps.createBackup ?? defaultCreateBackup;
  const backup = await createBackup({
    env,
    cwd,
    backupDir: args.backupDir,
  });
  report.backup = backup.report;
  if (!backup.ok || !backup.report?.backup?.listVerified) {
    const reason = backup.error ?? "backup_failed";
    errors.push({
      code: backup.report?.ok ? "backup_not_verified" : "backup_failed",
      message: `Backup obligatorio fallido o no verificado: ${reason}. No se ejecutaron migraciones.`,
    });
    report.rollback = {
      instructions: buildRollbackInstructions({
        backupPath: backup.report?.backup?.path ?? null,
        reason,
        failedStep: "backup",
        previousVersion,
        changesApplied: false,
      }),
    };
    return finish();
  }
  if (!backup.report?.backup?.listVerified) {
    // Cubierto arriba; guard defensivo.
    return finish();
  }
  actions.push("backup_created");

  const pendingBefore = dbChecks?.migrations?.pending ?? [];
  const migrate = deps.migrate ?? runPrismaMigrateDeploy;
  const migrateResult = migrate({
    cwd,
    env,
    databaseUrl,
    directUrl,
  });
  const migrateError = migrateResult.ok
    ? null
    : sanitizeError(
        tailText(
          migrateResult.stderr ||
            migrateResult.stdout ||
            migrateResult.error ||
            "prisma migrate deploy falló",
        ),
        env,
      );
  report.migrations = {
    ok: migrateResult.ok,
    pendingBefore,
    applied: migrateResult.ok ? pendingBefore : [],
    durationMs: migrateResult.durationMs,
    ...(migrateError ? { error: migrateError } : {}),
  };
  if (!migrateResult.ok) {
    const reason = migrateError ?? "migrations_failed";
    errors.push({ code: "migrations_failed", message: reason });
    report.rollback = {
      instructions: buildRollbackInstructions({
        backupPath: backup.report.backup.path,
        reason,
        failedStep: "migrate",
        previousVersion,
        changesApplied: pendingBefore.length > 0,
      }),
    };
    return finish();
  }
  if (pendingBefore.length > 0) actions.push("migrations_applied");

  if (args.skipBuild) {
    report.build = { ok: true, skipped: true };
  } else {
    const build = deps.build ?? runBuild;
    const buildResult = build({ cwd, env });
    const buildError = buildResult.ok
      ? null
      : sanitizeError(
          tailText(
            buildResult.stderr ||
              buildResult.stdout ||
              buildResult.error ||
              "pnpm build falló",
          ),
          env,
        );
    report.build = {
      ok: buildResult.ok,
      skipped: false,
      durationMs: buildResult.durationMs,
      ...(buildError ? { error: buildError } : {}),
    };
    if (!buildResult.ok) {
      const reason = buildError ?? "build_failed";
      errors.push({ code: "build_failed", message: reason });
      report.rollback = {
        instructions: buildRollbackInstructions({
          backupPath: backup.report.backup.path,
          reason,
          failedStep: "build",
          previousVersion,
          changesApplied: true,
        }),
      };
      return finish();
    }
    actions.push("build_completed");
  }

  const smokeUrl = args.smokeUrl ?? env.OPS_SMOKE_URL?.trim() ?? null;
  const smoke = deps.smoke ?? ((input) => defaultSmoke({ ...input, fetchImpl: deps.fetchImpl }));
  const smokeResult = await smoke({
    env,
    cwd,
    smokeUrl,
    databaseUrl,
    directUrl,
  });
  report.smoke = smokeResult;
  if (!smokeResult.ok) {
    const reason = smokeResult.http.skipped
      ? "smoke de base de datos fallido"
      : "smoke HTTP/BD fallido";
    errors.push({ code: "smoke_failed", message: reason });
    report.rollback = {
      instructions: buildRollbackInstructions({
        backupPath: backup.report.backup.path,
        reason,
        failedStep: "smoke",
        previousVersion,
        changesApplied: true,
      }),
    };
    return finish();
  }
  if (smokeResult.http.skipped) warnings.push("smoke_http_skipped");
  actions.push("smoke_passed");

  report.ok = true;
  report.finishedAt = new Date().toISOString();
  return { report, exitCode: 0 };
}
