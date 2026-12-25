import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { Temporal } from "@js-temporal/polyfill";
// @ts-expect-error pg no incluye declaraciones de tipos en este proyecto.
import { Client } from "pg";

import { dateInTimeZone, localTimeToInstant } from "../../src/domain/availability";
import { createBooking } from "../../src/domain/bookings";
import {
  cancelCustomerBooking,
  rescheduleCustomerBooking,
} from "../../src/domain/customer-bookings";
import { prisma } from "../../src/lib/prisma";

test("BC-FND-01: crear/reschedule/cancelar mantiene BookingItem, StaffAllocation y envelope sincronizados", async () => {
  const previousSettings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  const previousHours = await prisma.businessHour.findMany();
  const suffix = randomUUID().slice(0, 8);
  let serviceId = "";
  let staffId = "";
  let customerId = "";
  let bookingId = "";
  try {
    await prisma.businessHour.deleteMany();
    await prisma.businessSettings.upsert({
      where: { id: 1 },
      update: {
        timezone: "Europe/Madrid",
        slotMinutes: 15,
        minLeadMinutes: 0,
        maxLeadDays: 365,
        gapMinutes: 5,
        autoConfirm: true,
        allowCancellation: true,
        allowRescheduling: true,
        cancellationMinutes: 60,
        reschedulingMinutes: 60,
        currency: "EUR",
      },
      create: {
        id: 1,
        name: "Foundation test",
        timezone: "Europe/Madrid",
        slotMinutes: 15,
        minLeadMinutes: 0,
        maxLeadDays: 365,
        gapMinutes: 5,
        autoConfirm: true,
        allowCancellation: true,
        allowRescheduling: true,
        cancellationMinutes: 60,
        reschedulingMinutes: 60,
        currency: "EUR",
      },
    });
    const date = dateInTimeZone(new Date(Date.now() + 7 * 86_400_000), "Europe/Madrid");
    const dayOfWeek = Temporal.PlainDate.from(date).dayOfWeek % 7;
    await prisma.businessHour.create({
      data: { dayOfWeek, opensMinute: 3 * 60, closesMinute: 6 * 60 },
    });
    const service = await prisma.service.create({
      data: {
        name: `Foundation servicio ${suffix}`,
        slug: `foundation-${suffix}`,
        priceCents: 2100,
        durationMinutes: 30,
        bufferMinutes: 10,
      },
      select: { id: true, name: true },
    });
    serviceId = service.id;
    const staff = await prisma.staff.create({
      data: {
        firstName: "Fund",
        lastName: suffix,
        services: { connect: { id: service.id } },
      },
      select: { id: true },
    });
    staffId = staff.id;
    const customer = await prisma.customer.create({
      data: {
        firstName: "Cliente",
        lastName: suffix,
        phone: `+3463${Math.floor(1000000 + Math.random() * 8999999)}`,
        email: `foundation-${suffix}@example.test`,
      },
      select: { id: true },
    });
    customerId = customer.id;

    const now = new Date();
    const startsAt = localTimeToInstant(date, 3 * 60, "Europe/Madrid");
    const movedAt = localTimeToInstant(date, 3 * 60 + 30, "Europe/Madrid");
    const booking = await createBooking(
      {
        customerId,
        staffId,
        serviceId,
        startsAt,
        source: "online",
        actor: { type: "customer", userId: "user-foundation" },
      },
      now,
    );
    bookingId = booking.id;
    const item = await prisma.bookingItem.findFirstOrThrow({
      where: { bookingId: booking.id, order: 1 },
    });
    assert.equal(item.snapshotStatus, "complete");
    assert.equal(item.priceCents, 2100);
    assert.equal(item.durationMinutes, 30);
    assert.equal(item.bufferBeforeMinutes, 0);
    assert.equal(item.bufferAfterMinutes, 10);
    assert.equal(item.gapMinutes, 5);
    assert.equal(item.currency, "EUR");
    assert.equal(item.serviceNameSnapshot, service.name);
    assert.equal(item.staffNameSnapshot, `Fund ${suffix}`);
    assert.equal(item.fulfillment, "scheduled");
    assert.equal(item.originalStartsAt?.getTime(), startsAt.getTime());
    const allocation = await prisma.staffAllocation.findFirstOrThrow({
      where: { bookingId: booking.id, releasedAt: null },
    });
    assert.equal(allocation.bookingItemId, item.id);
    assert.equal(allocation.staffId, staffId);
    assert.equal(allocation.occupiedFrom.getTime(), startsAt.getTime());
    assert.equal(
      allocation.occupiedUntil.getTime(),
      booking.endsAt.getTime() + 10 * 60_000,
    );
    const envelope = await prisma.bookingEnvelope.findUniqueOrThrow({
      where: { bookingId: booking.id },
    });
    assert.equal(envelope.snapshotStatus, "complete");
    assert.equal(envelope.gapMinutes, 5);
    assert.equal(envelope.envelopeUntil.getTime(), booking.occupiedUntil.getTime());
    assert.equal(booking.commercialStatus, "confirmed");
    assert.equal(booking.fulfillmentStatus, "scheduled");
    assert.equal(booking.version, 1);

    // GiST de StaffAllocation: un solape activo falla; liberado se permite como histórico.
    const overlapEnd = new Date(startsAt.getTime() + 10 * 60_000);
    await assert.rejects(
      prisma.staffAllocation.create({
        data: {
          bookingId: booking.id,
          bookingItemId: item.id,
          staffId,
          occupiedFrom: startsAt,
          occupiedUntil: overlapEnd,
        },
      }),
      /StaffAllocation_staff_no_overlap/,
    );
    const releasedOverlap = await prisma.staffAllocation.create({
      data: {
        bookingId: booking.id,
        bookingItemId: item.id,
        staffId,
        occupiedFrom: startsAt,
        occupiedUntil: overlapEnd,
        releasedAt: now,
        releaseReason: "historical_fixture",
      },
      select: { id: true },
    });
    await prisma.staffAllocation.delete({ where: { id: releasedOverlap.id } });

    // CHECK de Hold y trigger de estados legacy.
    await assert.rejects(
      prisma.hold.create({
        data: {
          staffId,
          startsAt,
          endsAt: startsAt,
          expiresAt: new Date(now.getTime() + 60_000),
        },
      }),
      /Hold_valid_range/,
    );
    const directBooking = await prisma.booking.create({
      data: {
        reference: `TR-${suffix.toUpperCase()}`,
        customerId,
        staffId,
        serviceId,
        startsAt: new Date(startsAt.getTime() + 2 * 3600_000),
        endsAt: new Date(startsAt.getTime() + 2.5 * 3600_000),
        occupiedUntil: new Date(startsAt.getTime() + 2.5 * 3600_000),
        durationMinutes: 30,
        priceCents: 2100,
        status: "in_progress",
        source: "manual",
      },
      select: { id: true, commercialStatus: true, fulfillmentStatus: true },
    });
    assert.equal(directBooking.commercialStatus, "confirmed");
    assert.equal(directBooking.fulfillmentStatus, "in_progress");
    await prisma.booking.delete({ where: { id: directBooking.id } });

    // Reprogramar actualiza item, allocation y envelope e incrementa versión.
    await rescheduleCustomerBooking({
      bookingId: booking.id,
      customerId,
      startsAt: movedAt,
      actorUserId: "user-foundation",
      now,
    });
    const movedBooking = await prisma.booking.findUniqueOrThrow({
      where: { id: booking.id },
    });
    assert.equal(movedBooking.version, 2);
    const movedItem = await prisma.bookingItem.findUniqueOrThrow({
      where: { id: item.id },
    });
    assert.equal(movedItem.startsAt.getTime(), movedAt.getTime());
    assert.equal(movedItem.originalStartsAt?.getTime(), startsAt.getTime());
    const movedAllocation = await prisma.staffAllocation.findUniqueOrThrow({
      where: { id: allocation.id },
    });
    assert.equal(movedAllocation.occupiedFrom.getTime(), movedAt.getTime());
    assert.equal(
      movedAllocation.occupiedUntil.getTime(),
      movedBooking.endsAt.getTime() + 10 * 60_000,
    );
    const movedEnvelope = await prisma.bookingEnvelope.findUniqueOrThrow({
      where: { bookingId: booking.id },
    });
    assert.equal(movedEnvelope.envelopeFrom.getTime(), movedAt.getTime());

    // Cancelar libera la allocation y actualiza fulfillment.
    await cancelCustomerBooking({
      bookingId: booking.id,
      customerId,
      reason: "Prueba cancelación",
      actorUserId: "user-foundation",
      now,
    });
    const cancelled = await prisma.booking.findUniqueOrThrow({
      where: { id: booking.id },
    });
    assert.equal(cancelled.commercialStatus, "cancelled");
    assert.equal(cancelled.fulfillmentStatus, "cancelled");
    const cancelledItem = await prisma.bookingItem.findUniqueOrThrow({
      where: { id: item.id },
    });
    assert.equal(cancelledItem.fulfillment, "cancelled");
    assert.ok(cancelledItem.cancelledAt);
    const released = await prisma.staffAllocation.findUniqueOrThrow({
      where: { id: allocation.id },
    });
    assert.ok(released.releasedAt);
    assert.equal(released.releaseReason, "Prueba cancelación");
  } finally {
    if (bookingId) {
      await prisma.booking.deleteMany({ where: { id: bookingId } });
    }
    if (staffId) {
      await prisma.booking.deleteMany({ where: { staffId } });
      await prisma.staff.deleteMany({ where: { id: staffId } });
    }
    if (serviceId) await prisma.service.deleteMany({ where: { id: serviceId } });
    if (customerId) await prisma.customer.deleteMany({ where: { id: customerId } });
    await prisma.businessHour.deleteMany();
    if (previousHours.length > 0) {
      await prisma.businessHour.createMany({ data: previousHours });
    }
    if (previousSettings) {
      const { id, createdAt, updatedAt, ...restore } = previousSettings;
      void id;
      void createdAt;
      void updatedAt;
      await prisma.businessSettings.update({
        where: { id: 1 },
        data: restore as never,
      });
    } else {
      await prisma.businessSettings.deleteMany({ where: { id: 1 } });
    }
  }
});

