import assert from "node:assert/strict";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createHash } from "node:crypto";

import {
  extractEnvFileArg,
  OpsArgError,
  parseBackupArgs,
  parseDoctorArgs,
  parseInventoryArgs,
  parseOpsArgs,
  parseRestoreArgs,
  parseUpgradeArgs,
} from "../../scripts/ops/lib/args";
import {
  authenticateEncryptedBackupFile,
  backupFileName,
  buildPgDumpArgs,
  buildPgRestoreArgs,
  computeSha256,
  databaseNameFromUrl,
  databasesEqual,
  decryptFileWithPassphrase,
  encryptFileWithPassphrase,
  evaluatePgToolServerAlignment,
  formatBackupTimestamp,
  isEncryptedBackupFile,
  parsePgMajorVersion,
  pgConnectionArg,
  pgToolBinary,
  probePgTool,
  restoreProcessSucceeded,
  summarizeRestoreStderr,
  validateBackupEncryptionKey,
  validateRestoreConfirmation,
  verifyBackupChecksum,
  writeSha256File,
} from "../../scripts/ops/lib/backup";
import { runBackupCommand } from "../../scripts/ops/lib/commands/backup";
import { runBootstrap } from "../../scripts/ops/lib/commands/bootstrap";
import { runDoctorCommand } from "../../scripts/ops/lib/commands/doctor";
import { runHealthCommand } from "../../scripts/ops/lib/commands/health";
import { runRestoreCommand } from "../../scripts/ops/lib/commands/restore";
import { runUpgradeCommand } from "../../scripts/ops/lib/commands/upgrade";
import { runVersionCommand } from "../../scripts/ops/lib/commands/version";
import {
  checkNodeVersion,
  findPlaceholderSecrets,
  isPlaceholderSecret,
  isValidTemplateSlug,
  MIN_OPS_HEALTH_TOKEN_LENGTH,
  resolveEmailConfigReport,
  resolveSchedulerConfigReport,
  validateAuthSecret,
  validateAuthUrl,
  validateDatabaseEnv,
  validateOpsHealthToken,
  validateTemplateEnv,
} from "../../scripts/ops/lib/env";
import {
  isSecretLikeKey,
  validateInventory,
} from "../../scripts/ops/lib/inventory";
import type { BackupReport } from "../../scripts/ops/lib/commands/backup";
import type { EnvRecord } from "../../scripts/ops/lib/report";
import {
  collectSecretValues,
  redactDeep,
  renderJson,
  sanitizeError,
} from "../../scripts/ops/lib/report";
import {
  buildRollbackInstructions,
  buildUpgradePlan,
} from "../../scripts/ops/lib/upgrade";

const baseEnv: EnvRecord = {
  DATABASE_URL: "postgresql://postgres:supersecret@127.0.0.1:5432/booking_core",
  DIRECT_URL: "postgresql://postgres:supersecret@127.0.0.1:5432/booking_core",
  BETTER_AUTH_SECRET: "0123456789abcdef0123456789abcdef0123456789ab",
  BETTER_AUTH_URL: "https://reservas.ejemplo.test",
  EMAIL_OUTBOX: ".local-mail",
  SCHEDULER_MODE: "external",
  SCHEDULER_SECRET: "scheduler-secret-for-tests-only-123456",
  NODE_ENV: "test",
};

test("ops env: placeholders conocidos y OPS_HEALTH_TOKEN", () => {
  assert.equal(isPlaceholderSecret("cambia_password"), true);
  assert.equal(isPlaceholderSecret("cambia_esta_password"), true);
  assert.equal(isPlaceholderSecret("postgresql://u:cambia_password@db/app"), true);
  assert.equal(isPlaceholderSecret("REPLACE_ME"), true);
  assert.equal(isPlaceholderSecret("cambia_por_un_token_aleatorio_largo"), true);
  assert.equal(isPlaceholderSecret("x".repeat(32)), false);
  assert.equal(isPlaceholderSecret("un-secreto-real-aleatorio-123"), false);

  const findings = findPlaceholderSecrets({
    BETTER_AUTH_SECRET: "cambia_por_un_secreto_aleatorio_de_32_o_mas_caracteres",
    DATABASE_URL:
      "postgresql://booking_cambia_usuario:cambia_password@db:5432/booking_core",
    OPS_HEALTH_TOKEN: "REPLACE_ME",
    SMTP_PASS: "cambia_password",
    FOO: "REPLACE_ME",
  });
  assert.deepEqual(
    findings.map((finding) => finding.key),
    ["BETTER_AUTH_SECRET", "DATABASE_URL", "OPS_HEALTH_TOKEN", "SMTP_PASS"],
  );
  assert.ok(typeof findings[0]?.message === "string");

  const missingToken = validateOpsHealthToken({});
  assert.equal(missingToken.configured, false);
  assert.equal(missingToken.ok, true);
  assert.ok(
    missingToken.issues.some((issue) => issue.code === "ops_health_token_missing"),
  );
  const shortToken = validateOpsHealthToken({ OPS_HEALTH_TOKEN: "short-token" });
  assert.equal(shortToken.configured, true);
  assert.equal(shortToken.ok, true);
  assert.ok(
    shortToken.issues.some((issue) => issue.code === "ops_health_token_short"),
  );
  const placeholderToken = validateOpsHealthToken({
    OPS_HEALTH_TOKEN: "cambia_por_un_token_aleatorio_largo",
  });
  assert.equal(placeholderToken.ok, false);
  assert.ok(
    placeholderToken.issues.some(
      (issue) => issue.code === "ops_health_token_placeholder",
    ),
  );
  const validToken = validateOpsHealthToken({
    OPS_HEALTH_TOKEN: "t".repeat(MIN_OPS_HEALTH_TOKEN_LENGTH),
  });
  assert.equal(validToken.ok, true);
  assert.deepEqual(validToken.issues, []);
});

test("ops env: Node, URLs PostgreSQL, secreto y URL de auth", () => {
  assert.equal(checkNodeVersion("22.23.5").ok, true);
  assert.equal(checkNodeVersion("20.11.0").ok, false);
  assert.equal(checkNodeVersion("22.0.0").major, 22);

  const missing = validateDatabaseEnv({});
  assert.equal(missing.ok, false);
  assert.ok(missing.errors.some((issue) => issue.code === "database_url_missing"));
  assert.equal(missing.databaseUrl, null);

  const invalid = validateDatabaseEnv({ DATABASE_URL: "mysql://host/db" });
  assert.equal(invalid.ok, false);
  assert.ok(invalid.errors.some((issue) => issue.code === "database_url_invalid"));

  const fallback = validateDatabaseEnv({
    DATABASE_URL: baseEnv.DATABASE_URL,
  });
  assert.equal(fallback.ok, true);
  assert.equal(fallback.directUrl, baseEnv.DATABASE_URL);
  assert.ok(fallback.warnings.some((issue) => issue.code === "direct_url_missing"));

  const both = validateDatabaseEnv({
    DATABASE_URL: baseEnv.DATABASE_URL,
    DIRECT_URL: baseEnv.DIRECT_URL,
  });
  assert.equal(both.ok, true);
  assert.equal(both.warnings.length, 0);
  assert.ok(!JSON.stringify({ errors: both.errors, warnings: both.warnings }).includes("supersecret"));

  assert.equal(validateAuthSecret({}).ok, false);
  assert.equal(validateAuthSecret({ BETTER_AUTH_SECRET: "short" }).ok, false);
  assert.equal(validateAuthSecret({ BETTER_AUTH_SECRET: "x".repeat(32) }).ok, true);
  const placeholderSecret = validateAuthSecret({
    BETTER_AUTH_SECRET: "cambia_por_un_secreto_aleatorio_de_32_o_mas_caracteres",
  });
  assert.equal(placeholderSecret.ok, false);
  assert.ok(
    placeholderSecret.issues.some(
      (issue) => issue.code === "better_auth_secret_placeholder",
    ),
  );
  const placeholderDb = validateDatabaseEnv({
    DATABASE_URL:
      "postgresql://booking_cambia_usuario:cambia_password@db:5432/booking_core?sslmode=disable",
    DIRECT_URL:
      "postgresql://booking_cambia_usuario:cambia_password@db:5432/booking_core?sslmode=disable",
  });
  assert.equal(placeholderDb.ok, false);
  assert.equal(placeholderDb.databaseUrl, null);
  assert.ok(
    placeholderDb.errors.some((issue) => issue.code === "database_url_placeholder"),
  );
  assert.ok(
    placeholderDb.errors.some((issue) => issue.code === "direct_url_placeholder"),
  );

  assert.equal(validateAuthUrl({ BETTER_AUTH_URL: "https://a.test" }).ok, true);
  assert.equal(validateAuthUrl({ BETTER_AUTH_URL: "not-a-url" }).ok, false);
  const insecure = validateAuthUrl({
    BETTER_AUTH_URL: "http://a.test",
    NODE_ENV: "production",
  });
  assert.equal(insecure.ok, true);
  assert.ok(
    insecure.issues.some(
      (issue) => issue.code === "better_auth_url_insecure_production",
    ),
  );
});

