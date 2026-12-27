import { parseVersionArgs } from "../args";
import { checkMigrations, listLocalMigrations } from "../checks";
import type { CommandResult } from "../command";
import { validateDatabaseEnv, type EnvRecord } from "../env";
import { readAppMeta } from "../meta";
import { pgErrorCode, withPgClient } from "../pg";

export interface VersionOptions {
  env?: EnvRecord;
  argv?: readonly string[];
  cwd?: string;
}

export async function runVersionCommand(
  options: VersionOptions = {},
): Promise<CommandResult<Record<string, unknown>>> {
  const env = options.env ?? process.env;
  const cwd = options.cwd ?? process.cwd();
  const args = parseVersionArgs(options.argv ?? []);
  const format = args.values.get("format");
  const human = args.flags.has("human") || format === "human";

  const meta = readAppMeta(cwd);
  const localMigrations = listLocalMigrations(cwd);
  const dbEnv = validateDatabaseEnv(env);

  let applied: {
    available: boolean;
    database: string | null;
    appliedCount: number | null;
    latestApplied: string | null;
    latestAppliedAt: string | null;
    pending: string[] | null;
    errorCode: string | null;
  } = {
    available: false,
    database: null,
    appliedCount: null,
    latestApplied: null,
    latestAppliedAt: null,
    pending: null,
    errorCode: null,
  };

  if (dbEnv.ok && dbEnv.directUrl) {
    try {
      await withPgClient(dbEnv.directUrl, async (client) => {
        const migrations = await checkMigrations(client, cwd);
        const identity = await client.query(
          `SELECT current_database() AS database`,
        );
        applied = {
          available: migrations.ok,
          database:
            typeof identity.rows[0]?.database === "string"
              ? (identity.rows[0].database as string)
              : null,
          appliedCount: migrations.appliedCount,
          latestApplied: migrations.latestApplied,
          latestAppliedAt: migrations.latestAppliedAt,
          pending: migrations.pending,
          errorCode: migrations.errorCode,
        };
      });
    } catch (error) {
      applied = {
        ...applied,
        available: false,
        errorCode: pgErrorCode(error),
      };
    }
  } else {
    applied.errorCode =
      dbEnv.errors[0]?.code ?? "database_url_missing";
  }

  const report: Record<string, unknown> = {
    ok: true,
    command: "ops:version",
    checkedAt: new Date().toISOString(),
    version: {
      app: meta.appVersion,
      dashild: meta.dashild,
      packages: meta.packages,
    },
    schema: {
      localMigrations: localMigrations.length,
      latestLocal: localMigrations.at(-1) ?? null,
      appliedMigrations: applied.appliedCount,
      latestApplied: applied.latestApplied,
      latestAppliedAt: applied.latestAppliedAt,
      pending: applied.pending,
    },
    database: {
      checked: dbEnv.ok,
      available: applied.available,
      database: applied.database,
      errorCode: applied.errorCode,
    },
  };

  if (!human) return { report, exitCode: 0 };

  const lines = [
    `Booking Core ${meta.appVersion}`,
    `Node ${process.versions.node}; Dashild ${meta.dashild?.stackVersion ?? "desconocido"}; plantilla ${meta.dashild?.templateName ?? "n/d"}`,
    `Next ${meta.packages.next ?? "?"}; Prisma ${meta.packages.prisma ?? "?"}; Better Auth ${meta.packages["better-auth"] ?? "?"}`,
    `Migraciones locales: ${localMigrations.length} (última: ${localMigrations.at(-1) ?? "n/d"})`,
    applied.available
      ? `Migraciones aplicadas: ${applied.appliedCount ?? "?"} (última: ${applied.latestApplied ?? "n/d"}${applied.latestAppliedAt ? `, ${applied.latestAppliedAt}` : ""}); pendientes: ${applied.pending?.length ?? 0}`
      : `Base de datos no consultada (${applied.errorCode ?? "sin DATABASE_URL"}).`,
  ];
  return { report, exitCode: 0, human: lines.join("\n") };
}
