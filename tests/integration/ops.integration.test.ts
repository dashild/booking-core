import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Writable } from "node:stream";
import { after, test } from "node:test";

import { config } from "dotenv";
import { NextRequest } from "next/server";
// @ts-expect-error pg no incluye declaraciones de tipos en este proyecto.
import { Client } from "pg";

import { probePgTool } from "../../scripts/ops/lib/backup";
import { runBackupCommand } from "../../scripts/ops/lib/commands/backup";
import { runBootstrap } from "../../scripts/ops/lib/commands/bootstrap";
import { runDoctorCommand } from "../../scripts/ops/lib/commands/doctor";
import { runHealthCommand } from "../../scripts/ops/lib/commands/health";
import { runRestoreCommand } from "../../scripts/ops/lib/commands/restore";
import { runUpgradeCommand } from "../../scripts/ops/lib/commands/upgrade";
import { runVersionCommand } from "../../scripts/ops/lib/commands/version";
import type { EnvRecord } from "../../scripts/ops/lib/report";

// Base aislada derivada de .env.development.local (no toca booking_core_testing).
config({ path: ".env.development.local", quiet: true });
const sourceUrl = process.env.DATABASE_URL;
if (!sourceUrl) {
  throw new Error("Falta DATABASE_URL en .env.development.local.");
}

const TARGET_DB = "booking_core_testing_ops2";
const RESTORE_DB = "booking_core_testing_ops2_restore";
const targetUrl = (() => {
  const url = new URL(sourceUrl);
  url.pathname = `/${TARGET_DB}`;
  return url.toString();
})();
const restoreUrl = (() => {
  const url = new URL(sourceUrl);
  url.pathname = `/${RESTORE_DB}`;
  return url.toString();
})();

// El route handler usa el singleton prisma, que lee DATABASE_URL en su primera query.
process.env.DATABASE_URL = targetUrl;
process.env.DIRECT_URL = targetUrl;

const backupDir = mkdtempSync(join(tmpdir(), "booking-ops-it-"));
const testSecret =
  process.env.BETTER_AUTH_SECRET &&
  process.env.BETTER_AUTH_SECRET.length >= 32
    ? process.env.BETTER_AUTH_SECRET
    : "ops-integration-secret-1234567890abcdef";
const ownerPassword = "Ops-Integration-Owner-2026";
const healthToken = "ops-health-token-integration-123456";

function pickPgBinary(
  kind: "pg_dump" | "pg_restore",
  envValue: string | undefined,
): string | null {
  const candidates = [
    envValue,
    kind === "pg_dump" ? "/usr/bin/pg_dump" : "/usr/bin/pg_restore",
    kind,
  ].filter((value): value is string => typeof value === "string" && value.length > 0);
  for (const candidate of candidates) {
    if (probePgTool(candidate).ok) return candidate;
  }
  return null;
}

const pgDumpBin = pickPgBinary("pg_dump", process.env.PG_DUMP_BIN);
const pgRestoreBin = pickPgBinary("pg_restore", process.env.PG_RESTORE_BIN);

const opsEnv: EnvRecord = {
  ...process.env,
  DATABASE_URL: targetUrl,
  DIRECT_URL: targetUrl,
  BETTER_AUTH_SECRET: testSecret,
  BETTER_AUTH_URL: "http://127.0.0.1:3000",
  NODE_ENV: "test",
  EMAIL_OUTBOX: join(backupDir, "mail"),
  SCHEDULER_MODE: "external",
  SCHEDULER_SECRET: "ops-scheduler-secret-integration-123456",
  RETENTION_SCHEDULER_MODE: "dry_run",
  OWNER_NAME: "Owner Ops Test",
  OWNER_EMAIL: "owner-ops@example.test",
  OWNER_PASSWORD: ownerPassword,
  TEMPLATE_SLUG: "norte-barberia",
  OPS_HEALTH_TOKEN: healthToken,
  BACKUP_DIR: backupDir,
  ...(pgDumpBin ? { PG_DUMP_BIN: pgDumpBin } : {}),
  ...(pgRestoreBin ? { PG_RESTORE_BIN: pgRestoreBin } : {}),
};

