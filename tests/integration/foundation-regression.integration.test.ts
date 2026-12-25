import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
// @ts-expect-error pg no incluye declaraciones de tipos en este proyecto.
import { Client } from "pg";

import { localTimeToInstant } from "../../src/domain/availability";
import { calculateAvailabilityForStaff } from "../../src/domain/availability-engine";
import { verifyMigrationData } from "../../scripts/lib/migration-verification";
import {
  createTempDatabase,
  dropTempDatabase,
  dumpDatabase,
  LEGACY_NOW,
  LEGACY_TIMEZONE,
  legacyAvailability,
  loadLegacyAvailabilityInput,
  restoreDatabase,
  seedLegacyFixture,
  snapshotLegacy,
  type LegacyFixture,
} from "./helpers/foundation-regression";

const FOUNDATION_MIGRATION = "20261225220000_foundation_schema";

function applyMigrations(
  db: { query(sql: string): Promise<unknown> },
  names: readonly string[],
): Promise<void> {
  return (async () => {
    const migrationsDir = join(process.cwd(), "prisma", "migrations");
    for (const name of names) {
      const sql = readFileSync(join(migrationsDir, name, "migration.sql"), "utf8");
      await db.query(sql);
    }
  })();
}

function slotKey(slot: {
  staffId: string;
  startsAt: Date | string;
  endsAt: Date | string;
  occupiedUntil: Date | string;
}) {
  return {
    staffId: slot.staffId,
    startsAt:
      slot.startsAt instanceof Date
        ? slot.startsAt.toISOString()
        : slot.startsAt,
    endsAt: slot.endsAt instanceof Date ? slot.endsAt.toISOString() : slot.endsAt,
    occupiedUntil:
      slot.occupiedUntil instanceof Date
        ? slot.occupiedUntil.toISOString()
        : slot.occupiedUntil,
  };
}

async function availabilityFromEngine(
  prisma: PrismaClient,
  fixture: LegacyFixture,
) {
  const slots = await calculateAvailabilityForStaff(prisma, {
    date: fixture.date,
    serviceId: fixture.serviceId,
    service: {
      durationMinutes: fixture.service1.durationMinutes,
      bufferMinutes: fixture.service1.bufferMinutes,
      bufferBeforeMinutes: 0,
      bufferAfterMinutes: fixture.service1.bufferMinutes,
    },
    staffIds: [fixture.staffId],
    settings: fixture.settings,
    now: LEGACY_NOW,
  });
  return slots.map(slotKey);
}

function createSchemaPrisma(databaseUrl: string): PrismaClient {
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString: databaseUrl }),
  });
}