test("BC-FND-01: migración backfill honesto de reservas legacy en esquema aislado", async () => {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("Falta DATABASE_URL.");
  const schema = `foundation_legacy_${randomUUID().slice(0, 8)}`;
  const client = new Client({ connectionString });
  await client.connect();
  const migrationsDir = join(process.cwd(), "prisma", "migrations");
  const foundationMigration = "20261225220000_foundation_schema";
  try {
    await client.query(`CREATE SCHEMA "${schema}"`);
    await client.query(`SET search_path TO "${schema}", public`);
    const migrations = readdirSync(migrationsDir)
      .filter((name) => /^\d+_/.test(name))
      .sort();
    for (const name of migrations) {
      if (name >= foundationMigration) continue;
      const sql = readFileSync(join(migrationsDir, name, "migration.sql"), "utf8");
      await client.query(sql);
    }
    const serviceId = `svc-${randomUUID()}`;
    const staffId = `stf-${randomUUID()}`;
    const customerId = `cus-${randomUUID()}`;
    const activeId = `bk-active-${randomUUID()}`;
    const cancelledId = `bk-cancel-${randomUUID()}`;
    await client.query(
      `INSERT INTO "Service" ("id","name","slug","priceCents","durationMinutes","bufferMinutes","updatedAt")
       VALUES ($1,'Legacy corte',$2,2500,40,10,NOW())`,
      [serviceId, `legacy-${serviceId}`],
    );
    await client.query(
      `INSERT INTO "Staff" ("id","firstName","lastName","updatedAt")
       VALUES ($1,'Legacy','Staff',NOW())`,
      [staffId],
    );
    await client.query(
      `INSERT INTO "Customer" ("id","firstName","lastName","phone","updatedAt")
       VALUES ($1,'Legacy','Cliente','+34600000000',NOW())`,
      [customerId],
    );
    const start = new Date("2026-12-26T10:00:00.000Z");
    const end = new Date("2026-12-26T10:40:00.000Z");
    const occupiedUntil = new Date("2026-12-26T10:50:00.000Z");
    await client.query(
      `INSERT INTO "Booking"
        ("id","reference","customerId","staffId","serviceId","startsAt","endsAt","occupiedUntil",
         "durationMinutes","priceCents","bufferMinutes","status","source","updatedAt")
       VALUES
        ($1,$2,$3,$4,$5,$6,$7,$8,40,2500,10,'confirmed','online',NOW()),
        ($9,$10,$3,$4,$5,$6,$7,$8,40,2500,10,'cancelled','online',NOW())`,
      [
        activeId,
        `LEGACY-A-${suffixSafe(schema)}`,
        customerId,
        staffId,
        serviceId,
        start,
        end,
        occupiedUntil,
        cancelledId,
        `LEGACY-C-${suffixSafe(schema)}`,
      ],
    );
    const foundationSql = readFileSync(
      join(migrationsDir, foundationMigration, "migration.sql"),
      "utf8",
    );
    await client.query(foundationSql);

    const bookings = await client.query(
      `SELECT "id", "commercialStatus"::text AS commercial, "fulfillmentStatus"::text AS fulfillment,
              "snapshotStatus"::text AS snapshot, "currency"
       FROM "Booking" ORDER BY "reference"`,
    );
    assert.equal(bookings.rows.length, 2);
    const activeRow = bookings.rows.find(
      (row: { id: string }) => row.id === activeId,
    );
    const cancelledRow = bookings.rows.find(
      (row: { id: string }) => row.id === cancelledId,
    );
    assert.equal(activeRow.commercial, "confirmed");
    assert.equal(activeRow.fulfillment, "scheduled");
    assert.equal(cancelledRow.commercial, "cancelled");
    assert.equal(cancelledRow.fulfillment, "cancelled");
    assert.equal(activeRow.snapshot, "legacy_incomplete");
    assert.equal(activeRow.currency, null);

    const items = await client.query(
      `SELECT "bookingId","priceCents","durationMinutes","bufferBeforeMinutes",
              "bufferAfterMinutes","gapMinutes","snapshotStatus"::text AS snapshot,
              "serviceNameSnapshot","staffNameSnapshot","currency",
              "originalStartsAt","fulfillment"::text AS fulfillment
       FROM "BookingItem"`,
    );
    assert.equal(items.rows.length, 2);
    for (const row of items.rows) {
      assert.equal(row.priceCents, 2500);
      assert.equal(row.durationMinutes, 40);
      assert.equal(row.bufferBeforeMinutes, 0);
      assert.equal(row.bufferAfterMinutes, 10);
      assert.equal(row.gapMinutes, 0);
      assert.equal(row.snapshot, "legacy_incomplete");
      assert.equal(row.serviceNameSnapshot, null);
      assert.equal(row.staffNameSnapshot, null);
      assert.equal(row.currency, null);
      assert.equal(row.originalStartsAt, null);
    }
    const cancelledItem = items.rows.find(
      (row: { bookingId: string }) => row.bookingId === cancelledId,
    );
    assert.equal(cancelledItem.fulfillment, "cancelled");

    const envelopes = await client.query(
      `SELECT "bookingId","snapshotStatus"::text AS snapshot,"gapMinutes",
              "envelopeFrom","envelopeUntil" FROM "BookingEnvelope"`,
    );
    assert.equal(envelopes.rows.length, 2);
    assert.ok(envelopes.rows.every((row: { snapshot: string }) => row.snapshot === "legacy_incomplete"));
    assert.ok(envelopes.rows.every((row: { gapMinutes: number }) => row.gapMinutes === 0));

    const allocations = await client.query(
      `SELECT "bookingId","releasedAt","releaseReason","occupiedFrom","occupiedUntil"
       FROM "StaffAllocation"`,
    );
    assert.equal(allocations.rows.length, 2);
    const activeAllocation = allocations.rows.find(
      (row: { bookingId: string }) => row.bookingId === activeId,
    );
    const cancelledAllocation = allocations.rows.find(
      (row: { bookingId: string }) => row.bookingId === cancelledId,
    );
    assert.equal(activeAllocation.releasedAt, null);
    assert.ok(cancelledAllocation.releasedAt);
    assert.equal(cancelledAllocation.releaseReason, "legacy_cancelled");
    assert.equal(
      activeAllocation.occupiedFrom.getTime(),
      start.getTime(),
    );
    assert.equal(
      activeAllocation.occupiedUntil.getTime(),
      occupiedUntil.getTime(),
    );
  } finally {
    await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await client.end();
  }
});

function suffixSafe(value: string): string {
  return value.slice(-8).toUpperCase();
}