async function adminQuery(sql: string): Promise<void> {
  const maintenance = new URL(sourceUrl!);
  maintenance.pathname = "/postgres";
  let admin: InstanceType<typeof Client>;
  try {
    admin = new Client({ connectionString: maintenance.toString() });
    await admin.connect();
  } catch {
    admin = new Client({ connectionString: sourceUrl! });
    await admin.connect();
  }
  try {
    await admin.query(sql);
  } finally {
    await admin.end();
  }
}

async function dropDatabase(name: string): Promise<void> {
  await adminQuery(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
}

async function createDatabase(name: string): Promise<void> {
  await adminQuery(`CREATE DATABASE "${name}"`);
}

async function queryRows(
  connectionString: string,
  sql: string,
  params: unknown[] = [],
): Promise<Array<Record<string, unknown>>> {
  const client = new Client({ connectionString });
  await client.connect();
  try {
    const result = await client.query(sql, params);
    return result.rows as Array<Record<string, unknown>>;
  } finally {
    await client.end();
  }
}

interface BaseState {
  firstBootstrap: Awaited<ReturnType<typeof runBootstrap>>;
}

let basePromise: Promise<BaseState> | null = null;

function ensureBase(): Promise<BaseState> {
  if (!basePromise) {
    basePromise = (async () => {
      await dropDatabase(TARGET_DB);
      await dropDatabase(RESTORE_DB);
      await createDatabase(TARGET_DB);
      const firstBootstrap = await runBootstrap({
        env: opsEnv,
        argv: [],
        cwd: process.cwd(),
      });
      assert.equal(
        firstBootstrap.exitCode,
        0,
        JSON.stringify(firstBootstrap.report, null, 2),
      );
      // Configura BusinessSettings para validar la plantilla en doctor/upgrade.
      await queryRows(
        targetUrl,
        `INSERT INTO "BusinessSettings" ("id", "name", "templateSlug", "updatedAt")
         VALUES (1, 'Ops integration', $1, NOW())
         ON CONFLICT ("id") DO UPDATE SET "templateSlug" = EXCLUDED."templateSlug"`,
        ["norte-barberia"],
      );
      return { firstBootstrap };
    })();
  }
  return basePromise;
}

after(async () => {
  try {
    await dropDatabase(RESTORE_DB);
    await dropDatabase(TARGET_DB);
  } finally {
    rmSync(backupDir, { recursive: true, force: true });
    try {
      const { prisma } = await import("../../src/lib/prisma");
      await prisma.$disconnect();
    } catch {
      // La conexión puede no haberse inicializado.
    }
  }
});

test("BC-OPS-01: bootstrap valida entorno, migra, verifica, crea owner y es idempotente sin secretos", async () => {
  const { firstBootstrap } = await ensureBase();
  const firstReport = firstBootstrap.report as {
    ok: boolean;
    actions: string[];
    errors: string[];
    warnings: string[];
    verification: { ok: boolean; issues: string[] };
    owner: { status: string };
    migrations: { ok: boolean; applied: string[] };
    template: { configured: boolean; valid: boolean };
  };
  assert.equal(firstReport.ok, true);
  assert.ok(firstReport.actions.includes("migrations_applied"));
  assert.ok(firstReport.actions.includes("owner_created"));
  assert.equal(firstReport.verification.ok, true);
  assert.equal(firstReport.owner.status, "created");
  assert.ok(firstReport.migrations.applied.length > 0);
  assert.equal(firstReport.template.configured, false);
  assert.ok(firstReport.warnings.includes("template_not_configured"));

  const firstJson = JSON.stringify(firstReport);
  assert.ok(!firstJson.includes(ownerPassword));
  assert.ok(!firstJson.includes(testSecret));
  assert.ok(!firstJson.includes(targetUrl));
  const sourcePassword = decodeURIComponent(new URL(sourceUrl!).password);
  if (sourcePassword.length >= 6) {
    assert.ok(!firstJson.includes(sourcePassword));
  }

  const secondBootstrap = await runBootstrap({
    env: opsEnv,
    argv: [],
    cwd: process.cwd(),
  });
  assert.equal(secondBootstrap.exitCode, 0);
  const secondReport = secondBootstrap.report as {
    ok: boolean;
    actions: string[];
    errors: string[];
    owner: { status: string };
    migrations: { applied: string[] };
    template: { configured: boolean; valid: boolean; envMatch: boolean };
  };
  assert.equal(secondReport.ok, true);
  assert.ok(!secondReport.actions.includes("owner_created"));
  assert.ok(!secondReport.actions.includes("migrations_applied"));
  assert.deepEqual(secondReport.migrations.applied, []);
  assert.equal(secondReport.owner.status, "exists");
  assert.equal(secondReport.template.configured, true);
  assert.equal(secondReport.template.valid, true);
  assert.equal(secondReport.template.envMatch, true);

  const bootstrapCount = await queryRows(
    targetUrl,
    `SELECT count(*)::int AS count FROM "User" WHERE role = 'owner'`,
  );
  assert.equal(Number(bootstrapCount[0]?.count), 1);
});

test("BC-OPS-01: doctor, version y health CLI sobre la base aislada", async () => {
  await ensureBase();

  const doctor = await runDoctorCommand({ env: opsEnv, argv: [] });
  assert.equal(doctor.exitCode, 0, JSON.stringify(doctor.report, null, 2));
  const doctorReport = doctor.report as {
    ok: boolean;
    checks: Array<{ id: string; status: string }>;
  };
  assert.equal(doctorReport.ok, true);
  const byId = new Map(
    doctorReport.checks.map((check) => [check.id, check.status]),
  );
  for (const id of [
    "node",
    "env_database",
    "env_better_auth_secret",
    "email",
    "scheduler",
    "database",
    "btree_gist",
    "migrations",
    "owner",
    "storage",
    "template",
  ]) {
    assert.equal(byId.get(id), "ok", `check ${id}`);
  }
  const doctorHuman = await runDoctorCommand({
    env: opsEnv,
    argv: ["--human"],
  });
  assert.equal(doctorHuman.exitCode, 0);
  assert.ok((doctorHuman.human ?? "").includes("[OK]"));
  assert.ok(!(doctorHuman.human ?? "").includes(testSecret));

  const version = await runVersionCommand({ env: opsEnv, argv: [] });
  assert.equal(version.exitCode, 0);
  const versionReport = version.report as {
    version: { app: string; dashild: { stackVersion: string | null } };
    schema: {
      localMigrations: number;
      appliedMigrations: number;
      latestLocal: string | null;
      latestApplied: string | null;
      pending: string[];
    };
    database: { available: boolean };
  };
  const packageJson = JSON.parse(
    readFileSync(join(process.cwd(), "package.json"), "utf8"),
  ) as { version: string };
  assert.equal(versionReport.version.app, packageJson.version);
  assert.ok(versionReport.version.dashild.stackVersion);
  assert.ok(versionReport.schema.localMigrations > 0);
  assert.equal(versionReport.schema.appliedMigrations, versionReport.schema.localMigrations);
  assert.equal(versionReport.schema.latestApplied, versionReport.schema.latestLocal);
  assert.deepEqual(versionReport.schema.pending, []);
  assert.equal(versionReport.database.available, true);

  const health = await runHealthCommand({ env: opsEnv, argv: [] });
  assert.equal(health.exitCode, 0, JSON.stringify(health.report, null, 2));
  const healthReport = health.report as {
    ok: boolean;
    status: string;
    checks: {
      database: { ok: boolean };
      outbox: { pending: number; deadLetter: number };
      scheduler: { mode: string; lastRunAt: string | null };
    };
  };
  assert.equal(healthReport.ok, true);
  assert.equal(healthReport.status, "ok");
  assert.equal(healthReport.checks.database.ok, true);
  assert.equal(healthReport.checks.outbox.pending, 0);
  assert.equal(healthReport.checks.outbox.deadLetter, 0);
  assert.equal(healthReport.checks.scheduler.mode, "external");
  assert.ok(!JSON.stringify(healthReport).includes(testSecret));
});

test("BC-OPS-01: /api/health responde 404 sin token o token incorrecto y 200 con Bearer sin PII", async () => {
  await ensureBase();
  process.env.OPS_HEALTH_TOKEN = healthToken;
  process.env.SCHEDULER_MODE = "external";
  const route = await import("../../src/app/api/health/route");

  const noToken = await route.GET(
    new NextRequest("http://localhost/api/health"),
  );
  assert.equal(noToken.status, 404);
  assert.match(noToken.headers.get("cache-control") ?? "", /no-store/);

  const wrongToken = await route.GET(
    new NextRequest("http://localhost/api/health", {
      headers: { Authorization: "Bearer wrong-token" },
    }),
  );
  assert.equal(wrongToken.status, 404);

  const okResponse = await route.GET(
    new NextRequest("http://localhost/api/health", {
      headers: { Authorization: `Bearer ${healthToken}` },
    }),
  );
  assert.equal(okResponse.status, 200);
  assert.match(okResponse.headers.get("cache-control") ?? "", /no-store/);
  const payload = (await okResponse.json()) as {
    ok: boolean;
    status: string;
    version: { app: string };
    checks: {
      database: { ok: boolean };
      migrations: { ok: boolean; latestApplied: string | null; appliedCount: number };
      outbox: { pending: number; deadLetter: number };
      scheduler: { mode: string; lastRunAt: string | null };
    };
  };
  assert.equal(payload.ok, true);
  assert.equal(payload.status, "ok");
  assert.ok(payload.version.app.length > 0);
  assert.equal(payload.checks.database.ok, true);
  assert.equal(payload.checks.migrations.ok, true);
  assert.ok((payload.checks.migrations.latestApplied ?? "").length > 0);
  assert.ok(payload.checks.migrations.appliedCount > 0);
  assert.equal(payload.checks.outbox.deadLetter, 0);
  assert.equal(payload.checks.scheduler.mode, "external");
  const bodyText = JSON.stringify(payload);
  assert.ok(!bodyText.includes(ownerPassword));
  assert.ok(!bodyText.includes(testSecret));
  assert.ok(!bodyText.includes("owner-ops@example.test"));

  delete process.env.OPS_HEALTH_TOKEN;
  const noConfig = await route.GET(
    new NextRequest("http://localhost/api/health", {
      headers: { Authorization: `Bearer ${healthToken}` },
    }),
  );
  assert.equal(noConfig.status, 404);
  process.env.OPS_HEALTH_TOKEN = healthToken;
});

test("BC-OPS-01: backup lógico custom y restore en base aislada con privacy reapply y verify", async (t) => {
  await ensureBase();
  if (!pgDumpBin || !pgRestoreBin) {
    const missing = await runBackupCommand({
      env: { ...opsEnv, PG_DUMP_BIN: "/nonexistent/pg_dump" },
      argv: [],
      cwd: process.cwd(),
    });
    assert.equal(missing.exitCode, 1);
    assert.ok(
      missing.report.errors.some((error) => error.code === "pg_dump_unavailable"),
    );
    t.skip("pg_dump/pg_restore no disponibles en este entorno; solo se probó el error de plan.");
    return;
  }

  const backup = await runBackupCommand({
    env: opsEnv,
    argv: [],
    cwd: process.cwd(),
  });
  assert.equal(
    backup.exitCode,
    0,
    JSON.stringify(backup.report, null, 2),
  );
  const backupReport = backup.report;
  assert.equal(backupReport.ok, true);
  assert.ok(backupReport.backup);
  const backupPath = backupReport.backup!.path;
  assert.ok(backupPath && existsSync(backupPath));
  assert.ok(backupPath.startsWith(backupDir));
  assert.equal(backupReport.backup!.listVerified, true);
  assert.equal(backupReport.backup!.restoreTested, false);
  assert.equal(backupReport.backup!.format, "custom");
  assert.ok(backupReport.backup!.bytes > 0);
  assert.ok(backupReport.backup!.checksumPath);
  assert.ok(existsSync(backupReport.backup!.checksumPath!));
  assert.ok(!JSON.stringify(backupReport).includes(targetUrl));
  assert.ok(!JSON.stringify(backupReport).includes(ownerPassword));

  // Backup a stdout: binario custom y resumen sin ruta de archivo.
  const chunks: Buffer[] = [];
  const sink = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      chunks.push(Buffer.from(chunk));
      callback();
    },
  });
  const stdoutBackup = await runBackupCommand({
    env: opsEnv,
    argv: ["--stdout"],
    cwd: process.cwd(),
    stdoutStream: sink,
  });
  assert.equal(
    stdoutBackup.exitCode,
    0,
    JSON.stringify(stdoutBackup.report, null, 2),
  );
  assert.equal(stdoutBackup.report.ok, true);
  assert.equal(stdoutBackup.report.backup?.path, null);
  assert.equal(stdoutBackup.report.backup?.stdout, true);
  const stdoutBytes = Buffer.concat(chunks);
  assert.equal(stdoutBytes.subarray(0, 5).toString("ascii"), "PGDMP");
  assert.equal(stdoutBytes.length, stdoutBackup.report.backup?.bytes);

  // M4: dry-run no crea la base de destino ni descifra/restaura nada.
  const dryRestore = await runRestoreCommand({
    env: { ...opsEnv, RESTORE_DATABASE_URL: restoreUrl },
    argv: ["--file", backupPath!, "--create-db", "--dry-run"],
    cwd: process.cwd(),
  });
  assert.equal(
    dryRestore.exitCode,
    0,
    JSON.stringify(dryRestore.report, null, 2),
  );
  const dryRestoreReport = dryRestore.report as {
    ok: boolean;
    dryRun: boolean;
    integrity: { checksum: string };
    steps: {
      planned: string[];
      restore: { skipped: boolean; dryRun: boolean };
    };
  };
  assert.equal(dryRestoreReport.ok, true);
  assert.equal(dryRestoreReport.dryRun, true);
  assert.equal(dryRestoreReport.integrity.checksum, "verified");
  assert.equal(dryRestoreReport.steps.restore.skipped, true);
  assert.ok(
    dryRestoreReport.steps.planned.some((step) =>
      step.includes("--single-transaction"),
    ),
  );
  const restoreDbAfterDryRun = await queryRows(
    sourceUrl!,
    "SELECT 1 FROM pg_database WHERE datname = $1",
    [RESTORE_DB],
  );
  assert.equal(
    restoreDbAfterDryRun.length,
    0,
    "dry-run no debe crear la base destino",
  );

  // Sin confirmación no se restaura ni se toca la base.
  const refused = await runRestoreCommand({
    env: { ...opsEnv, RESTORE_DATABASE_URL: restoreUrl },
    argv: ["--file", backupPath!],
    cwd: process.cwd(),
  });
  assert.equal(refused.exitCode, 1);
  assert.equal(refused.report.ok, false);
  assert.ok(
    (refused.report.errors as Array<{ code: string }>).some(
      (error) => error.code === "confirmation_flag_missing",
    ),
  );

  const restore = await runRestoreCommand({
    env: { ...opsEnv, RESTORE_DATABASE_URL: restoreUrl },
    argv: [
      "--file",
      backupPath!,
      "--yes",
      "--confirm",
      RESTORE_DB,
      "--create-db",
    ],
    cwd: process.cwd(),
  });
  assert.equal(
    restore.exitCode,
    0,
    JSON.stringify(restore.report, null, 2),
  );
  const restoreReport = restore.report as {
    ok: boolean;
    integrity: { checksum: string };
    target: { database: string };
    steps: {
      restore: { ok: boolean };
      migrate: { ok: boolean };
      privacy: { ok: boolean; report: { ok: boolean } | null };
      verify: { ok: boolean };
    };
  };
  assert.equal(restoreReport.ok, true);
  assert.equal(restoreReport.integrity.checksum, "verified");
  assert.equal(restoreReport.target.database, RESTORE_DB);
  assert.equal(restoreReport.steps.restore.ok, true);
  assert.equal(restoreReport.steps.migrate.ok, true);
  assert.equal(restoreReport.steps.privacy.ok, true);
  assert.equal(restoreReport.steps.privacy.report?.ok, true);
  assert.equal(restoreReport.steps.verify.ok, true);
  assert.ok(!JSON.stringify(restoreReport).includes(targetUrl));

  const restoredOwners = await queryRows(
    restoreUrl,
    `SELECT count(*)::int AS count FROM "User" WHERE role = 'owner'`,
  );
  assert.equal(Number(restoredOwners[0]?.count), 1);
  const restoredSettings = await queryRows(
    restoreUrl,
    `SELECT "templateSlug" FROM "BusinessSettings" WHERE id = 1`,
  );
  assert.equal(restoredSettings[0]?.templateSlug, "norte-barberia");

  // La base original sigue intacta.
  const targetOwners = await queryRows(
    targetUrl,
    `SELECT count(*)::int AS count FROM "User" WHERE role = 'owner'`,
  );
  assert.equal(Number(targetOwners[0]?.count), 1);
});