test("BC-FND-04: fixture legacy completa migra sin pérdida, conserva disponibilidad/auditoría y ensaya restore y rollback", async () => {
  const baseUrl = process.env.DATABASE_URL;
  if (!baseUrl) throw new Error("Falta DATABASE_URL.");
  const tag = randomUUID().replaceAll("-", "").slice(0, 8);
  const databases = {
    source: `booking_fnd_src_${tag}`,
    restore: `booking_fnd_rst_${tag}`,
    rollback: `booking_fnd_rbk_${tag}`,
  };
  const createdDatabases: string[] = [];
  const tempDir = mkdtempSync(join(tmpdir(), "booking-fnd-"));
  let source: InstanceType<typeof Client> | null = null;
  let restored: InstanceType<typeof Client> | null = null;
  let rolledBack: InstanceType<typeof Client> | null = null;
  let prismaSource: PrismaClient | null = null;
  let prismaRestored: PrismaClient | null = null;

  try {
    const migrationsDir = join(process.cwd(), "prisma", "migrations");
    const migrations = readdirSync(migrationsDir)
      .filter((name) => /^\d+_/.test(name))
      .sort();
    const beforeFoundation = migrations.filter(
      (name) => name < FOUNDATION_MIGRATION,
    );
    const fromFoundation = migrations.filter(
      (name) => name >= FOUNDATION_MIGRATION,
    );
    assert.ok(beforeFoundation.length > 0);
    assert.ok(fromFoundation.includes(FOUNDATION_MIGRATION));
    assert.ok(
      fromFoundation.includes("20261225230000_catalog_resources"),
      "El fixture debe aplicar también la migración de catálogo/StaffService.",
    );

    const sourceUrl = await createTempDatabase(baseUrl, databases.source);
    createdDatabases.push(databases.source);
    source = new Client({ connectionString: sourceUrl });
    await source.connect();
    await applyMigrations(source, beforeFoundation);

    const fixture = await seedLegacyFixture(source);
    const preMigration = await snapshotLegacy(source);
    const preExpectedSlots = legacyAvailability(
      await loadLegacyAvailabilityInput(source, fixture),
    );
    assert.ok(preExpectedSlots.length > 0);
    const cancelledSlot = localTimeToInstant(
      fixture.date,
      13 * 60,
      LEGACY_TIMEZONE,
    ).toISOString();
    assert.ok(
      preExpectedSlots.some((slot) => slot.startsAt === cancelledSlot),
      "La reserva cancelada legacy no debe bloquear una franja libre.",
    );

    const preBackup = join(tempDir, "pre-migration.dump");
    dumpDatabase(sourceUrl, preBackup);

    await applyMigrations(source, fromFoundation);

    // 1) Ningún dato legacy existente cambia de conteo, importe ni contenido.
    const postMigration = await snapshotLegacy(source);
    assert.deepEqual(postMigration, preMigration);

    // 2) Backfill honesto completo y trazable.
    const backfill = await source.query(`
      SELECT
        (SELECT count(*)::int FROM "BookingItem") AS items,
        (SELECT count(*)::int FROM "BookingItem" WHERE "snapshotStatus" = 'legacy_incomplete') AS legacy_items,
        (SELECT count(*)::int FROM "BookingEnvelope") AS envelopes,
        (SELECT count(*)::int FROM "BookingEnvelope" WHERE "snapshotStatus" = 'legacy_incomplete' AND "gapMinutes" = 0) AS legacy_envelopes,
        (SELECT count(*)::int FROM "StaffAllocation") AS allocations,
        (SELECT count(*)::int FROM "StaffAllocation" WHERE "releasedAt" IS NOT NULL AND "releaseReason" = 'legacy_cancelled') AS released_cancelled,
        (SELECT count(*)::int FROM "StaffService" WHERE "enabled" = true) AS staff_services,
        (SELECT count(*)::int FROM "StaffService" WHERE "archivedAt" IS NULL) AS active_staff_services,
        (SELECT count(*)::int FROM "Service" WHERE "bufferBeforeMinutes" = 0 AND "bookableOnline" = true AND "archivedAt" IS NULL AND "translations" = '{}'::jsonb) AS migrated_services,
        (SELECT count(*)::int FROM "Staff" WHERE "archivedAt" IS NULL) AS migrated_staff,
        (SELECT count(*)::int FROM "AuditEvent") AS audit_events,
        (SELECT to_regclass('public."AuditEvent"') IS NOT NULL) AS audit_table
    `);
    assert.deepEqual(backfill.rows[0], {
      items: 7,
      legacy_items: 7,
      envelopes: 7,
      legacy_envelopes: 7,
      allocations: 7,
      released_cancelled: 1,
      staff_services: 3,
      active_staff_services: 3,
      migrated_services: 2,
      migrated_staff: 2,
      audit_events: 0,
      audit_table: true,
    });

    const legacyDetails = await source.query(
      `SELECT i."priceCents", i."durationMinutes", i."bufferBeforeMinutes",
              i."bufferAfterMinutes", i."gapMinutes", i."serviceNameSnapshot",
              i."staffNameSnapshot", i."currency", i."originalStartsAt",
              i."fulfillment"::text AS fulfillment,
              e."envelopeFrom", e."envelopeUntil",
              a."occupiedFrom", a."occupiedUntil", a."releasedAt", a."releaseReason"
       FROM "Booking" b
       JOIN "BookingItem" i ON i."bookingId" = b."id" AND i."order" = 1
       JOIN "BookingEnvelope" e ON e."bookingId" = b."id"
       JOIN "StaffAllocation" a ON a."bookingId" = b."id"
       WHERE b."id" = $1`,
      [fixture.bookingIds.confirmed],
    );
    assert.equal(legacyDetails.rows.length, 1);
    const confirmedDetails = legacyDetails.rows[0];
    assert.equal(confirmedDetails.priceCents, 2500);
    assert.equal(confirmedDetails.durationMinutes, 40);
    assert.equal(confirmedDetails.bufferBeforeMinutes, 0);
    assert.equal(confirmedDetails.bufferAfterMinutes, 10);
    assert.equal(confirmedDetails.gapMinutes, 0);
    assert.equal(confirmedDetails.serviceNameSnapshot, null);
    assert.equal(confirmedDetails.staffNameSnapshot, null);
    assert.equal(confirmedDetails.currency, null);
    assert.equal(confirmedDetails.originalStartsAt, null);
    assert.equal(confirmedDetails.fulfillment, "scheduled");

    const cancelledDetails = await source.query(
      `SELECT a."releasedAt", a."releaseReason", i."fulfillment"::text AS fulfillment
       FROM "Booking" b
       JOIN "BookingItem" i ON i."bookingId" = b."id" AND i."order" = 1
       JOIN "StaffAllocation" a ON a."bookingId" = b."id"
       WHERE b."id" = $1`,
      [fixture.bookingIds.cancelled],
    );
    assert.ok(cancelledDetails.rows[0].releasedAt);
    assert.equal(cancelledDetails.rows[0].releaseReason, "legacy_cancelled");
    assert.equal(cancelledDetails.rows[0].fulfillment, "cancelled");

    // 3) Contactos compartidos y eventos/notificaciones conservados.
    const sharedContacts = await source.query(
      `SELECT count(*)::int AS count FROM "CustomerContact"
       WHERE "type" = 'phone' AND "value" = $1 AND "isPrimary" = true`,
      [fixture.sharedPhone],
    );
    assert.equal(sharedContacts.rows[0].count, 2);
    const auditLegacy = await source.query(
      `SELECT
         (SELECT count(*)::int FROM "BookingEvent") AS events,
         (SELECT count(*)::int FROM "NotificationMessage") AS notifications`,
    );
    assert.deepEqual(auditLegacy.rows[0], {
      events: preMigration.counts.BookingEvent,
      notifications: preMigration.counts.NotificationMessage,
    });

    // 4) Verificación operativa de conteos/importes/constraints/triggers.
    const report = await verifyMigrationData(source);
    assert.equal(report.ok, true, JSON.stringify(report.issues));
    assert.equal(report.issues.length, 0);
    assert.equal(report.counts.Booking, 7);
    assert.equal(report.counts.BookingItem, 7);
    assert.equal(report.counts.StaffAllocation, 7);
    assert.equal(report.sums.legacyBookingPriceCents, 21_000);
    assert.equal(report.sums.legacyBookingItemPriceCents, 21_000);
    assert.equal(report.sums.legacyBookingPriceCents, report.sums.bookingPriceCents);
    assert.deepEqual(report.constraints.missingConstraints, []);
    assert.deepEqual(report.constraints.missingIndexes, []);
    assert.deepEqual(report.constraints.missingTriggers, []);

    // 5) Equivalencia de disponibilidad: motor nuevo (allocation/envelope) vs
    // oráculo legacy (Booking) sobre los mismos datos migrados.
    prismaSource = createSchemaPrisma(sourceUrl);
    assert.deepEqual(
      await availabilityFromEngine(prismaSource, fixture),
      preExpectedSlots,
    );

    // 6) Las constraints nuevas siguen rechazando datos inválidos tras migrar.
    const itemRow = await source.query(
      `SELECT "id" FROM "BookingItem" WHERE "bookingId" = $1 AND "order" = 1`,
      [fixture.bookingIds.confirmed],
    );
    const confirmedItemId = String(itemRow.rows[0].id);
    const confirmedStart = localTimeToInstant(
      fixture.date,
      11 * 60,
      LEGACY_TIMEZONE,
    );
    await assert.rejects(
      source.query(
        `INSERT INTO "StaffAllocation"
          ("id","bookingId","bookingItemId","staffId","occupiedFrom","occupiedUntil","updatedAt")
         VALUES ($1,$2,$3,$4,$5,$6,NOW())`,
        [
          `sa-overlap-${tag}`,
          fixture.bookingIds.confirmed,
          confirmedItemId,
          fixture.staffId,
          new Date(confirmedStart.getTime() + 5 * 60_000),
          new Date(confirmedStart.getTime() + 25 * 60_000),
        ],
      ),
      /StaffAllocation_staff_no_overlap/,
    );
    await assert.rejects(
      source.query(
        `INSERT INTO "Booking"
          ("id","reference","customerId","staffId","serviceId","startsAt","endsAt",
           "occupiedUntil","durationMinutes","priceCents","bufferMinutes","status","source","updatedAt")
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,40,2500,10,'confirmed','manual',NOW())`,
        [
          `bk-overlap-${tag}`,
          `LEG-OVERLAP-${tag.toUpperCase()}`,
          fixture.customerIds.primary,
          fixture.staffId,
          fixture.serviceId,
          confirmedStart,
          new Date(confirmedStart.getTime() + 40 * 60_000),
          new Date(confirmedStart.getTime() + 50 * 60_000),
        ],
      ),
      /Booking_staff_no_overlap/,
    );
    await assert.rejects(
      source.query(
        `INSERT INTO "BookingItem"
          ("id","bookingId","serviceId","staffId","order","startsAt","endsAt",
           "durationMinutes","priceCents","updatedAt")
         VALUES ($1,$2,$3,$4,2,$5,$6,40,-1,NOW())`,
        [
          `bi-invalid-${tag}`,
          fixture.bookingIds.confirmed,
          fixture.serviceId,
          fixture.staffId,
          confirmedStart,
          new Date(confirmedStart.getTime() + 40 * 60_000),
        ],
      ),
      /BookingItem_valid_values/,
    );
    await assert.rejects(
      source.query(
        `INSERT INTO "Hold"
          ("id","staffId","startsAt","endsAt","expiresAt","updatedAt")
         VALUES ($1,$2,$3,$3,$4,NOW())`,
        [
          `hold-invalid-${tag}`,
          fixture.staffId,
          confirmedStart,
          new Date(confirmedStart.getTime() + 60 * 60_000),
        ],
      ),
      /Hold_valid_range/,
    );
    await assert.rejects(
      source.query(
        `INSERT INTO "ServiceVariant"
          ("id","serviceId","name","slug","priceCents","updatedAt")
         VALUES ($1,$2,'Inválida',$3,-1,NOW())`,
        [`var-invalid-${tag}`, fixture.serviceId, `var-invalid-${tag}`],
      ),
      /ServiceVariant_valid_values/,
    );
    await assert.rejects(
      source.query(
        `INSERT INTO "Pack"
          ("id","name","slug","pricingMode","fixedPriceCents","updatedAt")
         VALUES ($1,'Pack inválido',$2,'fixed',NULL,NOW())`,
        [`pack-invalid-${tag}`, `pack-invalid-${tag}`],
      ),
      /Pack_valid_pricing/,
    );
    await assert.rejects(
      source.query(
        `INSERT INTO "Resource"
          ("id","name","slug","kind","capacity","updatedAt")
         VALUES ($1,'Shared inválido',$2,'shared',0,NOW())`,
        [`res-invalid-${tag}`, `res-invalid-${tag}`],
      ),
      /Resource_valid_capacity/,
    );
    await assert.rejects(
      source.query(
        `INSERT INTO "StaffService" ("id","staffId","serviceId","updatedAt")
         VALUES ($1,$2,$3,NOW())`,
        [`ss-dup-${tag}`, fixture.staffId, fixture.serviceId],
      ),
      /StaffService_staffId_serviceId_key/,
    );

    // 7) El verificador detecta deriva de importes legacy y vuelve a verde al corregir.
    await source.query(
      `UPDATE "BookingItem" SET "priceCents" = "priceCents" + 1 WHERE "id" = $1`,
      [confirmedItemId],
    );
    const broken = await verifyMigrationData(source);
    assert.equal(broken.ok, false);
    assert.ok(
      broken.issues.some(
        (issue) => issue.code === "legacyItemMismatch" && issue.count >= 1,
      ),
    );
    await source.query(
      `UPDATE "BookingItem" SET "priceCents" = "priceCents" - 1 WHERE "id" = $1`,
      [confirmedItemId],
    );
    assert.equal((await verifyMigrationData(source)).ok, true);

    // 8) Restore drill: copia post-migración restaurada en una base nueva.
    const postBackup = join(tempDir, "post-migration.dump");
    dumpDatabase(sourceUrl, postBackup);
    const restoredUrl = await createTempDatabase(baseUrl, databases.restore);
    createdDatabases.push(databases.restore);
    restoreDatabase(restoredUrl, postBackup);
    restored = new Client({ connectionString: restoredUrl });
    await restored.connect();
    const restoredReport = await verifyMigrationData(restored);
    assert.equal(restoredReport.ok, true, JSON.stringify(restoredReport.issues));
    assert.deepEqual(restoredReport.counts, report.counts);
    assert.deepEqual(restoredReport.sums, report.sums);
    assert.deepEqual(await snapshotLegacy(restored), postMigration);
    prismaRestored = createSchemaPrisma(restoredUrl);
    assert.deepEqual(
      await availabilityFromEngine(prismaRestored, fixture),
      preExpectedSlots,
    );

    // 9) Rollback probado: restaurar la copia previa devuelve el esquema legacy
    // íntegro (sin tablas H2) y los mismos datos/franjas.
    const rollbackUrl = await createTempDatabase(baseUrl, databases.rollback);
    createdDatabases.push(databases.rollback);
    restoreDatabase(rollbackUrl, preBackup);
    rolledBack = new Client({ connectionString: rollbackUrl });
    await rolledBack.connect();
    assert.deepEqual(await snapshotLegacy(rolledBack), preMigration);
    const legacyTables = await rolledBack.query(
      `SELECT
         to_regclass('public."BookingItem"') AS booking_item,
         to_regclass('public."StaffAllocation"') AS staff_allocation,
         to_regclass('public."StaffService"') AS staff_service`,
    );
    assert.deepEqual(legacyTables.rows[0], {
      booking_item: null,
      staff_allocation: null,
      staff_service: null,
    });
    assert.deepEqual(
      legacyAvailability(await loadLegacyAvailabilityInput(rolledBack, fixture)),
      preExpectedSlots,
    );
  } finally {
    await prismaSource?.$disconnect().catch(() => undefined);
    await prismaRestored?.$disconnect().catch(() => undefined);
    await source?.end().catch(() => undefined);
    await restored?.end().catch(() => undefined);
    await rolledBack?.end().catch(() => undefined);
    rmSync(tempDir, { recursive: true, force: true });
    for (const name of createdDatabases) {
      await dropTempDatabase(baseUrl, name).catch(() => undefined);
    }
  }
});
