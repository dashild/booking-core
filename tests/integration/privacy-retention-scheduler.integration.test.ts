import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { after, before, beforeEach, test } from "node:test";

import { config } from "dotenv";
// @ts-expect-error pg no incluye declaraciones de tipos en este proyecto.
import { Client } from "pg";

config({ path: ".env.development.local", quiet: true });

const sourceUrl = process.env.DATABASE_URL;
if (!sourceUrl) throw new Error("Falta DATABASE_URL para el test de retención.");
const targetUrl = new URL(sourceUrl);
targetUrl.pathname = "/booking_core_testing_ret";
const target = targetUrl.toString();

process.env.DATABASE_URL = target;
process.env.DIRECT_URL = target;

async function ensureDatabase() {
  const maintenanceUrl = new URL(sourceUrl!);
  maintenanceUrl.pathname = "/postgres";
  let admin: InstanceType<typeof Client>;
  try {
    admin = new Client({ connectionString: maintenanceUrl.toString() });
    await admin.connect();
  } catch {
    admin = new Client({ connectionString: sourceUrl! });
    await admin.connect();
  }
  try {
    await admin.query(`CREATE DATABASE "booking_core_testing_ret"`);
  } catch (error) {
    if (
      !(
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        (error as { code?: string }).code === "42P04"
      )
    ) {
      throw error;
    }
  } finally {
    await admin.end();
  }
}

function migrate() {
  const result = spawnSync("pnpm", ["prisma", "migrate", "deploy"], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: target, DIRECT_URL: target },
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error(`prisma migrate deploy falló: ${result.stderr || result.stdout}`);
  }
}

let prisma: typeof import("../../src/lib/prisma").prisma;
let privacy: typeof import("../../src/domain/privacy");
let scheduler: typeof import("../../src/lib/scheduler");

async function resetData() {
  await prisma.$executeRawUnsafe(
    `TRUNCATE TABLE "RetentionRun", "RetentionPolicy", "PrivacyRequestEvent", "PrivacyRequest", "AuditRedaction", "AuditEvent", "BusinessSettings" RESTART IDENTITY CASCADE`,
  );
  await prisma.businessSettings.upsert({
    where: { id: 1 },
    update: {},
    create: { id: 1, name: "Retención test" },
  });
}

before(async () => {
  await ensureDatabase();
  migrate();
  ({ prisma } = await import("../../src/lib/prisma"));
  privacy = await import("../../src/domain/privacy");
  scheduler = await import("../../src/lib/scheduler");
});

after(async () => {
  if (prisma) await prisma.$disconnect();
});

beforeEach(async () => {
  await resetData();
});

