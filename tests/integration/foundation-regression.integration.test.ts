import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
// @ts-expect-error pg no incluye declaraciones de tipos en este proyecto.
import { Client } from "pg";

import { verifyMigrationData } from "../../scripts/lib/migration-verification";
import { localTimeToInstant } from "../../src/domain/availability";
import { calculateAvailabilityForStaff } from "../../src/domain/availability-engine";
import {
  applyMigrations,
  BASELINE_MIGRATION,
  CLEAN_NOW,
  CLEAN_TIMEZONE,
  createTempDatabase,
  dropTempDatabase,
  dumpDatabase,
  listMigrationNames,
  restoreDatabase,
  seedCleanFixture,
  snapshotClean,
} from "./helpers/foundation-regression";

function createSchemaPrisma(databaseUrl: string): PrismaClient {
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString: databaseUrl }),
  });
}

test("BC-FND-04: línea base limpia, invariantes por modalidad, constraints y restore drill", async () => {
  const baseUrl = process.env.DATABASE_URL;
  if (!baseUrl) throw new Error("Falta DATABASE_URL.");
  const tag = randomUUID().replaceAll("-", "").slice(0, 8);
  const databases = {
    source: `booking_fnd_clean_src_${tag}`,
    restore: `booking_fnd_clean_rst_${tag}`,
  };
  const createdDatabases: string[] = [];
  const tempDir = mkdtempSync(join(tmpdir(), "booking-fnd-clean-"));
  let source: InstanceType<typeof Client> | null = null;
  let restored: InstanceType<typeof Client> | null = null;
  let prismaSource: PrismaClient | null = null;

  try {
    const migrations = listMigrationNames();
    assert.ok(
      migrations.includes(BASELINE_MIGRATION),
      "La línea base 1.0 debe existir en prisma/migrations.",
    );

    const sourceUrl = await createTempDatabase(baseUrl, databases.source);
    createdDatabases.push(databases.source);
    source = new Client({ connectionString: sourceUrl });
    await source.connect();
    await applyMigrations(source, migrations);

    const fixture = await seedCleanFixture(source);
    const preSnapshot = await snapshotClean(source);

    // 1) Verificación estructural y de invariantes sobre el esquema limpio.
    const report = await verifyMigrationData(source);
    assert.equal(report.ok, true, JSON.stringify(report.issues));
    assert.deepEqual(report.issues, []);
    assert.deepEqual(report.constraints.missingConstraints, []);
    assert.deepEqual(report.constraints.missingIndexes, []);
    assert.deepEqual(report.constraints.missingTriggers, []);

    assert.equal(report.counts.Booking, 7);
    assert.equal(report.counts.BookingItem, 8);
    assert.equal(report.counts.StaffAllocation, 6);
    assert.equal(report.counts.BookingEnvelope, 7);
    assert.equal(report.counts.BookingGap, 1);
    assert.equal(report.counts.Hold, 1);
    assert.equal(report.counts.StaffService, 3);
    assert.equal(report.counts.Pack, 1);
    assert.equal(report.counts.ResourceExclusiveAllocation, 1);
    assert.equal(report.counts.ResourceSharedUsage, 1);
    assert.equal(report.counts.GroupSession, 1);
    assert.equal(report.counts.GroupSessionEnrollment, 1);
    assert.equal(report.counts.GroupSessionSeat, 2);
    assert.equal(report.counts.Series, 1);
    assert.equal(report.counts.WaitlistEntry, 1);
    assert.equal(report.counts.CustomerContact, 6);

    assert.equal(report.sums.bookingPriceCents, 28_000);
    assert.equal(report.sums.bookingItemPriceCents, 30_500);
    assert.equal(report.sums.nonCancelledBookingItemPriceCents, 28_000);
    assert.equal(report.sums.bookingPriceCents, report.sums.nonCancelledBookingItemPriceCents);

    // 2) Constraints vigentes: GiST, CHECK, unicidad parcial y CHECK de estado.
    await assert.rejects(
      source.query(
        `INSERT INTO "StaffAllocation"
          ("id","bookingId","bookingItemId","staffId","occupiedFrom","occupiedUntil","updatedAt")
         VALUES ($1,$2,$3,$4,$5,$6,NOW())`,
        [
          `sa-overlap-${tag}`,
          fixture.bookingIds.simple,
          `bi-simple-${fixture.suffix}`,
          fixture.staffId,
          localTimeToInstant(fixture.date, 10 * 60, CLEAN_TIMEZONE),
          localTimeToInstant(fixture.date, 10 * 60 + 10, CLEAN_TIMEZONE),
        ],
      ),
      /StaffAllocation_staff_no_overlap/,
    );
    const releasedOverlap = await source.query(
      `INSERT INTO "StaffAllocation"
        ("id","bookingId","bookingItemId","staffId","occupiedFrom","occupiedUntil",
         "releasedAt","releaseReason","updatedAt")
       VALUES ($1,$2,$3,$4,$5,$6,$7,'historical_fixture',NOW())
       RETURNING "id"`,
      [
        `sa-released-${tag}`,
        fixture.bookingIds.simple,
        `bi-simple-${fixture.suffix}`,
        fixture.staffId,
        localTimeToInstant(fixture.date, 10 * 60, CLEAN_TIMEZONE),
        localTimeToInstant(fixture.date, 10 * 60 + 10, CLEAN_TIMEZONE),
        CLEAN_NOW,
      ],
    );
    assert.equal(releasedOverlap.rows.length, 1);
    await source.query(`DELETE FROM "StaffAllocation" WHERE "id" = $1`, [
      `sa-released-${tag}`,
    ]);
    await assert.rejects(
      source.query(
        `INSERT INTO "ResourceExclusiveAllocation"
          ("id","resourceId","bookingId","bookingItemId","occupiedFrom","occupiedUntil","updatedAt")
         VALUES ($1,$2,$3,$4,$5,$6,NOW())`,
        [
          `rea-overlap-${tag}`,
          fixture.resourceExclusiveId,
          fixture.bookingIds.resourceOnly,
          `bi-res-${fixture.suffix}`,
          localTimeToInstant(fixture.date, 10 * 60, CLEAN_TIMEZONE),
          localTimeToInstant(fixture.date, 10 * 60 + 30, CLEAN_TIMEZONE),
        ],
      ),
      /ResourceExclusiveAllocation_resource_no_overlap/,
    );
    await assert.rejects(
      source.query(
        `INSERT INTO "Booking"
          ("id","reference","customerId","priceCents","commercialStatus",
           "fulfillmentStatus","currency","policySnapshot","updatedAt")
         VALUES ($1,$2,$3,0,'pending','completed','EUR','{}'::jsonb,NOW())`,
        [
          `bk-badpair-${tag}`,
          `BADPAIR-${tag.toUpperCase()}`,
          fixture.customerIds.primary,
        ],
      ),
      /Booking_valid_values/,
    );
    await assert.rejects(
      source.query(
        `INSERT INTO "BookingItem"
          ("id","bookingId","serviceId","staffId","order","startsAt","endsAt",
           "durationMinutes","priceCents","currency","serviceNameSnapshot",
           "staffNameSnapshot","policySnapshot","updatedAt")
         VALUES ($1,$2,$3,$4,9,$5,$6,40,-1,'EUR','Corte limpio','Ana Limpia','{}'::jsonb,NOW())`,
        [
          `bi-invalid-${tag}`,
          fixture.bookingIds.simple,
          fixture.serviceId,
          fixture.staffId,
          localTimeToInstant(fixture.date, 10 * 60, CLEAN_TIMEZONE),
          localTimeToInstant(fixture.date, 10 * 60 + 40, CLEAN_TIMEZONE),
        ],
      ),
      /BookingItem_valid_values/,
    );
    await assert.rejects(
      source.query(
        `UPDATE "BookingEnvelope"
         SET "envelopeFrom" = "envelopeUntil"
         WHERE "bookingId" = $1`,
        [fixture.bookingIds.simple],
      ),
      /BookingEnvelope_valid_range/,
    );
    await assert.rejects(
      source.query(
        `UPDATE "BookingGap" SET "endsAt" = "startsAt" WHERE "id" = $1`,
        [fixture.gapId],
      ),
      /BookingGap_valid_range/,
    );
    await assert.rejects(
      source.query(
        `INSERT INTO "Hold"
          ("id","staffId","startsAt","endsAt","expiresAt","updatedAt")
         VALUES ($1,$2,$3,$3,$4,NOW())`,
        [
          `hold-invalid-${tag}`,
          fixture.staffId,
          localTimeToInstant(fixture.date, 18 * 60, CLEAN_TIMEZONE),
          new Date("2030-01-01T00:00:00.000Z"),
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
    await assert.rejects(
      source.query(
        `INSERT INTO "CustomerContact"
          ("id","customerId","type","value","isPrimary","updatedAt")
         VALUES ($1,$2,'phone',$3,true,NOW())`,
        [
          `cc-dup-primary-${tag}`,
          fixture.customerIds.primary,
          `+34600999${tag.slice(0, 3)}`,
        ],
      ),
      /CustomerContact_one_primary_per_type_idx/,
    );

    // 3) Disponibilidad: envelope no bloquea; solo allocations y gaps no liberados
    // (y holds/ausencias/bloqueos/cierres) ocupan. El allocation liberado no ocupa.
    const preBackup = join(tempDir, "clean-pre.dump");
    dumpDatabase(sourceUrl, preBackup);

    prismaSource = createSchemaPrisma(sourceUrl);
    const slots = await calculateAvailabilityForStaff(prismaSource, {
      date: fixture.date,
      serviceId: fixture.serviceId,
      service: {
        durationMinutes: 40,
        bufferBeforeMinutes: 0,
        bufferAfterMinutes: 10,
      },
      staffIds: [fixture.staffId],
      settings: fixture.settings,
      now: CLEAN_NOW,
    });
    const slotAt = (minute: number) =>
      slots.find(
        (slot) =>
          slot.startsAt.getTime() ===
          localTimeToInstant(fixture.date, minute, CLEAN_TIMEZONE).getTime(),
      );
    assert.equal(
      slotAt(10 * 60),
      undefined,
      "La allocation activa de la reserva simple debe bloquear la franja.",
    );
    assert.equal(
      slotAt(15 * 60),
      undefined,
      "El BookingGap no liberado debe bloquear la franja.",
    );
    assert.ok(
      slotAt(15 * 60 + 30),
      "Dentro del BookingEnvelope pero fuera de allocation/gap la franja debe estar libre: el envelope no bloquea.",
    );
    assert.ok(
      slotAt(16 * 60),
      "La allocation liberada de la reserva cancelada no debe bloquear, y su envelope tampoco.",
    );
    assert.equal(
      slotAt(17 * 60),
      undefined,
      "El hold activo no vencido debe bloquear la franja.",
    );

    // 4) El verificador detecta deriva de importe y vuelve a verde al corregir.
    const simpleItem = await source.query(
      `SELECT "id" FROM "BookingItem" WHERE "bookingId" = $1 AND "order" = 1`,
      [fixture.bookingIds.simple],
    );
    const simpleItemId = String(simpleItem.rows[0]?.id);
    await source.query(
      `UPDATE "BookingItem" SET "priceCents" = "priceCents" + 1 WHERE "id" = $1`,
      [simpleItemId],
    );
    const broken = await verifyMigrationData(source);
    assert.equal(broken.ok, false);
    assert.ok(
      broken.issues.some(
        (issue) => issue.code === "bookingPriceMismatch" && issue.count >= 1,
      ),
    );
    await source.query(
      `UPDATE "BookingItem" SET "priceCents" = "priceCents" - 1 WHERE "id" = $1`,
      [simpleItemId],
    );
    const fixed = await verifyMigrationData(source);
    assert.equal(fixed.ok, true, JSON.stringify(fixed.issues));
    assert.deepEqual(await snapshotClean(source), preSnapshot);

    // 5) Restore drill: copia restaurada en base nueva conserva esquema e invariantes.
    const restoreUrl = await createTempDatabase(baseUrl, databases.restore);
    createdDatabases.push(databases.restore);
    restoreDatabase(restoreUrl, preBackup);
    restored = new Client({ connectionString: restoreUrl });
    await restored.connect();
    const restoredReport = await verifyMigrationData(restored);
    assert.equal(restoredReport.ok, true, JSON.stringify(restoredReport.issues));
    assert.deepEqual(restoredReport.counts, report.counts);
    assert.deepEqual(restoredReport.sums, report.sums);
    assert.deepEqual(await snapshotClean(restored), preSnapshot);
  } finally {
    await prismaSource?.$disconnect().catch(() => undefined);
    await source?.end().catch(() => undefined);
    await restored?.end().catch(() => undefined);
    rmSync(tempDir, { recursive: true, force: true });
    for (const name of createdDatabases) {
      await dropTempDatabase(baseUrl, name).catch(() => undefined);
    }
  }
});