test("ops env: email, scheduler, retención y plantilla sin exponer secretos", () => {
  assert.equal(resolveEmailConfigReport({ DEMO_MODE: "true" }).provider, "demo");
  assert.equal(
    resolveEmailConfigReport({
      RESEND_API_KEY: "re_secret_value",
      EMAIL_FROM: "a@b.test",
    }).provider,
    "resend",
  );
  const missingFrom = resolveEmailConfigReport({ RESEND_API_KEY: "re_secret_value" });
  assert.equal(missingFrom.configured, false);
  assert.ok(
    missingFrom.issues.some((issue) => issue.code === "email_from_missing"),
  );
  assert.equal(
    resolveEmailConfigReport({ SMTP_HOST: "smtp.test", SMTP_FROM: "a@b.test" })
      .provider,
    "smtp",
  );
  const badSmtp = resolveEmailConfigReport({ SMTP_HOST: "smtp.test", SMTP_PORT: "nope" });
  assert.ok(badSmtp.issues.some((issue) => issue.code === "smtp_config_invalid"));
  assert.equal(
    resolveEmailConfigReport({ EMAIL_OUTBOX: ".local-mail", NODE_ENV: "development" })
      .provider,
    "outbox",
  );
  const none = resolveEmailConfigReport({});
  assert.equal(none.configured, false);
  assert.equal(none.provider, "none");
  const placeholderResend = resolveEmailConfigReport({
    RESEND_API_KEY: "cambia_por_api_key",
    EMAIL_FROM: "a@b.test",
  });
  assert.equal(placeholderResend.configured, false);
  assert.ok(
    placeholderResend.issues.some(
      (issue) => issue.code === "email_resend_key_placeholder",
    ),
  );
  const placeholderSmtp = resolveEmailConfigReport({
    SMTP_HOST: "smtp.test",
    SMTP_FROM: "a@b.test",
    SMTP_PASS: "cambia_password",
  });
  assert.equal(placeholderSmtp.configured, false);
  assert.ok(
    placeholderSmtp.issues.some(
      (issue) => issue.code === "email_smtp_pass_placeholder",
    ),
  );

  const defaultScheduler = resolveSchedulerConfigReport({});
  assert.equal(defaultScheduler.mode, "netlify");
  assert.equal(defaultScheduler.defaulted, true);
  const externalNoSecret = resolveSchedulerConfigReport({
    SCHEDULER_MODE: "external",
  });
  assert.ok(
    externalNoSecret.issues.some((issue) => issue.code === "scheduler_secret_missing"),
  );
  const invalidScheduler = resolveSchedulerConfigReport({
    SCHEDULER_MODE: "cron",
  });
  assert.equal(invalidScheduler.mode, "none");
  assert.ok(
    invalidScheduler.issues.some((issue) => issue.code === "scheduler_mode_invalid"),
  );
  const validExternal = resolveSchedulerConfigReport({
    SCHEDULER_MODE: "external",
    SCHEDULER_SECRET: "un-secreto-largo-123456",
  });
  assert.equal(validExternal.mode, "external");
  assert.equal(validExternal.secretConfigured, true);
  assert.equal(validExternal.issues.length, 0);
  const placeholderScheduler = resolveSchedulerConfigReport({
    SCHEDULER_MODE: "external",
    SCHEDULER_SECRET: "cambia_por_un_secreto_aleatorio_largo",
  });
  assert.ok(
    placeholderScheduler.issues.some(
      (issue) => issue.code === "scheduler_secret_placeholder",
    ),
  );

  assert.equal(isValidTemplateSlug("norte-barberia"), true);
  assert.equal(isValidTemplateSlug("Norte"), false);
  assert.equal(isValidTemplateSlug("con espacio"), false);
  assert.equal(validateTemplateEnv({}).slug, null);
  assert.ok(
    validateTemplateEnv({ TEMPLATE_SLUG: "MAL" }).issues.some(
      (issue) => issue.code === "template_slug_invalid",
    ),
  );
});

test("ops salida: redacción de errores, objetos y JSON", () => {
  const env: EnvRecord = {
    DATABASE_URL: "postgresql://user:superpass123@db.test:5432/app",
    BETTER_AUTH_SECRET: "very-secret-auth-value",
    RESEND_API_KEY: "re_1234567890",
  };
  assert.ok(collectSecretValues(env).includes("very-secret-auth-value"));
  const text = sanitizeError(
    new Error(
      `fallo postgresql://user:superpass123@db.test:5432/app Bearer tok_1234567890 very-secret-auth-value`,
    ),
    env,
  );
  assert.ok(!text.includes("superpass123"));
  assert.ok(!text.includes("very-secret-auth-value"));
  assert.ok(!text.includes("tok_1234567890"));
  assert.ok(text.includes("[redacted]"));

  const deep = redactDeep(
    { nested: ["Bearer tok_1234567890", "very-secret-auth-value"] },
    env,
  );
  const rendered = renderJson({ ok: false, deep }, env);
  assert.ok(!rendered.includes("very-secret-auth-value"));
  assert.ok(!rendered.includes("tok_1234567890"));
});

test("ops args: parseo estricto de flags y --ops-env-file", () => {
  const parsed = parseOpsArgs(["--yes", "--ops-env-file=/tmp/x.env", "--", "pos"], {
    booleans: ["yes"],
    strings: ["ops-env-file"],
    allowPositionals: true,
  });
  assert.equal(parsed.flags.has("yes"), true);
  assert.equal(parsed.values.get("ops-env-file"), "/tmp/x.env");
  assert.deepEqual(parsed.positionals, ["pos"]);
  assert.throws(() => parseOpsArgs(["--unknown"], {}), OpsArgError);
  assert.throws(() => parseOpsArgs(["--yes=1"], { booleans: ["yes"] }), OpsArgError);
  assert.throws(() => parseOpsArgs(["--file"], { strings: ["file"] }), OpsArgError);

  assert.equal(extractEnvFileArg(["--ops-env-file", "a.env"]), "a.env");
  assert.equal(extractEnvFileArg(["--ops-env-file=b.env"]), "b.env");
  assert.equal(extractEnvFileArg(["--human"]), null);

  assert.deepEqual(parseBackupArgs(["--backup-dir", "/tmp/b"]), {
    stdout: false,
    backupDir: "/tmp/b",
    file: null,
  });
  assert.equal(parseBackupArgs(["--stdout"]).stdout, true);
  assert.throws(() => parseBackupArgs(["--stdout", "--file", "x"]), OpsArgError);
  assert.throws(
    () => parseBackupArgs(["--backup-dir", "a", "--file", "b"]),
    OpsArgError,
  );

  const restore = parseRestoreArgs([
    "backup.dump",
    "--yes",
    "--confirm",
    "db",
    "--target-url",
    "postgresql://u:p@h/db",
    "--create-db",
    "--replace-active",
  ]);
  assert.equal(restore.file, "backup.dump");
  assert.equal(restore.yes, true);
  assert.equal(restore.confirm, "db");
  assert.equal(restore.createDb, true);
  assert.equal(restore.replaceActive, true);
  assert.throws(() => parseRestoreArgs(["--yes"]), OpsArgError);

  const upgrade = parseUpgradeArgs(["--dry-run", "--skip-build", "--backup-dir", "/tmp/x"]);
  assert.equal(upgrade.dryRun, true);
  assert.equal(upgrade.skipBuild, true);
  assert.equal(upgrade.backupDir, "/tmp/x");
  assert.equal(upgrade.human, false);

  assert.throws(() => parseDoctorArgs(["--format", "xml"]), OpsArgError);
  assert.equal(parseDoctorArgs(["--human"]).flags.has("human"), true);
  assert.equal(parseInventoryArgs(["inventory.json"]).file, "inventory.json");
});