test("retención programada: dry-run por defecto, dedupe 24h, execute explícito y auditoría sin PII", async () => {
  const savedEnv = {
    RETENTION_SCHEDULER_MODE: process.env.RETENTION_SCHEDULER_MODE,
    SCHEDULER_MODE: process.env.SCHEDULER_MODE,
  };
  const now = new Date("2026-12-26T12:00:00.000Z");
  const oldDate = new Date(now.getTime() - 60 * 24 * 60 * 60_000);
  const freshDate = new Date(now.getTime() - 5 * 24 * 60 * 60_000);
  const piiReason = "Solicitud antigua con PII cliente@example.test +34600111222";
  try {
    delete process.env.RETENTION_SCHEDULER_MODE;
    const policy = await prisma.retentionPolicy.create({
      data: {
        name: "Privacidad 30 días",
        scope: "privacy_request",
        retentionDays: 30,
        action: "delete",
        enabled: true,
        legalHoldAware: true,
        createdAt: now,
      },
      select: { id: true },
    });
    const disabledPolicy = await prisma.retentionPolicy.create({
      data: {
        name: "Desactivada",
        scope: "privacy_request",
        retentionDays: 1,
        action: "delete",
        enabled: false,
        createdAt: now,
      },
      select: { id: true },
    });
    const oldRequest = await prisma.privacyRequest.create({
      data: {
        type: "access",
        status: "completed",
        reason: piiReason,
        createdAt: oldDate,
        requestedAt: oldDate,
      },
      select: { id: true },
    });
    const oldLegalHold = await prisma.privacyRequest.create({
      data: {
        type: "access",
        status: "completed",
        reason: "Solicitud con retención legal",
        legalHold: true,
        legalHoldReason: "Litigio activo",
        createdAt: oldDate,
        requestedAt: oldDate,
      },
      select: { id: true },
    });
    const freshRequest = await prisma.privacyRequest.create({
      data: {
        type: "access",
        status: "completed",
        reason: "Reciente",
        createdAt: freshDate,
        requestedAt: freshDate,
      },
      select: { id: true },
    });

    // 1) Primera ejecución: por defecto dry_run, no borra y crea run + auditoría.
    const first = await privacy.runScheduledRetention({ now });
    assert.equal(first.mode, "dry_run");
    assert.equal(first.policiesChecked, 1);
    assert.equal(first.runs.length, 1);
    assert.equal(first.runs[0].policyId, policy.id);
    assert.equal(first.runs[0].scope, "privacy_request");
    assert.equal(first.runs[0].mode, "dry_run");
    assert.deepEqual(first.runs[0].counts, { privacy_request: 1 });
    assert.equal(first.runs[0].total, 1);
    assert.equal(first.totalMatched, 1);
    assert.equal(first.skippedReason, undefined);
    assert.equal(
      await prisma.privacyRequest.count({ where: { id: oldRequest.id } }),
      1,
    );
    const dryRuns = await prisma.retentionRun.findMany({
      where: { policyId: policy.id },
    });
    assert.equal(dryRuns.length, 1);
    assert.equal(dryRuns[0].mode, "dry_run");
    assert.deepEqual(dryRuns[0].counts, { privacy_request: 1 });
    assert.equal(dryRuns[0].actorUserId, null);
    const dryAudit = await prisma.auditEvent.findFirstOrThrow({
      where: {
        eventType: "privacy.retention_run",
        entityId: dryRuns[0].id,
      },
    });
    assert.equal(dryAudit.actorType, "system");
    assert.equal((dryAudit.newValues as { mode?: string }).mode, "dry_run");
    assert.equal(
      (dryAudit.newValues as { scope?: string }).scope,
      "privacy_request",
    );
    assert.ok(
      (dryAudit.newValues as { counts?: string[] }).counts?.includes(
        "privacy_request:1",
      ),
    );
    assert.equal(
      JSON.stringify({
        reason: dryAudit.reason,
        oldValues: dryAudit.oldValues,
        newValues: dryAudit.newValues,
      }).includes("cliente@example.test"),
      false,
    );
    assert.equal(
      JSON.stringify({
        reason: dryAudit.reason,
        oldValues: dryAudit.oldValues,
        newValues: dryAudit.newValues,
      }).includes("+34600111222"),
      false,
    );

    // 2) Segunda llamada el mismo día: no repite política+modo (24 h deslizantes).
    const second = await privacy.runScheduledRetention({
      now: new Date(now.getTime() + 5 * 60_000),
    });
    assert.equal(second.mode, "dry_run");
    assert.equal(second.policiesChecked, 1);
    assert.equal(second.runs.length, 0);
    assert.equal(second.totalMatched, 0);
    assert.equal(second.skippedReason, "already_ran");
    assert.equal(second.skipped?.[0]?.reason, "already_ran");
    assert.equal(
      await prisma.retentionRun.count({ where: { policyId: policy.id } }),
      1,
    );
    assert.equal(
      await prisma.auditEvent.count({
        where: { eventType: "privacy.retention_run" },
      }),
      1,
    );

    // 3) Execute explícito: permitido el mismo día (dedupe por policyId+mode),
    // borra solo datos elegibles y respeta legalHold.
    const execute = await privacy.runScheduledRetention({
      now: new Date(now.getTime() + 10 * 60_000),
      mode: "execute",
    });
    assert.equal(execute.mode, "execute");
    assert.equal(execute.runs.length, 1);
    assert.equal(execute.runs[0].mode, "execute");
    assert.deepEqual(execute.runs[0].counts, { privacy_request: 1 });
    assert.equal(execute.totalMatched, 1);
    assert.equal(
      await prisma.privacyRequest.count({ where: { id: oldRequest.id } }),
      0,
    );
    assert.equal(
      await prisma.privacyRequest.count({ where: { id: oldLegalHold.id } }),
      1,
    );
    assert.equal(
      await prisma.privacyRequest.count({ where: { id: freshRequest.id } }),
      1,
    );
    const allRuns = await prisma.retentionRun.findMany({
      where: { policyId: policy.id },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    assert.equal(allRuns.length, 2);
    assert.equal(allRuns[0].mode, "dry_run");
    assert.equal(allRuns[1].mode, "execute");
    const executeAudit = await prisma.auditEvent.findFirstOrThrow({
      where: {
        eventType: "privacy.retention_run",
        entityId: allRuns[1].id,
      },
    });
    assert.equal((executeAudit.newValues as { mode?: string }).mode, "execute");

    // 4) Otro execute el mismo día se omite.
    const repeatExecute = await privacy.runScheduledRetention({
      now: new Date(now.getTime() + 15 * 60_000),
      mode: "execute",
    });
    assert.equal(repeatExecute.skippedReason, "already_ran");
    assert.equal(repeatExecute.runs.length, 0);
    assert.equal(
      await prisma.retentionRun.count({ where: { policyId: policy.id } }),
      2,
    );

    // La política desactivada nunca se ejecuta.
    assert.equal(
      await prisma.retentionRun.count({ where: { policyId: disabledPolicy.id } }),
      0,
    );

    // 5) Scheduler con RETENTION_SCHEDULER_MODE=off no ejecuta retención.
    process.env.SCHEDULER_MODE = "netlify";
    process.env.RETENTION_SCHEDULER_MODE = "off";
    const schedulerOff = await scheduler.runScheduler({
      mode: "netlify",
      now: new Date(now.getTime() + 20 * 60_000),
    });
    assert.equal(schedulerOff.ok, true);
    assert.equal(schedulerOff.retentionMode, "off");
    assert.equal(schedulerOff.retentionRuns, 0);
    assert.equal(schedulerOff.retentionMatched, 0);
    assert.equal(schedulerOff.retentionSkipped, "mode_off");
    assert.equal(schedulerOff.retentionError, undefined);
    assert.equal(
      await prisma.retentionRun.count({ where: { policyId: policy.id } }),
      2,
    );

    // 6) Un error de retención no rompe outbox/recordatorios y se reporta
    // sanitizado en el resultado del scheduler.
    delete process.env.RETENTION_SCHEDULER_MODE;
    const invalidPolicy = await prisma.retentionPolicy.create({
      data: {
        name: "Ámbito inválido",
        scope: "invalid_scope",
        retentionDays: 30,
        action: "delete",
        enabled: true,
        createdAt: now,
      },
      select: { id: true },
    });
    const schedulerWithError = await scheduler.runScheduler({
      mode: "netlify",
      now: new Date(now.getTime() + 25 * 60_000),
    });
    assert.equal(schedulerWithError.ok, true);
    assert.match(schedulerWithError.retentionError ?? "", /ámbito de retención/i);
    assert.equal(
      schedulerWithError.retentionError?.includes("cliente@example.test"),
      false,
    );
    assert.equal(
      (await prisma.retentionPolicy.findUnique({ where: { id: invalidPolicy.id } }))
        ?.id,
      invalidPolicy.id,
    );
  } finally {
    if (savedEnv.RETENTION_SCHEDULER_MODE === undefined) {
      delete process.env.RETENTION_SCHEDULER_MODE;
    } else {
      process.env.RETENTION_SCHEDULER_MODE = savedEnv.RETENTION_SCHEDULER_MODE;
    }
    if (savedEnv.SCHEDULER_MODE === undefined) {
      delete process.env.SCHEDULER_MODE;
    } else {
      process.env.SCHEDULER_MODE = savedEnv.SCHEDULER_MODE;
    }
  }
});
