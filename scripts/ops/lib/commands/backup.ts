import { createReadStream, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, statSync, chmodSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";

import { parseBackupArgs } from "../args";
import {
  backupFileName,
  buildPgDumpArgs,
  computeSha256,
  encryptFileWithPassphrase,
  formatBackupTimestamp,
  PG_DUMP_TIMEOUT_MS,
  PG_RESTORE_LIST_TIMEOUT_MS,
  pgConnectionArg,
  pgToolBinary,
  probePgTool,
  validateBackupEncryptionKey,
  writeSha256File,
} from "../backup";
import type { CommandResult } from "../command";
import { validateDatabaseEnv, type EnvRecord } from "../env";
import { runCommand, tailText } from "../process";
import { sanitizeError } from "../report";

export interface BackupOptions {
  env?: EnvRecord;
  argv?: readonly string[];
  cwd?: string;
  now?: Date;
  stdoutStream?: NodeJS.WritableStream;
}

export interface BackupRuntime {
  path: string | null;
  fileName: string | null;
  format: "custom";
  encrypted: boolean;
  bytes: number;
  sha256: string;
  checksumPath: string | null;
  createdAt: string;
  durationMs: number;
  listVerified: boolean;
  restoreTested: false;
  stdout: boolean;
}

export interface BackupReport {
  ok: boolean;
  command: "ops:backup";
  backup: BackupRuntime | null;
  warnings: string[];
  errors: Array<{ code: string; message: string }>;
  startedAt: string;
  finishedAt: string;
}

export async function runBackupCommand(
  options: BackupOptions = {},
): Promise<CommandResult<BackupReport>> {
  const env = options.env ?? process.env;
  const cwd = options.cwd ?? process.cwd();
  const args = parseBackupArgs(options.argv ?? []);
  const startedAt = new Date();
  const warnings: string[] = [];
  const errors: BackupReport["errors"] = [];
  const report: BackupReport = {
    ok: false,
    command: "ops:backup",
    backup: null,
    warnings,
    errors,
    startedAt: startedAt.toISOString(),
    finishedAt: startedAt.toISOString(),
  };
  const finish = (): CommandResult<BackupReport> => {
    report.ok = errors.length === 0;
    report.finishedAt = new Date().toISOString();
    return {
      report,
      exitCode: report.ok ? 0 : 1,
      ...(args.stdout ? { streamed: true } : {}),
    };
  };

  const dbEnv = validateDatabaseEnv(env);
  for (const issue of dbEnv.warnings) warnings.push(issue.code);
  for (const issue of dbEnv.errors) {
    errors.push({ code: issue.code, message: issue.message });
  }
  if (!dbEnv.ok || !dbEnv.databaseUrl || !dbEnv.directUrl) return finish();
  const databaseUrl = dbEnv.directUrl;

  const keyCheck = validateBackupEncryptionKey(env.BACKUP_ENCRYPTION_KEY);
  if (!keyCheck.ok) {
    errors.push({
      code: "backup_encryption_key_invalid",
      message: keyCheck.error ?? "BACKUP_ENCRYPTION_KEY no válida.",
    });
    return finish();
  }
  const encryptionKey = keyCheck.key;

  let connection: { arg: string; pgEnv: Record<string, string> };
  try {
    connection = pgConnectionArg(databaseUrl);
  } catch (error) {
    errors.push({
      code: "database_url_invalid",
      message: sanitizeError(error, env),
    });
    return finish();
  }

  const pgDumpBinary = pgToolBinary("pg_dump", env);
  const dumpProbe = probePgTool(pgDumpBinary);
  if (!dumpProbe.ok) {
    errors.push({
      code: "pg_dump_unavailable",
      message: sanitizeError(
        `No se pudo ejecutar ${pgDumpBinary}: ${dumpProbe.error ?? "error desconocido"}`,
        env,
      ),
    });
    return finish();
  }

  const pgRestoreBinary = pgToolBinary("pg_restore", env);
  const restoreProbe = probePgTool(pgRestoreBinary);
  let listVerified = false;

  const now = options.now ?? new Date();
  const timestamp = formatBackupTimestamp(now);
  const encrypted = Boolean(encryptionKey);
  let finalPath: string | null = null;
  let workDir: string | null = null;
  let partialPath: string | null = null;
  let temporaryPaths: string[] = [];

  if (args.stdout) {
    workDir = mkdtempSync(join(tmpdir(), "booking-ops-backup-"));
    partialPath = join(workDir, "backup.dump");
  } else {
    if (args.file) {
      const requested = isAbsolute(args.file)
        ? args.file
        : resolve(cwd, args.file);
      finalPath =
        encrypted && !requested.endsWith(".enc")
          ? `${requested}.enc`
          : requested;
    } else {
      const backupDir = resolve(
        cwd,
        args.backupDir ?? env.BACKUP_DIR?.trim() ?? "backups",
      );
      finalPath = join(backupDir, backupFileName(timestamp, encrypted));
    }
    if (existsSync(finalPath)) {
      errors.push({
        code: "backup_file_exists",
        message: `El archivo de backup ya existe: ${finalPath}`,
      });
      return finish();
    }
    mkdirSync(dirname(finalPath), { recursive: true, mode: 0o700 });
    partialPath = `${finalPath}.partial-${randomUUID()}`;
  }

  const cleanup = () => {
    for (const path of temporaryPaths) {
      try {
        rmSync(path, { force: true, recursive: true });
      } catch {
        // Limpieza best-effort de temporales.
      }
    }
    if (partialPath) {
      try {
        rmSync(partialPath, { force: true });
      } catch {
        // Limpieza best-effort.
      }
    }
  };

  try {
    const dumpResult = runCommand(
      pgDumpBinary,
      buildPgDumpArgs({ dbnameArg: connection.arg, file: partialPath }),
      {
        cwd,
        env: connection.pgEnv,
        timeoutMs: PG_DUMP_TIMEOUT_MS,
        maxBuffer: 5 * 1024 * 1024,
      },
    );
    if (!dumpResult.ok) {
      errors.push({
        code: "pg_dump_failed",
        message: sanitizeError(
          tailText(dumpResult.stderr || dumpResult.stdout || dumpResult.error || "pg_dump falló"),
          env,
        ),
      });
      return finish();
    }

    if (!existsSync(partialPath) || statSync(partialPath).size === 0) {
      errors.push({
        code: "backup_empty",
        message: "pg_dump no generó un archivo con contenido.",
      });
      return finish();
    }

    if (restoreProbe.ok) {
      const listResult = runCommand(
        pgRestoreBinary,
        ["--list", partialPath],
        { cwd, timeoutMs: PG_RESTORE_LIST_TIMEOUT_MS, maxBuffer: 5 * 1024 * 1024 },
      );
      if (!listResult.ok) {
        errors.push({
          code: "backup_list_verification_failed",
          message: sanitizeError(
            tailText(
              listResult.stderr || listResult.stdout || listResult.error || "pg_restore --list falló",
            ),
            env,
          ),
        });
        return finish();
      }
      listVerified = true;
    } else {
      warnings.push("pg_restore_unavailable_for_list_verification");
    }

    let streamSourcePath: string;
    if (encryptionKey) {
      const encryptedTarget = args.stdout
        ? join(workDir!, "backup.dump.enc")
        : finalPath!;
      await encryptFileWithPassphrase(
        partialPath,
        encryptedTarget,
        encryptionKey,
      );
      temporaryPaths.push(encryptedTarget);
      if (!args.stdout) {
        rmSync(partialPath, { force: true });
        partialPath = null;
        temporaryPaths = [];
      }
      streamSourcePath = encryptedTarget;
    } else if (args.stdout) {
      streamSourcePath = partialPath;
    } else {
      renameSync(partialPath, finalPath!);
      partialPath = null;
      chmodSync(finalPath!, 0o600);
      streamSourcePath = finalPath!;
    }

    let sha256: string;
    let checksumPath: string | null = null;
    if (!args.stdout && finalPath) {
      const checksum = await writeSha256File(finalPath);
      sha256 = checksum.sha256;
      checksumPath = checksum.checksumPath;
      temporaryPaths = [];
    } else {
      sha256 = await computeSha256(streamSourcePath);
      const output = options.stdoutStream ?? process.stdout;
      await pipeline(createReadStream(streamSourcePath), output);
    }

    const bytes = statSync(
      !args.stdout && finalPath ? finalPath : streamSourcePath,
    ).size;

    report.backup = {
      path: args.stdout ? null : finalPath,
      fileName: args.stdout
        ? `stdout.${encrypted ? "dump.enc" : "dump"}`
        : finalPath
          ? finalPath.split("/").at(-1) ?? null
          : null,
      format: "custom",
      encrypted,
      bytes,
      sha256,
      checksumPath,
      createdAt: now.toISOString(),
      durationMs: Date.now() - startedAt.getTime(),
      listVerified,
      restoreTested: false,
      stdout: args.stdout,
    };
  } catch (error) {
    errors.push({
      code: "backup_failed",
      message: sanitizeError(error, env),
    });
  } finally {
    cleanup();
    if (workDir) {
      try {
        rmSync(workDir, { recursive: true, force: true });
      } catch {
        // Limpieza best-effort.
      }
    }
  }

  return finish();
}