test("ops backup: helpers de pg_dump/pg_restore y redacción de contraseña", () => {
  const timestamp = formatBackupTimestamp(new Date("2026-12-27T15:04:05.000Z"));
  assert.equal(timestamp, "20261227-150405");
  assert.equal(
    backupFileName(timestamp, false),
    "booking-core-20261227-150405.dump",
  );
  assert.equal(
    backupFileName(timestamp, true),
    "booking-core-20261227-150405.dump.enc",
  );

  const connection = pgConnectionArg(
    "postgresql://user:topsecret@db.test:5432/booking_core?sslmode=require",
  );
  assert.ok(!connection.arg.includes("topsecret"));
  assert.equal(connection.pgEnv.PGPASSWORD, "topsecret");
  assert.ok(connection.arg.includes("sslmode=require"));
  assert.equal(databaseNameFromUrl(connection.arg), "booking_core");

  const dumpArgs = buildPgDumpArgs({ dbnameArg: connection.arg, file: "/tmp/a.dump" });
  assert.ok(dumpArgs.includes("--format=custom"));
  assert.ok(dumpArgs.includes("--no-owner"));
  assert.ok(dumpArgs.includes("--no-privileges"));
  assert.equal(dumpArgs[dumpArgs.indexOf("--file") + 1], "/tmp/a.dump");

  const restoreArgs = buildPgRestoreArgs({ dbnameArg: connection.arg, file: "a.dump" });
  assert.ok(restoreArgs.includes("--clean"));
  assert.ok(restoreArgs.includes("--if-exists"));
  assert.ok(restoreArgs.includes("--single-transaction"));
  assert.equal(restoreArgs.at(-1), "a.dump");
  assert.ok(
    !restoreArgs.includes("-j") && !restoreArgs.some((arg) => arg.startsWith("--jobs")),
    "--single-transaction es incompatible con restauración paralela",
  );

  assert.equal(
    pgToolBinary("pg_dump", { PG_DUMP_BIN: "/usr/bin/pg_dump" }),
    "/usr/bin/pg_dump",
  );
  const probe = probePgTool(process.execPath);
  assert.equal(probe.ok, true);
  assert.ok((probe.version ?? "").length > 0);
});