test("BC-OPS-01: upgrade dry-run no escribe y upgrade real con --skip-build respalda y pasa smoke", async (t) => {
  await ensureBase();
  if (!pgDumpBin || !pgRestoreBin) {
    t.skip("pg_dump/pg_restore no disponibles; upgrade requiere backup verificado.");
    return;
  }
  const upgradeBackupDir = join(backupDir, "upgrade");
  const upgradeEnv: EnvRecord = {
    ...opsEnv,
    BACKUP_DIR: upgradeBackupDir,
    OPS_SMOKE_URL: undefined,
  };

  const dryRun = await runUpgradeCommand({
    env: upgradeEnv,
    argv: ["--dry-run", "--skip-build"],
    cwd: process.cwd(),
  });
  assert.equal(dryRun.exitCode, 0, JSON.stringify(dryRun.report, null, 2));
  const dryReport = dryRun.report as {
    ok: boolean;
    dryRun: boolean;
    backup: unknown;
    rollback: unknown;
    plan: Array<{ id: string; skipped: boolean }>;
  };
  assert.equal(dryReport.ok, true);
  assert.equal(dryReport.dryRun, true);
  assert.equal(dryReport.backup, null);
  assert.equal(dryReport.rollback, null);
  assert.equal(dryReport.plan.find((step) => step.id === "backup")?.skipped, false);
  assert.equal(!existsSync(upgradeBackupDir) || readdirSync(upgradeBackupDir).length === 0, true);

  const upgrade = await runUpgradeCommand({
    env: upgradeEnv,
    argv: ["--skip-build"],
    cwd: process.cwd(),
  });
  assert.equal(upgrade.exitCode, 0, JSON.stringify(upgrade.report, null, 2));
  const upgradeReport = upgrade.report as {
    ok: boolean;
    backup: { backup: { path: string; listVerified: boolean } };
    migrations: { ok: boolean; applied: string[] };
    build: { ok: boolean; skipped: boolean };
    smoke: { ok: boolean; http: { skipped: boolean } };
    warnings: string[];
    rollback: unknown;
  };
  assert.equal(upgradeReport.ok, true);
  assert.ok(upgradeReport.backup.backup.path);
  assert.equal(upgradeReport.backup.backup.listVerified, true);
  assert.ok(existsSync(upgradeReport.backup.backup.path));
  assert.ok(upgradeReport.migrations.ok);
  assert.deepEqual(upgradeReport.migrations.applied, []);
  assert.equal(upgradeReport.build.skipped, true);
  assert.equal(upgradeReport.smoke.ok, true);
  assert.equal(upgradeReport.smoke.http.skipped, true);
  assert.ok(upgradeReport.warnings.includes("smoke_http_skipped"));
  assert.equal(upgradeReport.rollback, null);
  assert.ok(!JSON.stringify(upgradeReport).includes(targetUrl));
});
