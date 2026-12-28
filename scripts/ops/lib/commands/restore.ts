import { existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { parseRestoreArgs } from "../args";
import {
  authenticateEncryptedBackupFile,
  buildPgRestoreArgs,
  databaseNameFromUrl,
  decryptFileWithPassphrase,
  evaluatePgToolServerAlignment,
  isEncryptedBackupFile,
  pgConnectionArg,
  pgToolBinary,
  probePgTool,
  restoreProcessSucceeded,
  validateBackupEncryptionKey,
  validateRestoreConfirmation,
  verifyBackupChecksum,
  type PgToolProbe,
} from "../backup";
import { checkDatabaseConnection, runMigrationVerification } from "../checks";
import type { CommandResult } from "../command";
import type { EnvRecord } from "../env";
import {
  createPgClient,
  isSafeDatabaseIdentifier,
  pgErrorCode,
  pgErrorMessage,
  quoteIdentifier,
  withPgClient,
} from "../pg";
import {
  runPrivacyRestoreApply,
  runPrismaMigrateDeploy,
  runCommand,
  tailText,
} from "../process";
import { sanitizeError } from "../report";

export interface RestoreDeps {
  probePgTool?: (binary: string) => PgToolProbe;
  getServerVersion?: (targetUrl: string) => Promise<string | null>;
  ensureTargetDatabase?: typeof ensureTargetDatabase;
  decryptFile?: (
    inputPath: string,
    outputPath: string,
    passphrase: string,
  ) => Promise<void>;
  authenticateEncryptedBackup?: (
    inputPath: string,
    passphrase: string,
  ) => Promise<void>;
}

interface ServerVersionProbe {
  ok: boolean;
  version: string | null;
  errorCode: string | null;
}

async function probeServerVersion(url: string): Promise<ServerVersionProbe> {
  try {
    return await withPgClient(url, async (client) => {
      const check = await checkDatabaseConnection(client);
      if (!check.ok) {
        return { ok: false, version: null, errorCode: check.errorCode };
      }
      return { ok: true, version: check.serverVersion, errorCode: null };
    });
  } catch (error) {
    return { ok: false, version: null, errorCode: pgErrorCode(error) };
  }
}

async function queryServerVersion(targetUrl: string): Promise<string | null> {
  const targetProbe = await probeServerVersion(targetUrl);
  if (targetProbe.ok) return targetProbe.version;
  if (targetProbe.errorCode !== "3D000") {
    throw new Error("No se pudo consultar la versión del servidor PostgreSQL.");
  }
  // La base destino aún no existe: se consulta la versión del servidor a
  // través de una base de mantenimiento antes de crearla, para no crear la
  // base destino si pg_restore no está alineado.
  for (const pathname of ["/postgres", "/template1"]) {
    const maintenanceUrl = new URL(targetUrl);
    maintenanceUrl.pathname = pathname;
    const maintenanceProbe = await probeServerVersion(
      maintenanceUrl.toString(),
    );
    if (maintenanceProbe.ok) return maintenanceProbe.version;
  }
  throw new Error("No se pudo consultar la versión del servidor PostgreSQL.");
}

export interface RestoreOptions {
  env?: EnvRecord;
  argv?: readonly string[];
  cwd?: string;
  deps?: RestoreDeps;
}

interface RestoreError {
  code: string;
  message: string;
}

export async function ensureTargetDatabase(
  targetUrl: string,
  createDb: boolean,
): Promise<{
  ok: boolean;
  created: boolean;
  existing: boolean;
  error: RestoreError | null;
}> {
  const probe = createPgClient(targetUrl, 5_000);
  try {
    await probe.connect();
    await probe.end().catch(() => undefined);
    return { ok: true, created: false, existing: true, error: null };
  } catch (error) {
    await probe.end().catch(() => undefined);
    if (pgErrorCode(error) !== "3D000") {
      return {
        ok: false,
        created: false,
        existing: false,
        error: {
          code: "target_connect_failed",
          message: sanitizeError(pgErrorMessage(error), {}),
        },
      };
    }
  }

  if (!createDb) {
    return {
      ok: false,
      created: false,
      existing: false,
      error: {
        code: "target_database_missing",
        message:
          "La base de destino no existe; añade --create-db o créala antes de restaurar.",
      },
    };
  }

  const databaseName = databaseNameFromUrl(targetUrl);
  if (!databaseName || !isSafeDatabaseIdentifier(databaseName)) {
    return {
      ok: false,
      created: false,
      existing: false,
      error: {
        code: "unsafe_database_name",
        message:
          "El nombre de la base de destino no es seguro para crearla automáticamente.",
      },
    };
  }

  const maintenanceCandidates = ["/postgres", "/template1"].map((pathname) => {
    const url = new URL(targetUrl);
    url.pathname = pathname;
    return url.toString();
  });
  let lastError: unknown = null;
  for (const maintenanceUrl of maintenanceCandidates) {
    const admin = createPgClient(maintenanceUrl, 5_000);
    try {
      await admin.connect();
      try {
        await admin.query(
          `CREATE DATABASE ${quoteIdentifier(databaseName)}`,
        );
      } catch (error) {
        if (pgErrorCode(error) !== "42P04") throw error;
      } finally {
        await admin.end().catch(() => undefined);
      }
      return { ok: true, created: true, existing: false, error: null };
    } catch (error) {
      lastError = error;
      await admin.end().catch(() => undefined);
    }
  }
  return {
    ok: false,
    created: false,
    existing: false,
    error: {
      code: "target_database_create_failed",
      message: sanitizeError(
        lastError ? pgErrorMessage(lastError) : "No se pudo crear la base.",
        {},
      ),
    },
  };
}

export async function runRestoreCommand(
  options: RestoreOptions = {},
): Promise<CommandResult<Record<string, unknown>>> {
  const env = options.env ?? process.env;
  const cwd = options.cwd ?? process.cwd();
  const args = parseRestoreArgs(options.argv ?? []);
  const startedAt = new Date();
  const warnings: string[] = [];
  const errors: RestoreError[] = [];
  const steps: Record<string, unknown> = {};

  const report: Record<string, unknown> = {
    ok: false,
    command: "ops:restore",
    dryRun: args.dryRun,
    startedAt: startedAt.toISOString(),
    file: null,
    integrity: null,
    target: null,
    guard: null,
    steps,
    warnings,
    errors,
  };

  let tempDir: string | null = null;
  const finish = (): CommandResult<Record<string, unknown>> => {
    const ok = errors.length === 0;
    report.ok = ok;
    report.finishedAt = new Date().toISOString();
    if (tempDir) {
      try {
        rmSync(tempDir, { recursive: true, force: true });
      } catch {
        // Limpieza best-effort del descifrado temporal.
      }
      tempDir = null;
    }
    return { report, exitCode: ok ? 0 : 1 };
  };

  const targetUrl =
    args.targetUrl ?? env.RESTORE_DATABASE_URL?.trim() ?? null;
  if (!targetUrl) {
    errors.push({
      code: "missing_restore_target",
      message:
        "Define RESTORE_DATABASE_URL o --target-url con la base de destino (no se usa DATABASE_URL implícitamente).",
    });
    return finish();
  }

  const confirm = args.confirm ?? env.OPS_CONFIRM?.trim() ?? null;
  const guard = validateRestoreConfirmation({
    targetUrl,
    activeDatabaseUrl: env.DATABASE_URL?.trim() || null,
    directDatabaseUrl: env.DIRECT_URL?.trim() || null,
    yes: args.yes,
    confirm,
    replaceActive: args.replaceActive,
  });
  report.target = {
    database: guard.targetDatabase,
    connectionChecked: false,
    createDatabasePlanned: args.createDb && guard.targetDatabase !== null,
  };
  report.guard = {
    confirmed: args.yes && Boolean(confirm),
    replaceActive: args.replaceActive,
    sameAsActive: guard.sameAsActive,
    matchedActiveUrls: guard.matchedActiveUrls,
    errors: guard.errors,
  };

  const filePath = resolve(cwd, args.file);
  if (!existsSync(filePath)) {
    errors.push({
      code: "backup_file_missing",
      message: "No existe el archivo de backup indicado.",
    });
    return finish();
  }
  const fileStat = statSync(filePath);
  if (!fileStat.isFile() || fileStat.size === 0) {
    errors.push({
      code: "backup_file_invalid",
      message: "El archivo de backup está vacío o no es un archivo regular.",
    });
    return finish();
  }
  const encrypted = isEncryptedBackupFile(filePath);
  const fileReport: Record<string, unknown> = {
    path: filePath,
    bytes: fileStat.size,
    encrypted,
    format: "custom",
  };
  report.file = fileReport;

  const targetUrlErrorCodes = new Set([
    "target_url_invalid",
    "target_database_reserved",
  ]);
  if (!args.dryRun) {
    if (!guard.ok) {
      errors.push(...guard.errors);
      return finish();
    }
  } else {
    for (const error of guard.errors) {
      if (targetUrlErrorCodes.has(error.code)) errors.push(error);
      else warnings.push(error.code);
    }
    if (
      args.createDb &&
      guard.targetDatabase &&
      !isSafeDatabaseIdentifier(guard.targetDatabase)
    ) {
      errors.push({
        code: "unsafe_database_name",
        message:
          "El nombre de la base de destino no es seguro para crearla automáticamente.",
      });
    }
    if (errors.length > 0) return finish();
  }

  const checksum = await verifyBackupChecksum(filePath);
  report.integrity = {
    checksum: checksum.status,
    checksumPath: checksum.checksumPath,
    message: checksum.message,
    ...(checksum.expectedSha256
      ? { expectedSha256: checksum.expectedSha256 }
      : {}),
    ...(checksum.actualSha256 ? { actualSha256: checksum.actualSha256 } : {}),
  };
  if (checksum.status === "mismatch" || checksum.status === "malformed") {
    errors.push({
      code:
        checksum.status === "mismatch"
          ? "backup_checksum_mismatch"
          : "backup_checksum_invalid",
      message: checksum.message,
    });
    return finish();
  }
  if (checksum.status === "missing") {
    warnings.push("backup_checksum_missing");
  }

  const deps = options.deps ?? {};
  const probeTool = deps.probePgTool ?? probePgTool;
  const getServerVersion = deps.getServerVersion ?? queryServerVersion;
  const ensureTarget = deps.ensureTargetDatabase ?? ensureTargetDatabase;
  const decryptFile = deps.decryptFile ?? decryptFileWithPassphrase;
  const authenticateEncrypted =
    deps.authenticateEncryptedBackup ?? authenticateEncryptedBackupFile;

  let plaintextPath = filePath;
  if (encrypted) {
    const keyCheck = validateBackupEncryptionKey(env.BACKUP_ENCRYPTION_KEY);
    if (!keyCheck.ok || !keyCheck.key) {
      errors.push({
        code: "backup_encryption_key_required",
        message:
          "El backup está cifrado; define BACKUP_ENCRYPTION_KEY válido para descifrarlo.",
      });
      return finish();
    }
    if (args.dryRun) {
      try {
        await authenticateEncrypted(filePath, keyCheck.key);
      } catch (error) {
        errors.push({
          code: "backup_encryption_verification_failed",
          message: sanitizeError(error, env),
        });
        return finish();
      }
      fileReport.encryption = {
        headerValid: true,
        authenticated: true,
        plaintextPersisted: false,
      };
    } else {
      tempDir = mkdtempSync(join(tmpdir(), "booking-ops-restore-"));
      plaintextPath = join(tempDir, "backup.dump");
      try {
        await decryptFile(filePath, plaintextPath, keyCheck.key);
      } catch (error) {
        errors.push({
          code: "backup_decrypt_failed",
          message: sanitizeError(error, env),
        });
        return finish();
      }
      fileReport.encryption = {
        headerValid: true,
        authenticated: true,
      };
    }
  }

  const pgRestoreBinary = pgToolBinary("pg_restore", env);
  const restoreProbe = probeTool(pgRestoreBinary);
  if (!restoreProbe.ok) {
    errors.push({
      code: "pg_restore_unavailable",
      message: sanitizeError(
        `No se pudo ejecutar ${pgRestoreBinary}: ${restoreProbe.error ?? "error desconocido"}`,
        env,
      ),
    });
    return finish();
  }

  if (args.dryRun) {
    const planned: string[] = [];
    if (args.createDb) {
      planned.push(
        `CREATE DATABASE ${guard.targetDatabase ?? "<destino>"} si no existe (no ejecutado en dry-run)`,
      );
    }
    planned.push("pg_restore --clean --if-exists --single-transaction");
    if (!args.skipMigrate) planned.push("prisma migrate deploy");
    if (!args.skipPrivacyReapply) planned.push("privacy-restore --apply");
    if (!args.skipVerify) planned.push("verifyMigrationData");
    steps.planned = planned;
    steps.restore = { ok: true, skipped: true, dryRun: true };
    report.dryRunNotes = [
      "No se crea la base destino ni se ejecuta CREATE DATABASE.",
      "No se conecta a PostgreSQL ni se ejecuta pg_restore.",
      encrypted
        ? "El backup cifrado se valida por cabecera BCBK1 y autenticación GCM sin escribir texto plano en disco."
        : "El backup no se restaura; solo se valida existencia, checksum (si existe), cabecera de cifrado si aplica y disponibilidad de pg_restore.",
    ];
    return finish();
  }

  let connection: { arg: string; pgEnv: Record<string, string> };
  try {
    connection = pgConnectionArg(targetUrl);
  } catch (error) {
    errors.push({
      code: "target_url_invalid",
      message: sanitizeError(error, env),
    });
    return finish();
  }

  // La comprobación de versión va antes de crear la base destino: si el
  // cliente no está alineado, no se crea una base que luego no se restauraría.
  let serverVersion: string | null;
  try {
    serverVersion = await getServerVersion(targetUrl);
  } catch (error) {
    const message = sanitizeError(pgErrorMessage(error), env);
    steps.version = { ok: false, code: "pg_version_check_failed", error: message };
    errors.push({ code: "pg_version_check_failed", message });
    return finish();
  }
  const alignment = evaluatePgToolServerAlignment({
    tool: "pg_restore",
    toolVersion: restoreProbe.version,
    serverVersion,
  });
  steps.version = {
    ok: alignment.ok,
    pgRestore: restoreProbe.version,
    serverVersion,
    toolMajor: alignment.toolMajor,
    serverMajor: alignment.serverMajor,
    ...(alignment.code ? { code: alignment.code } : {}),
  };
  if (!alignment.ok) {
    const code =
      alignment.code ??
      (alignment.toolMajor === null || alignment.serverMajor === null
        ? "pg_version_check_failed"
        : "pg_client_server_mismatch");
    const message = sanitizeError(
      alignment.message ??
        (code === "pg_version_check_failed"
          ? "No se pudo verificar la versión de pg_restore o del servidor PostgreSQL."
          : "pg_restore no está alineado con la versión mayor del servidor PostgreSQL."),
      env,
    );
    steps.restore = { ok: false, code, error: message };
    errors.push({ code, message });
    return finish();
  }

  const targetState = await ensureTarget(targetUrl, args.createDb);
  if (!targetState.ok) {
    if (targetState.error) errors.push(targetState.error);
    return finish();
  }
  report.target = {
    database: guard.targetDatabase,
    connectionChecked: true,
    existing: targetState.existing,
    created: targetState.created,
  };
  if (targetState.created) warnings.push("target_database_created");

  const pgRestoreArgs = buildPgRestoreArgs({
    dbnameArg: connection.arg,
    file: plaintextPath,
  });
  const singleTransaction = pgRestoreArgs.includes("--single-transaction");
  const restoreResult = runCommand(pgRestoreBinary, pgRestoreArgs, {
    cwd,
    env: connection.pgEnv,
    timeoutMs: 1_800_000,
    maxBuffer: 30 * 1024 * 1024,
  });
  if (restoreResult.error) {
    steps.restore = {
      ok: false,
      error: sanitizeError(restoreResult.error, env),
    };
    errors.push({
      code: "restore_failed",
      message: sanitizeError(restoreResult.error, env),
    });
    return finish();
  }
  const restoreEvaluation = restoreProcessSucceeded({
    status: restoreResult.status,
    stderr: restoreResult.stderr,
    singleTransaction,
  });
  if (!restoreEvaluation.ok) {
    const code = restoreEvaluation.code ?? "restore_failed";
    const stderrTail = tailText(
      restoreResult.stderr || restoreResult.stdout || "",
      20,
      1500,
    );
    const message = sanitizeError(
      code === "pg_client_server_mismatch"
        ? `pg_restore no completó la transacción (posible incompatibilidad cliente/servidor; con --single-transaction se revirtió toda la carga): ${stderrTail || "error de transaction_timeout"}`
        : stderrTail || "pg_restore falló",
      env,
    );
    steps.restore = { ok: false, code, error: message };
    errors.push({ code, message });
    return finish();
  }
  steps.restore = {
    ok: true,
    durationMs: restoreResult.durationMs,
    singleTransaction,
    toleratedErrors: restoreEvaluation.summary.benignLines.length,
  };

  if (args.skipMigrate) {
    steps.migrate = { ok: true, skipped: true };
  } else {
    const migrate = runPrismaMigrateDeploy({
      cwd,
      env,
      databaseUrl: targetUrl,
      directUrl: targetUrl,
    });
    if (!migrate.ok) {
      const message = sanitizeError(
        tailText(migrate.stderr || migrate.stdout || migrate.error || "prisma migrate deploy falló"),
        env,
      );
      steps.migrate = { ok: false, durationMs: migrate.durationMs, error: message };
      errors.push({ code: "migrations_failed", message });
      return finish();
    }
    steps.migrate = { ok: true, skipped: false, durationMs: migrate.durationMs };
  }

  if (args.skipPrivacyReapply) {
    steps.privacy = { ok: true, skipped: true, mode: "apply" };
  } else {
    const privacy = runPrivacyRestoreApply({ cwd, env, targetUrl });
    const parsedReport = privacy.report;
    const privacyOk = privacy.result.ok && parsedReport !== null;
    const errorMessage = !privacy.result.ok
      ? sanitizeError(
          tailText(
            privacy.result.stderr ||
              privacy.result.stdout ||
              privacy.result.error ||
              "privacy-restore --apply falló",
          ),
          env,
        )
      : privacy.parseError
        ? sanitizeError(privacy.parseError, env)
        : null;
    steps.privacy = {
      ok: privacyOk,
      skipped: false,
      mode: "apply",
      exitCode: privacy.result.status,
      durationMs: privacy.result.durationMs,
      report: parsedReport,
      ...(errorMessage ? { error: errorMessage } : {}),
    };
    if (!privacyOk) {
      errors.push({
        code: "privacy_reapply_failed",
        message:
          errorMessage ??
          "La reaplicación de anonimizaciones no terminó correctamente.",
      });
    }
  }

  if (args.skipVerify) {
    steps.verify = { ok: true, skipped: true };
  } else {
    try {
      const verification = await withPgClient(targetUrl, async (client) =>
        runMigrationVerification(client),
      );
      steps.verify = { ...verification, skipped: false };
      if (!verification.ok) {
        errors.push({
          code: "db_verify_failed",
          message: "La verificación de integridad tras el restore falló.",
        });
      }
    } catch (error) {
      const message = sanitizeError(pgErrorMessage(error), env);
      steps.verify = { ok: false, skipped: false, error: message };
      errors.push({ code: "db_verify_failed", message });
    }
  }

  return finish();
}