test("ops backup: probePgTool aplica timeout y devuelve error claro", () => {
  const dir = mkdtempSync(join(tmpdir(), "booking-ops-unit-probe-"));
  try {
    const script = join(dir, "slow-pg-tool");
    writeFileSync(script, "#!/bin/sh\nexec sleep 5\n", { mode: 0o755 });
    const probe = probePgTool(script, { timeoutMs: 100 });
    assert.equal(probe.ok, false);
    assert.equal(probe.version, null);
    assert.match(probe.error ?? "", /tiempo de espera/i);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("ops restore: tolerancia estricta solo a patrones exactos y errores reales fallan", () => {
  const benign =
    'pg_restore: error: could not execute query: ERROR:  unrecognized configuration parameter "transaction_timeout"\nCommand was: SET transaction_timeout = 0;';
  const summary = summarizeRestoreStderr(benign);
  assert.equal(summary.unexpectedErrors.length, 0);
  assert.equal(summary.toleratedError, true);
  assert.equal(restoreProcessSucceeded({ status: 1, stderr: benign }).ok, true);

  // Patrones exactos de does not exist, skipping (con o sin prefijo).
  assert.equal(
    restoreProcessSucceeded({
      status: 1,
      stderr: 'pg_restore: error: table "x" does not exist, skipping',
    }).ok,
    true,
  );
  assert.equal(
    restoreProcessSucceeded({
      status: 1,
      stderr:
        'pg_restore: error: could not execute query: ERROR:  table "x" does not exist, skipping',
    }).ok,
    true,
  );

  const real = `${benign}\npg_restore: error: could not execute query: ERROR: relation "X" does not exist`;
  const realSummary = summarizeRestoreStderr(real);
  assert.equal(realSummary.unexpectedErrors.length, 1);
  assert.equal(restoreProcessSucceeded({ status: 1, stderr: real }).ok, false);
  assert.equal(
    restoreProcessSucceeded({ status: 0, stderr: "pg_restore: error: boom" }).ok,
    false,
  );
  assert.equal(restoreProcessSucceeded({ status: 0, stderr: "" }).ok, true);

  // No se tolera una frase benigna dentro de un error más largo ni una
  // mención suelta en un warning.
  assert.equal(
    restoreProcessSucceeded({
      status: 1,
      stderr:
        'pg_restore: error: could not execute query: ERROR:  unrecognized configuration parameter "transaction_timeout_extra"',
    }).ok,
    false,
  );
  assert.equal(
    restoreProcessSucceeded({
      status: 1,
      stderr:
        'pg_restore: error: could not execute query: ERROR:  table "x" does not exist, skipping because foo',
    }).ok,
    false,
  );
  assert.equal(
    restoreProcessSucceeded({
      status: 1,
      stderr: "pg_restore: warning: transaction_timeout mentioned",
    }).ok,
    false,
  );
});

test("ops restore: con --single-transaction nunca declara éxito si pg_restore devuelve status != 0", () => {
  const benign =
    'pg_restore: error: could not execute query: ERROR:  unrecognized configuration parameter "transaction_timeout"\nCommand was: SET transaction_timeout = 0;';
  const summary = summarizeRestoreStderr(benign);
  assert.equal(summary.transactionTimeout, true);

  const mismatch = restoreProcessSucceeded({
    status: 1,
    stderr: benign,
    singleTransaction: true,
  });
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.code, "pg_client_server_mismatch");
  assert.equal(mismatch.summary.transactionTimeout, true);

  const skipping = restoreProcessSucceeded({
    status: 1,
    stderr: 'pg_restore: error: table "x" does not exist, skipping',
    singleTransaction: true,
  });
  assert.equal(skipping.ok, false);
  assert.equal(skipping.code, "restore_failed");

  const unknownFailure = restoreProcessSucceeded({
    status: 3,
    stderr: "",
    singleTransaction: true,
  });
  assert.equal(unknownFailure.ok, false);
  assert.equal(unknownFailure.code, "restore_failed");

  const clean = restoreProcessSucceeded({
    status: 0,
    stderr: "",
    singleTransaction: true,
  });
  assert.equal(clean.ok, true);
  assert.equal(clean.code, null);

  // Sin --single-transaction el caso benigno acotado sigue tolerándose.
  assert.equal(restoreProcessSucceeded({ status: 1, stderr: benign }).ok, true);
});

test("ops restore: alineación de versión pg_restore/servidor y mensaje claro", () => {
  assert.equal(parsePgMajorVersion("pg_restore (PostgreSQL) 18.7 (Ubuntu 18.7-1)"), 18);
  assert.equal(parsePgMajorVersion("pg_dump 16"), 16);
  assert.equal(parsePgMajorVersion("16.15"), 16);
  assert.equal(parsePgMajorVersion("sin versión"), null);
  assert.equal(parsePgMajorVersion(null), null);

  const mismatch = evaluatePgToolServerAlignment({
    tool: "pg_restore",
    toolVersion: "pg_restore (PostgreSQL) 18.7",
    serverVersion: "16.15 (Ubuntu 16.15-1)",
  });
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.code, "pg_client_server_mismatch");
  assert.equal(mismatch.toolMajor, 18);
  assert.equal(mismatch.serverMajor, 16);
  assert.ok(mismatch.message?.includes("pg_restore 18"));
  assert.ok(mismatch.message?.includes("PostgreSQL 16"));
  assert.ok(mismatch.message?.includes("postgresql-client-16"));

  const aligned = evaluatePgToolServerAlignment({
    tool: "pg_restore",
    toolVersion: "pg_restore (PostgreSQL) 16.15",
    serverVersion: "16.15 (Ubuntu 16.15-1)",
  });
  assert.equal(aligned.ok, true);
  assert.equal(aligned.code, null);

  const olderClient = evaluatePgToolServerAlignment({
    tool: "pg_restore",
    toolVersion: "pg_restore (PostgreSQL) 15.8",
    serverVersion: "16.15",
  });
  assert.equal(olderClient.ok, false);
  assert.equal(olderClient.code, "pg_client_server_mismatch");

  // Fail-closed: una versión null o no parseable no omite la comprobación.
  const unknownTool = evaluatePgToolServerAlignment({
    tool: "pg_restore",
    toolVersion: null,
    serverVersion: "16.15",
  });
  assert.equal(unknownTool.ok, false);
  assert.equal(unknownTool.code, "pg_version_check_failed");
  assert.equal(unknownTool.toolMajor, null);
  assert.equal(unknownTool.serverMajor, 16);
  assert.ok(unknownTool.message?.includes("versión de pg_restore"));

  const unparseableTool = evaluatePgToolServerAlignment({
    tool: "pg_restore",
    toolVersion: "sin versión parseable",
    serverVersion: "16.15",
  });
  assert.equal(unparseableTool.ok, false);
  assert.equal(unparseableTool.code, "pg_version_check_failed");
  assert.equal(unparseableTool.toolMajor, null);

  const unknownServer = evaluatePgToolServerAlignment({
    tool: "pg_restore",
    toolVersion: "pg_restore (PostgreSQL) 16.15",
    serverVersion: null,
  });
  assert.equal(unknownServer.ok, false);
  assert.equal(unknownServer.code, "pg_version_check_failed");
  assert.equal(unknownServer.toolMajor, 16);
  assert.equal(unknownServer.serverMajor, null);
  assert.ok(unknownServer.message?.includes("versión del servidor PostgreSQL"));

  const unparseableServer = evaluatePgToolServerAlignment({
    tool: "pg_restore",
    toolVersion: "pg_restore (PostgreSQL) 16.15",
    serverVersion: "salida no numérica",
  });
  assert.equal(unparseableServer.ok, false);
  assert.equal(unparseableServer.code, "pg_version_check_failed");
  assert.equal(unparseableServer.serverMajor, null);

  const bothUnknown = evaluatePgToolServerAlignment({
    tool: "pg_restore",
    toolVersion: "sin versión",
    serverVersion: null,
  });
  assert.equal(bothUnknown.ok, false);
  assert.equal(bothUnknown.code, "pg_version_check_failed");
  assert.equal(bothUnknown.toolMajor, null);
  assert.equal(bothUnknown.serverMajor, null);
});

test("ops restore: falla cerrado antes de restaurar si pg_restore no está alineado con el servidor", async () => {
  const dir = mkdtempSync(join(tmpdir(), "booking-ops-unit-restore-version-"));
  try {
    const backupPath = join(dir, "backup.dump");
    writeFileSync(backupPath, Buffer.from("PGDMP-contenido-de-prueba"));
    await writeSha256File(backupPath);
    let ensureCalled = false;
    const result = await runRestoreCommand({
      env: {
        RESTORE_DATABASE_URL:
          "postgresql://user:secretpass@db.test:5432/booking_core_restore",
        DATABASE_URL: baseEnv.DATABASE_URL,
        DIRECT_URL: baseEnv.DIRECT_URL,
        NODE_ENV: "test",
      },
      argv: [
        "--file",
        backupPath,
        "--yes",
        "--confirm",
        "booking_core_restore",
        "--create-db",
      ],
      cwd: process.cwd(),
      deps: {
        probePgTool: () => ({
          ok: true,
          binary: "pg_restore",
          version: "pg_restore (PostgreSQL) 18.7",
          error: null,
        }),
        ensureTargetDatabase: async () => {
          ensureCalled = true;
          return {
            ok: true,
            created: true,
            existing: false,
            error: null,
          };
        },
        getServerVersion: async () => "16.15",
      },
    });
    assert.equal(result.exitCode, 1);
    assert.equal(result.report.ok, false);
    // La comprobación de versión ocurre antes de crear la base destino.
    assert.equal(ensureCalled, false);
    const errors = result.report.errors as Array<{ code: string; message: string }>;
    assert.ok(
      errors.some((error) => error.code === "pg_client_server_mismatch"),
      JSON.stringify(result.report, null, 2),
    );
    const steps = result.report.steps as {
      version?: { ok: boolean; code?: string; toolMajor: number; serverMajor: number };
      restore?: { ok: boolean; code?: string };
      migrate?: unknown;
    };
    assert.equal(steps.version?.ok, false);
    assert.equal(steps.version?.code, "pg_client_server_mismatch");
    assert.equal(steps.version?.toolMajor, 18);
    assert.equal(steps.version?.serverMajor, 16);
    assert.equal(steps.restore?.ok, false);
    assert.equal(steps.migrate, undefined);
    assert.ok(!JSON.stringify(result.report).includes("secretpass"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("ops restore: falla cerrado si la versión no es parseable y no crea base destino", async () => {
  const dir = mkdtempSync(join(tmpdir(), "booking-ops-unit-restore-unparseable-"));
  try {
    const backupPath = join(dir, "backup.dump");
    writeFileSync(backupPath, Buffer.from("PGDMP-contenido-de-prueba"));
    await writeSha256File(backupPath);
    let ensureCalled = false;
    const result = await runRestoreCommand({
      env: {
        RESTORE_DATABASE_URL:
          "postgresql://user:secretpass@db.test:5432/booking_core_restore",
        DATABASE_URL: baseEnv.DATABASE_URL,
        DIRECT_URL: baseEnv.DIRECT_URL,
        NODE_ENV: "test",
      },
      argv: [
        "--file",
        backupPath,
        "--yes",
        "--confirm",
        "booking_core_restore",
        "--create-db",
      ],
      cwd: process.cwd(),
      deps: {
        probePgTool: () => ({
          ok: true,
          binary: "pg_restore",
          version: "pg_restore (PostgreSQL) 16.15",
          error: null,
        }),
        ensureTargetDatabase: async () => {
          ensureCalled = true;
          return {
            ok: true,
            created: true,
            existing: false,
            error: null,
          };
        },
        getServerVersion: async () => null,
      },
    });
    assert.equal(result.exitCode, 1);
    assert.equal(result.report.ok, false);
    assert.equal(ensureCalled, false);
    const errors = result.report.errors as Array<{ code: string; message: string }>;
    assert.ok(
      errors.some(
        (error) =>
          error.code === "pg_version_check_failed" &&
          error.message.includes("servidor PostgreSQL"),
      ),
      JSON.stringify(result.report, null, 2),
    );
    const steps = result.report.steps as {
      version?: { ok: boolean; code?: string; serverMajor: number | null };
      restore?: { ok: boolean; code?: string };
      migrate?: unknown;
    };
    assert.equal(steps.version?.ok, false);
    assert.equal(steps.version?.code, "pg_version_check_failed");
    assert.equal(steps.version?.serverMajor, null);
    assert.equal(steps.restore?.ok, false);
    assert.equal(steps.restore?.code, "pg_version_check_failed");
    assert.equal(steps.migrate, undefined);
    assert.ok(!JSON.stringify(result.report).includes("secretpass"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("ops restore: confirmación obligatoria, base activa y bases reservadas", () => {
  const target = "postgresql://user:pass@db.test:5432/booking_core_restore";
  const rawGuards = validateRestoreConfirmation({
    targetUrl: target,
    activeDatabaseUrl: baseEnv.DATABASE_URL,
    yes: false,
    confirm: null,
    replaceActive: false,
  });
  assert.equal(rawGuards.ok, false);
  assert.ok(
    rawGuards.errors.some((error) => error.code === "confirmation_flag_missing"),
  );
  assert.ok(
    rawGuards.errors.some((error) => error.code === "confirmation_token_missing"),
  );

  const wrongConfirm = validateRestoreConfirmation({
    targetUrl: target,
    activeDatabaseUrl: baseEnv.DATABASE_URL,
    yes: true,
    confirm: "otra_base",
    replaceActive: false,
  });
  assert.equal(wrongConfirm.ok, false);
  assert.ok(
    wrongConfirm.errors.some(
      (error) => error.code === "confirmation_token_mismatch",
    ),
  );

  const valid = validateRestoreConfirmation({
    targetUrl: target,
    activeDatabaseUrl: baseEnv.DATABASE_URL,
    yes: true,
    confirm: "booking_core_restore",
    replaceActive: false,
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.targetDatabase, "booking_core_restore");
  assert.equal(valid.sameAsActive, false);

  const activeWithoutFlag = validateRestoreConfirmation({
    targetUrl: baseEnv.DATABASE_URL!,
    activeDatabaseUrl: baseEnv.DATABASE_URL!,
    yes: true,
    confirm: "booking_core",
    replaceActive: false,
  });
  assert.equal(activeWithoutFlag.ok, false);
  assert.equal(activeWithoutFlag.sameAsActive, true);
  assert.ok(
    activeWithoutFlag.errors.some(
      (error) => error.code === "active_database_without_replace_flag",
    ),
  );
  const activeWithFlag = validateRestoreConfirmation({
    targetUrl: baseEnv.DATABASE_URL!,
    activeDatabaseUrl: baseEnv.DATABASE_URL!,
    yes: true,
    confirm: "booking_core",
    replaceActive: true,
  });
  assert.equal(activeWithFlag.ok, true);

  // M5: el guard compara también contra DIRECT_URL (aunque DATABASE_URL falte).
  const directMatch = validateRestoreConfirmation({
    targetUrl: baseEnv.DIRECT_URL!,
    activeDatabaseUrl: null,
    directDatabaseUrl: baseEnv.DIRECT_URL!,
    yes: true,
    confirm: "booking_core",
    replaceActive: false,
  });
  assert.equal(directMatch.ok, false);
  assert.equal(directMatch.sameAsActive, true);
  assert.deepEqual(directMatch.matchedActiveUrls, ["DIRECT_URL"]);
  assert.ok(
    directMatch.errors.some(
      (error) => error.code === "active_database_without_replace_flag",
    ),
  );
  const directMatchWithFlag = validateRestoreConfirmation({
    targetUrl: baseEnv.DIRECT_URL!,
    activeDatabaseUrl: "",
    directDatabaseUrl: baseEnv.DIRECT_URL!,
    yes: true,
    confirm: "booking_core",
    replaceActive: true,
  });
  assert.equal(directMatchWithFlag.ok, true);
  assert.equal(directMatchWithFlag.sameAsActive, true);
  assert.deepEqual(directMatchWithFlag.matchedActiveUrls, ["DIRECT_URL"]);

  const bothActiveMatch = validateRestoreConfirmation({
    targetUrl: baseEnv.DATABASE_URL!,
    activeDatabaseUrl: baseEnv.DATABASE_URL!,
    directDatabaseUrl: baseEnv.DIRECT_URL!,
    yes: true,
    confirm: "booking_core",
    replaceActive: false,
  });
  assert.equal(bothActiveMatch.sameAsActive, true);
  assert.deepEqual(bothActiveMatch.matchedActiveUrls, [
    "DATABASE_URL",
    "DIRECT_URL",
  ]);

  const directDifferent = validateRestoreConfirmation({
    targetUrl: target,
    activeDatabaseUrl: baseEnv.DATABASE_URL,
    directDatabaseUrl: baseEnv.DIRECT_URL,
    yes: true,
    confirm: "booking_core_restore",
    replaceActive: false,
  });
  assert.equal(directDifferent.ok, true);
  assert.equal(directDifferent.sameAsActive, false);
  assert.deepEqual(directDifferent.matchedActiveUrls, []);

  const reserved = validateRestoreConfirmation({
    targetUrl: "postgresql://user:pass@db.test:5432/postgres",
    activeDatabaseUrl: null,
    yes: true,
    confirm: "postgres",
    replaceActive: false,
  });
  assert.ok(
    reserved.errors.some((error) => error.code === "target_database_reserved"),
  );
  const invalidTarget = validateRestoreConfirmation({
    targetUrl: "mysql://user:pass@db.test:3306/app",
    activeDatabaseUrl: null,
    yes: true,
    confirm: "app",
    replaceActive: false,
  });
  assert.ok(
    invalidTarget.errors.some((error) => error.code === "target_url_invalid"),
  );
  assert.equal(databasesEqual(baseEnv.DATABASE_URL!, baseEnv.DATABASE_URL!), true);
  assert.equal(
    databasesEqual(baseEnv.DATABASE_URL!, "postgresql://other:pw@127.0.0.1:5432/other"),
    false,
  );
});

test("ops backup: cifrado AES-256-GCM ida/vuelta, clave incorrecta y checksum", async () => {
  const dir = mkdtempSync(join(tmpdir(), "booking-ops-unit-"));
  try {
    const plain = join(dir, "plain.dump");
    const encrypted = join(dir, "plain.dump.enc");
    const decrypted = join(dir, "plain.dec.dump");
    const content = Buffer.from("backup-custom-format-contenido-de-prueba");
    writeFileSync(plain, content);

    assert.equal(validateBackupEncryptionKey(undefined).ok, true);
    assert.equal(validateBackupEncryptionKey("short").ok, false);
    assert.equal(
      validateBackupEncryptionKey("clave-larga-de-prueba-123").key,
      "clave-larga-de-prueba-123",
    );

    assert.equal(isEncryptedBackupFile(plain), false);
    await encryptFileWithPassphrase(plain, encrypted, "clave-larga-de-prueba-123");
    assert.equal(isEncryptedBackupFile(encrypted), true);
    const header = readFileSync(encrypted).subarray(0, 5).toString("ascii");
    assert.equal(header, "BCBK1");
    assert.ok(!readFileSync(encrypted).includes(content));

    await decryptFileWithPassphrase(encrypted, decrypted, "clave-larga-de-prueba-123");
    assert.deepEqual(readFileSync(decrypted), content);
    await authenticateEncryptedBackupFile(encrypted, "clave-larga-de-prueba-123");
    await assert.rejects(
      authenticateEncryptedBackupFile(encrypted, "otra-clave-larga-123"),
    );

    const wrongOut = join(dir, "wrong.dump");
    await assert.rejects(
      decryptFileWithPassphrase(encrypted, wrongOut, "otra-clave-larga-123"),
    );

    const checksum = await writeSha256File(plain);
    const expected = createHash("sha256").update(content).digest("hex");
    assert.equal(checksum.sha256, expected);
    assert.equal(await computeSha256(plain), expected);
    assert.ok(readFileSync(checksum.checksumPath, "utf8").includes(expected));
    assert.equal((await verifyBackupChecksum(plain)).status, "verified");

    const noChecksum = join(dir, "no-checksum.dump");
    writeFileSync(noChecksum, content);
    const missing = await verifyBackupChecksum(noChecksum);
    assert.equal(missing.status, "missing");
    assert.ok(missing.message.includes("no está verificada"));

    const tampered = join(dir, "tampered.dump");
    writeFileSync(tampered, Buffer.from("contenido-distinto"));
    writeFileSync(
      `${tampered}.sha256`,
      `${"0".repeat(64)}  tampered.dump\n`,
      { mode: 0o600 },
    );
    const mismatch = await verifyBackupChecksum(tampered);
    assert.equal(mismatch.status, "mismatch");
    assert.equal(mismatch.expectedSha256, "0".repeat(64));

    const malformed = join(dir, "malformed.dump");
    writeFileSync(malformed, content);
    writeFileSync(`${malformed}.sha256`, "esto-no-es-un-sha256\n", {
      mode: 0o600,
    });
    assert.equal((await verifyBackupChecksum(malformed)).status, "malformed");

    const wrongName = join(dir, "wrong-name.dump");
    writeFileSync(wrongName, content);
    writeFileSync(
      `${wrongName}.sha256`,
      `${expected}  otro-archivo.dump\n`,
      { mode: 0o600 },
    );
    assert.equal((await verifyBackupChecksum(wrongName)).status, "malformed");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("ops restore: dry-run no crea BD ni descifra a disco; verifica checksum y cabecera GCM", async () => {
  const dir = mkdtempSync(join(tmpdir(), "booking-ops-unit-restore-dry-"));
  try {
    const restoreEnv: EnvRecord = {
      RESTORE_DATABASE_URL:
        "postgresql://user:pass@db.test:5432/booking_core_restore",
      DATABASE_URL: baseEnv.DATABASE_URL,
      DIRECT_URL: baseEnv.DIRECT_URL,
      NODE_ENV: "test",
    };
    let ensureCalled = false;
    let decryptCalled = false;
    const safeDeps = {
      probePgTool: () => ({
        ok: true,
        binary: "pg_restore",
        version: "pg_restore (PostgreSQL) 16.0",
        error: null,
      }),
      ensureTargetDatabase: async () => {
        ensureCalled = true;
        return {
          ok: false,
          created: false,
          existing: false,
          error: { code: "must_not_be_called", message: "no debe llamarse" },
        };
      },
      decryptFile: async () => {
        decryptCalled = true;
        throw new Error("no debe descifrarse a disco en dry-run");
      },
    };

    const backupPath = join(dir, "backup.dump");
    writeFileSync(backupPath, Buffer.from("PGDMP-contenido-de-prueba"));
    await writeSha256File(backupPath);
    const dry = await runRestoreCommand({
      env: restoreEnv,
      argv: ["--file", backupPath, "--create-db", "--dry-run"],
      cwd: process.cwd(),
      deps: safeDeps,
    });
    assert.equal(dry.exitCode, 0, JSON.stringify(dry.report, null, 2));
    assert.equal(dry.report.ok, true);
    assert.equal(dry.report.dryRun, true);
    assert.equal(ensureCalled, false);
    assert.equal(decryptCalled, false);
    const dryIntegrity = dry.report.integrity as { checksum: string };
    assert.equal(dryIntegrity.checksum, "verified");
    const drySteps = dry.report.steps as {
      planned: string[];
      restore: { skipped: boolean; dryRun: boolean };
    };
    assert.equal(drySteps.restore.skipped, true);
    assert.equal(drySteps.restore.dryRun, true);
    assert.ok(
      drySteps.planned.some((step) => step.includes("CREATE DATABASE")),
    );
    assert.ok(
      drySteps.planned.some((step) =>
        step.includes("--single-transaction"),
      ),
    );
    assert.ok(
      (dry.report.dryRunNotes as string[]).some((note) =>
        note.includes("No se crea la base destino"),
      ),
    );
    assert.ok(
      (dry.report.warnings as string[]).includes("confirmation_flag_missing"),
    );

    // Sin .sha256: se permite el backup legítimo, pero se documenta que la
    // integridad no está verificada por checksum.
    const noChecksumPath = join(dir, "no-checksum.dump");
    writeFileSync(noChecksumPath, Buffer.from("PGDMP-sin-checksum"));
    const dryNoChecksum = await runRestoreCommand({
      env: restoreEnv,
      argv: ["--file", noChecksumPath, "--dry-run"],
      cwd: process.cwd(),
      deps: safeDeps,
    });
    assert.equal(dryNoChecksum.exitCode, 0);
    assert.equal(
      (dryNoChecksum.report.integrity as { checksum: string }).checksum,
      "missing",
    );
    assert.ok(
      (dryNoChecksum.report.warnings as string[]).includes(
        "backup_checksum_missing",
      ),
    );

    // Checksum que no coincide: aborta antes de descifrar/crear/conectar.
    const tamperedPath = join(dir, "tampered.dump");
    writeFileSync(tamperedPath, Buffer.from("PGDMP-alterado"));
    writeFileSync(
      `${tamperedPath}.sha256`,
      `${"0".repeat(64)}  tampered.dump\n`,
      { mode: 0o600 },
    );
    const mismatch = await runRestoreCommand({
      env: restoreEnv,
      argv: ["--file", tamperedPath, "--yes", "--confirm", "booking_core_restore"],
      cwd: process.cwd(),
      deps: safeDeps,
    });
    assert.equal(mismatch.exitCode, 1);
    assert.ok(
      (mismatch.report.errors as Array<{ code: string }>).some(
        (error) => error.code === "backup_checksum_mismatch",
      ),
    );
    assert.equal(ensureCalled, false);
    assert.equal(decryptCalled, false);

    const malformedPath = join(dir, "malformed.dump");
    writeFileSync(malformedPath, Buffer.from("PGDMP-malformado"));
    writeFileSync(`${malformedPath}.sha256`, "roto\n", { mode: 0o600 });
    const malformed = await runRestoreCommand({
      env: restoreEnv,
      argv: ["--file", malformedPath, "--dry-run"],
      cwd: process.cwd(),
      deps: safeDeps,
    });
    assert.equal(malformed.exitCode, 1);
    assert.ok(
      (malformed.report.errors as Array<{ code: string }>).some(
        (error) => error.code === "backup_checksum_invalid",
      ),
    );

    // Cifrado: dry-run valida cabecera BCBK1 y autenticación GCM sin escribir
    // texto plano ni llamar al descifrado a disco.
    const plain = join(dir, "plain-enc-source.dump");
    const encrypted = join(dir, "encrypted.dump.enc");
    writeFileSync(plain, Buffer.from("PGDMP-cifrado-de-prueba"));
    await encryptFileWithPassphrase(plain, encrypted, "clave-larga-de-prueba-123");
    await writeSha256File(encrypted);
    const filesBefore = readdirSync(dir).sort();
    const encryptedEnv: EnvRecord = {
      ...restoreEnv,
      BACKUP_ENCRYPTION_KEY: "clave-larga-de-prueba-123",
    };
    const dryEncrypted = await runRestoreCommand({
      env: encryptedEnv,
      argv: ["--file", encrypted, "--dry-run"],
      cwd: process.cwd(),
      deps: safeDeps,
    });
    assert.equal(
      dryEncrypted.exitCode,
      0,
      JSON.stringify(dryEncrypted.report, null, 2),
    );
    assert.equal(decryptCalled, false);
    assert.equal(ensureCalled, false);
    const encFileReport = dryEncrypted.report.file as {
      encryption: { headerValid: boolean; authenticated: boolean; plaintextPersisted: boolean };
    };
    assert.equal(encFileReport.encryption.headerValid, true);
    assert.equal(encFileReport.encryption.authenticated, true);
    assert.equal(encFileReport.encryption.plaintextPersisted, false);
    assert.equal(
      (dryEncrypted.report.integrity as { checksum: string }).checksum,
      "verified",
    );
    assert.deepEqual(readdirSync(dir).sort(), filesBefore);

    const wrongKey = await runRestoreCommand({
      env: { ...encryptedEnv, BACKUP_ENCRYPTION_KEY: "otra-clave-larga-123" },
      argv: ["--file", encrypted, "--dry-run"],
      cwd: process.cwd(),
      deps: safeDeps,
    });
    assert.equal(wrongKey.exitCode, 1);
    assert.ok(
      (wrongKey.report.errors as Array<{ code: string }>).some(
        (error) => error.code === "backup_encryption_verification_failed",
      ),
    );
    assert.equal(decryptCalled, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("ops backup: comando sin servicio real reporta errores claros sin secretos", async () => {
  const dir = mkdtempSync(join(tmpdir(), "booking-ops-unit-backup-"));
  try {
    const result = await runBackupCommand({
      env: {},
      argv: ["--backup-dir", dir],
    });
    assert.equal(result.exitCode, 1);
    assert.equal(result.report.ok, false);
    assert.ok(result.report.errors.some((error) => error.code === "database_url_missing"));
    assert.ok(!JSON.stringify(result.report).includes("supersecret"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("ops upgrade: plan, rollback y preflight sin servicio real", async () => {
  const plan = buildUpgradePlan({ skipBuild: false });
  assert.deepEqual(
    plan.map((step) => [step.id, step.skipped]),
    [
      ["backup", false],
      ["migrate", false],
      ["build", false],
      ["smoke", false],
    ],
  );
  const skipPlan = buildUpgradePlan({ skipBuild: true });
  assert.equal(skipPlan.find((step) => step.id === "build")?.skipped, true);

  const noChanges = buildRollbackInstructions({
    backupPath: null,
    reason: "backup failed",
    failedStep: "backup",
    changesApplied: false,
  });
  assert.ok(noChanges.join(" ").includes("No se aplicaron cambios"));

  const rollback = buildRollbackInstructions({
    backupPath: "/backups/booking-core-20261227-150405.dump",
    reason: "build failed",
    failedStep: "build",
    previousVersion: "v0.0.9",
    changesApplied: true,
  }).join("\n");
  assert.ok(rollback.includes("/backups/booking-core-20261227-150405.dump"));
  assert.ok(rollback.includes("v0.0.9"));
  assert.ok(rollback.includes("--yes"));
  assert.ok(rollback.includes("--replace-active"));
  assert.ok(rollback.includes("ops:restore"));
  assert.ok(rollback.includes("ops:doctor"));

  // Preflight fallido: no llama a backup ni migra.
  const failedPreflight = await runUpgradeCommand({
    env: {},
    argv: ["--dry-run"],
    deps: {},
  });
  assert.equal(failedPreflight.exitCode, 1);
  assert.equal(failedPreflight.report.ok, false);
  assert.equal(failedPreflight.report.backup, null);
  assert.equal(failedPreflight.report.rollback, null);

  const dir = mkdtempSync(join(tmpdir(), "booking-ops-unit-upgrade-"));
  try {
    const validDbChecks = {
      ok: true,
      errorCode: null,
      database: {
        ok: true,
        database: "booking_core",
        serverVersion: "16.15",
        errorCode: null,
      },
      btreeGist: { ok: true, installed: true, version: "1.7" },
      migrations: {
        ok: true,
        tableExists: true,
        localCount: 28,
        appliedCount: 28,
        pending: [],
        unknownApplied: [],
        latestLocal: "20261227100000_h6_template_slug",
        latestApplied: "20261227100000_h6_template_slug",
        latestAppliedAt: "2026-12-27T12:00:00.000Z",
        errorCode: null,
      },
      owner: { ok: true, exists: true, errorCode: null },
      template: {
        ok: true,
        configured: true,
        slug: "norte-barberia",
        valid: true,
        errorCode: null,
      },
    };
    let backupCalled = false;
    const deps = {
      probeTool: () => ({
        ok: true,
        binary: "pg_dump",
        version: "pg_dump (PostgreSQL) 16.0",
        error: null,
      }),
      collectDatabaseChecks: async () => validDbChecks,
      checkDirWritable: () => ({ ok: true, error: null }),
      createBackup: async () => {
        backupCalled = true;
        return { ok: true, report: null };
      },
    };
    const dryRun = await runUpgradeCommand({
      env: { ...baseEnv, BACKUP_DIR: dir },
      argv: ["--dry-run", "--skip-build"],
      cwd: process.cwd(),
      deps,
    });
    assert.equal(dryRun.exitCode, 0);
    assert.equal(dryRun.report.ok, true);
    assert.equal(dryRun.report.dryRun, true);
    assert.equal(backupCalled, false);
    assert.equal(dryRun.report.rollback, null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("ops upgrade: fallo de backup verificado o migración devuelve rollback seguro", async () => {
  const dir = mkdtempSync(join(tmpdir(), "booking-ops-unit-upgrade2-"));
  try {
    const validDbChecks = {
      ok: true,
      errorCode: null,
      database: {
        ok: true,
        database: "booking_core",
        serverVersion: "16.15",
        errorCode: null,
      },
      btreeGist: { ok: true, installed: true, version: "1.7" },
      migrations: {
        ok: true,
        tableExists: true,
        localCount: 28,
        appliedCount: 27,
        pending: ["20261227100000_h6_template_slug"],
        unknownApplied: [],
        latestLocal: "20261227100000_h6_template_slug",
        latestApplied: "20261226140000_h4_passkeys",
        latestAppliedAt: "2026-12-26T12:00:00.000Z",
        errorCode: null,
      },
      owner: { ok: true, exists: true, errorCode: null },
      template: {
        ok: true,
        configured: true,
        slug: "norte-barberia",
        valid: true,
        errorCode: null,
      },
    };
    const fakeBackupReport: BackupReport = {
      ok: true,
      command: "ops:backup",
      backup: {
        path: "/backups/fake.dump",
        fileName: "fake.dump",
        format: "custom",
        encrypted: false,
        bytes: 123,
        sha256: "abc",
        checksumPath: "/backups/fake.dump.sha256",
        createdAt: "2026-12-27T12:00:00.000Z",
        durationMs: 1,
        listVerified: true,
        restoreTested: false,
        stdout: false,
      },
      warnings: [],
      errors: [],
      startedAt: "2026-12-27T12:00:00.000Z",
      finishedAt: "2026-12-27T12:00:01.000Z",
    };

    let migrationCalled = false;
    const notVerified = await runUpgradeCommand({
      env: { ...baseEnv, BACKUP_DIR: dir },
      argv: ["--skip-build"],
      cwd: process.cwd(),
      deps: {
        probeTool: () => ({
          ok: true,
          binary: "pg_restore",
          version: "pg_restore 16",
          error: null,
        }),
        collectDatabaseChecks: async () => validDbChecks,
        checkDirWritable: () => ({ ok: true, error: null }),
        createBackup: async () => ({
          ok: false,
          report: {
            ...fakeBackupReport,
            backup: { ...fakeBackupReport.backup!, listVerified: false },
          },
          error: "backup_not_verified_with_pg_restore_list",
        }),
        migrate: () => {
          migrationCalled = true;
          throw new Error("no debe llamarse");
        },
      },
    });
    assert.equal(notVerified.exitCode, 1);
    assert.equal(migrationCalled, false);
    assert.ok(
      (notVerified.report.rollback as { instructions: string[] }).instructions
        .join(" ")
        .includes("No se aplicaron cambios"),
    );

    let buildCalled = false;
    const migrationFailed = await runUpgradeCommand({
      env: { ...baseEnv, BACKUP_DIR: dir },
      argv: ["--skip-build"],
      cwd: process.cwd(),
      deps: {
        probeTool: () => ({
          ok: true,
          binary: "pg_dump",
          version: "pg_dump 16",
          error: null,
        }),
        collectDatabaseChecks: async () => validDbChecks,
        checkDirWritable: () => ({ ok: true, error: null }),
        createBackup: async () => ({ ok: true, report: fakeBackupReport }),
        migrate: () => ({
          ok: false,
          status: 1,
          stdout: "",
          stderr: "migration failed",
          error: null,
          durationMs: 5,
        }),
        build: () => {
          buildCalled = true;
          throw new Error("no debe llamarse");
        },
      },
    });
    assert.equal(migrationFailed.exitCode, 1);
    assert.equal(buildCalled, false);
    assert.equal(
      (migrationFailed.report.errors as Array<{ code: string }>)[0]?.code,
      "migrations_failed",
    );
    const instructions = (
      migrationFailed.report.rollback as { instructions: string[] }
    ).instructions.join("\n");
    assert.ok(instructions.includes("/backups/fake.dump"));
    assert.ok(instructions.includes("ops:restore"));
    assert.ok(!instructions.includes("supersecret"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("ops inventario: ejemplo válido, campos obligatorios y rechazo de secretos", () => {
  const example: unknown = JSON.parse(
    readFileSync(
      join(process.cwd(), "docs", "installations-inventory.example.json"),
      "utf8",
    ),
  );
  const valid = validateInventory(example);
  assert.equal(valid.ok, true);
  assert.equal(valid.installationCount, 1);
  assert.deepEqual(valid.errors, []);

  const broken = structuredClone(example) as {
    installations: Array<Record<string, unknown>>;
  };
  (broken.installations[0].hosting as Record<string, unknown>).templateSlug =
    "MAL Slug";
  delete (broken.installations[0].hosting as Record<string, unknown>).appVersion;
  (broken.installations[0].database as Record<string, unknown>).password =
    "no-debe-estar";
  const invalid = validateInventory(broken);
  assert.equal(invalid.ok, false);
  assert.ok(
    invalid.errors.some(
      (error) => error.path === "installations[0].hosting.appVersion",
    ),
  );
  assert.ok(
    invalid.errors.some(
      (error) => error.code === "invalid_template_slug",
    ),
  );
  assert.ok(
    invalid.errors.some(
      (error) =>
        error.code === "secret_like_field" &&
        error.path === "installations[0].database.password",
    ),
  );
  assert.equal(validateInventory({ schemaVersion: 2 }).ok, false);

  // B8: patrones ampliados sin falsos positivos en metadatos legítimos.
  for (const key of [
    "pass",
    "smtp_pass",
    "smtpPass",
    "encryptionKey",
    "encryption_key",
    "credential",
    "credentials",
    "auth",
    "basicAuth",
    "authToken",
    "password",
  ]) {
    assert.equal(isSecretLikeKey(key), true, `debe detectar ${key}`);
  }
  for (const key of [
    "authUrl",
    "authMethod",
    "authType",
    "connectionRef",
    "schedulerSecretRef",
    "templateSlug",
    "maintenanceActive",
    "outbox",
    "deadLetter",
  ]) {
    assert.equal(isSecretLikeKey(key), false, `no debe marcar ${key}`);
  }
  const withAuthMetadata = structuredClone(example) as {
    installations: Array<Record<string, unknown>>;
  };
  withAuthMetadata.installations[0]!.authMethod = "password";
  withAuthMetadata.installations[0]!.smtpPass = "no-debe-estar";
  const checked = validateInventory(withAuthMetadata);
  assert.equal(checked.ok, false);
  assert.ok(
    checked.errors.some(
      (error) =>
        error.code === "secret_like_field" &&
        error.path === "installations[0].smtpPass",
    ),
  );
  assert.ok(
    !checked.errors.some(
      (error) => error.path === "installations[0].authMethod",
    ),
  );
});

test("ops doctor/version/health/bootstrap: fallo sin entorno no filtra secretos", async () => {
  const doctor = await runDoctorCommand({ env: { NODE_ENV: "test" }, argv: ["--human"] });
  assert.equal(doctor.exitCode, 1);
  assert.equal(doctor.report.ok, false);
  assert.ok(typeof doctor.human === "string" && doctor.human.includes("[ERR]"));
  assert.ok(
    (doctor.report.checks as Array<{ id: string }>).some(
      (check) => check.id === "env_database",
    ),
  );

  const version = await runVersionCommand({ env: { NODE_ENV: "test" }, argv: [] });
  assert.equal(version.exitCode, 0);
  assert.equal(
    (version.report.version as { app: string }).app,
    JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8")).version,
  );
  assert.equal(
    (version.report.database as { available: boolean }).available,
    false,
  );

  const health = await runHealthCommand({ env: {}, argv: [] });
  assert.equal(health.exitCode, 1);
  assert.equal(health.report.status, "error");

  const bootstrap = await runBootstrap({ env: {}, argv: [] });
  assert.equal(bootstrap.exitCode, 1);
  assert.equal(bootstrap.report.ok, false);
  assert.ok(
    (bootstrap.report.errors as string[]).includes("database_url_missing"),
  );

  const doctorWithSecret = await runDoctorCommand({
    env: {
      DATABASE_URL: "not-a-url:supersecret",
      BETTER_AUTH_SECRET: "short-secret-value",
      NODE_ENV: "test",
    },
    argv: [],
  });
  assert.equal(doctorWithSecret.exitCode, 1);
  assert.ok(!JSON.stringify(doctorWithSecret.report).includes("supersecret"));
  assert.ok(!JSON.stringify(doctorWithSecret.report).includes("short-secret-value"));

  const placeholderToken = "cambia_por_un_token_aleatorio_largo";
  const doctorWithPlaceholders = await runDoctorCommand({
    env: {
      BETTER_AUTH_SECRET:
        "cambia_por_un_secreto_aleatorio_de_32_o_mas_caracteres",
      OPS_HEALTH_TOKEN: placeholderToken,
      NODE_ENV: "test",
    },
    argv: [],
  });
  assert.equal(doctorWithPlaceholders.exitCode, 1);
  const placeholderChecks = doctorWithPlaceholders.report.checks as Array<{
    id: string;
    status: string;
  }>;
  assert.equal(
    placeholderChecks.find((check) => check.id === "env_placeholders")?.status,
    "error",
  );
  assert.equal(
    placeholderChecks.find((check) => check.id === "healthcheck_token")?.status,
    "error",
  );
  assert.ok(
    !JSON.stringify(doctorWithPlaceholders.report).includes(placeholderToken),
  );

  const healthShortToken = await runHealthCommand({
    env: { OPS_HEALTH_TOKEN: "short-token" },
    argv: [],
  });
  assert.ok(
    (healthShortToken.report.degradedReasons as string[]).includes(
      "ops_health_token_short",
    ),
  );
});

test("ops systemd: scheduler no expone el secreto en argv/entorno y usa APP_PORT por defecto", () => {
  const systemdDir = join(process.cwd(), "deploy", "systemd");
  const unit = readFileSync(
    join(systemdDir, "booking-core-scheduler.service"),
    "utf8",
  );
  const script = readFileSync(
    join(systemdDir, "booking-core-scheduler.sh"),
    "utf8",
  );
  const execLine = unit
    .split(/\r?\n/)
    .find((line) => line.startsWith("ExecStart="));
  assert.ok(execLine, "debe existir ExecStart");
  assert.ok(!execLine.includes("${SCHEDULER_SECRET}"));
  assert.ok(!execLine.includes("SCHEDULER_SECRET"));
  assert.ok(!execLine.includes("Bearer"));
  assert.ok(!execLine.includes("DATABASE_URL"));
  assert.ok(!execLine.includes("BETTER_AUTH_SECRET"));
  assert.ok(execLine.includes("booking-core-scheduler.sh"));
  assert.ok(unit.includes("LoadCredential=scheduler-secret:/etc/booking-core/scheduler-secret"));
  assert.ok(unit.includes("Environment=APP_PORT=3000"));
  assert.ok(unit.includes("DynamicUser=yes"));
  assert.ok(unit.includes("NoNewPrivileges=true"));
  assert.ok(!/^EnvironmentFile=/m.test(unit));

  assert.ok(!script.includes("${SCHEDULER_SECRET}"));
  assert.ok(!script.includes("SCHEDULER_SECRET"));
  assert.ok(script.includes("env -i PATH=/usr/bin:/bin /usr/bin/curl"));
  assert.ok(script.includes("--config -"));
  assert.ok(script.includes("APP_PORT:-3000"));
  assert.ok(script.includes("CREDENTIALS_DIRECTORY"));
  assert.ok(script.includes('printf \'header = "Authorization: Bearer %s"\\n\' "$secret"'));
  assert.ok(!script.includes("-H "));
  assert.ok(!script.includes("DATABASE_URL"));
  assert.ok(!script.includes("BETTER_AUTH_SECRET"));
});
