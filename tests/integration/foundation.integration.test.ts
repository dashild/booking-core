import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Temporal } from "@js-temporal/polyfill";
// @ts-expect-error pg no incluye declaraciones de tipos en este proyecto.
import { Client } from "pg";

import { verifyMigrationData } from "../../scripts/lib/migration-verification";
import { dateInTimeZone, localTimeToInstant } from "../../src/domain/availability";
import { createBooking } from "../../src/domain/bookings";
import {
  cancelCustomerBooking,
  rescheduleCustomerBooking,
} from "../../src/domain/customer-bookings";
import { prisma } from "../../src/lib/prisma";
import {
  BASELINE_MIGRATION,
  readMigrationSql,
} from "./helpers/foundation-regression";

test("BC-FND-01: crear/reschedule/cancelar mantiene BookingItem, StaffAllocation y envelope sincronizados", async () => {
  const previousSettings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  const previousHours = await prisma.businessHour.findMany();
  const suffix = randomUUID().slice(0, 8);
  const phone = `+3463${Math.floor(1000000 + Math.random() * 8999999)}`;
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
        bufferBeforeMinutes: 0,
        bufferAfterMinutes: 10,
      },
      select: { id: true, name: true },
    });
    serviceId = service.id;
    const staff = await prisma.staff.create({
      data: {
        firstName: "Fund",
        lastName: suffix,
      },
      select: { id: true },
    });
    staffId = staff.id;
    // StaffService es la autoridad explícita de la relación profesional-servicio.
    await prisma.staffService.create({
      data: { staffId, serviceId, enabled: true },
    });
    const customer = await prisma.customer.create({
      data: {
        firstName: "Cliente",
        lastName: suffix,
        contacts: {
          create: [
            { type: "phone", value: phone, isPrimary: true },
            {
              type: "email",
              value: `foundation-${suffix}@example.test`,
              isPrimary: true,
            },
          ],
        },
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
    assert.equal(item.staffId, staffId);
    assert.ok(
      item.policySnapshot &&
        typeof item.policySnapshot === "object" &&
        !Array.isArray(item.policySnapshot),
    );
    const allocation = await prisma.staffAllocation.findFirstOrThrow({
      where: { bookingId: booking.id, releasedAt: null },
    });
    assert.equal(allocation.bookingItemId, item.id);
    assert.equal(allocation.staffId, staffId);
    assert.equal(allocation.occupiedFrom.getTime(), startsAt.getTime());
    assert.equal(
      allocation.occupiedUntil.getTime(),
      item.endsAt.getTime() + 10 * 60_000,
    );
    const envelope = await prisma.bookingEnvelope.findUniqueOrThrow({
      where: { bookingId: booking.id },
    });
    assert.equal(envelope.staffId, staffId);
    assert.equal(envelope.gapMinutes, 5);
    assert.equal(envelope.envelopeFrom.getTime(), startsAt.getTime());
    assert.equal(
      envelope.envelopeUntil.getTime(),
      item.endsAt.getTime() + 15 * 60_000,
    );
    assert.equal(booking.commercialStatus, "confirmed");
    assert.equal(booking.fulfillmentStatus, "scheduled");
    assert.equal(booking.currency, "EUR");
    assert.equal(booking.version, 1);
    assert.ok(
      booking.policySnapshot &&
        typeof booking.policySnapshot === "object" &&
        !Array.isArray(booking.policySnapshot),
    );

    // GiST parcial de StaffAllocation: solape activo falla; liberado se permite como histórico.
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

    // CHECK de Hold y de la pareja canónica de estados de Booking.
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
    await assert.rejects(
      prisma.booking.create({
        data: {
          reference: `BAD-${suffix.toUpperCase()}`,
          customerId,
          priceCents: 0,
          currency: "EUR",
          policySnapshot: { fixture: true },
          commercialStatus: "pending",
          fulfillmentStatus: "completed",
        },
      }),
      /Booking_valid_values/,
    );
    const directBooking = await prisma.booking.create({
      data: {
        reference: `TR-${suffix.toUpperCase()}`,
        customerId,
        priceCents: 0,
        currency: "EUR",
        policySnapshot: { fixture: true },
        commercialStatus: "confirmed",
        fulfillmentStatus: "in_progress",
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
      movedItem.endsAt.getTime() + 10 * 60_000,
    );
    const movedEnvelope = await prisma.bookingEnvelope.findUniqueOrThrow({
      where: { bookingId: booking.id },
    });
    assert.equal(movedEnvelope.envelopeFrom.getTime(), movedAt.getTime());

    // Cancelar libera la allocation y actualiza fulfillment pareja.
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
      await prisma.booking.deleteMany({
        where: { items: { some: { staffId } } },
      });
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

test("BC-FND-01: la línea base instala el esquema limpio 1.0 sin objetos legacy", async () => {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("Falta DATABASE_URL.");
  const schema = `foundation_baseline_${randomUUID().slice(0, 8)}`;
  const client = new Client({ connectionString });
  await client.connect();
  try {
    // btree_gist es requerido por las exclusiones GiST; se instala fuera del
    // esquema aislado para que DROP SCHEMA no arrastre la extensión compartida.
    await client.query(`CREATE EXTENSION IF NOT EXISTS btree_gist`);
    await client.query(`CREATE SCHEMA "${schema}"`);
    await client.query(`SET search_path TO "${schema}", public`);
    await client.query(readMigrationSql(BASELINE_MIGRATION));

    const report = await verifyMigrationData(client);
    assert.equal(report.ok, true, JSON.stringify(report.issues));
    assert.deepEqual(report.issues, []);
    assert.deepEqual(report.constraints.missingConstraints, []);
    assert.deepEqual(report.constraints.missingIndexes, []);
    assert.deepEqual(report.constraints.missingTriggers, []);

    const legacy = await client.query(
      `SELECT
         (SELECT count(*)::int FROM information_schema.columns
          WHERE table_schema = current_schema() AND table_name = 'Booking'
            AND column_name IN ('status','staffId','serviceId','startsAt','endsAt',
              'occupiedUntil','durationMinutes','bufferMinutes','snapshotStatus',
              'occupancyExempt','actualStartedAt','actualEndedAt','interruptedAt',
              'interruptionReason')) AS booking_legacy_columns,
         (SELECT count(*)::int FROM information_schema.columns
          WHERE table_schema = current_schema() AND table_name = 'Service'
            AND column_name = 'bufferMinutes') AS service_legacy_columns,
         (SELECT count(*)::int FROM information_schema.columns
          WHERE table_schema = current_schema() AND table_name = 'Customer'
            AND column_name IN ('phone','email')) AS customer_legacy_columns,
         to_regclass('"_ServiceToStaff"') AS legacy_join_table,
         (SELECT count(*)::int FROM pg_constraint c
          JOIN pg_namespace n ON n.oid = c.connamespace
          WHERE n.nspname = current_schema()
            AND c.conname = 'Booking_staff_no_overlap') AS legacy_constraint,
         (SELECT count(*)::int FROM pg_type t
          JOIN pg_namespace n ON n.oid = t.typnamespace
          WHERE n.nspname = current_schema()
            AND t.typname IN ('BookingStatus','SnapshotCompleteness','UserRole')) AS legacy_enums`,
    );
    assert.deepEqual(legacy.rows[0], {
      booking_legacy_columns: 0,
      service_legacy_columns: 0,
      customer_legacy_columns: 0,
      legacy_join_table: null,
      legacy_constraint: 0,
      legacy_enums: 0,
    });

    const clean = await client.query(
      `SELECT
         to_regclass('"BookingItem"') IS NOT NULL AS has_booking_item,
         to_regclass('"StaffAllocation"') IS NOT NULL AS has_staff_allocation,
         to_regclass('"BookingEnvelope"') IS NOT NULL AS has_booking_envelope,
         to_regclass('"BookingGap"') IS NOT NULL AS has_booking_gap,
         (SELECT count(*)::int FROM pg_constraint c
          JOIN pg_namespace n ON n.oid = c.connamespace
          WHERE n.nspname = current_schema() AND c.contype = 'x') AS exclusion_constraints,
         (SELECT count(*)::int FROM pg_constraint c
          JOIN pg_namespace n ON n.oid = c.connamespace
          WHERE n.nspname = current_schema()
            AND c.conname IN ('StaffAllocation_staff_no_overlap',
              'ResourceExclusiveAllocation_resource_no_overlap')) AS expected_exclusions,
         to_regclass('"CustomerContact_one_primary_per_type_idx"') IS NOT NULL AS has_partial_unique_contact,
         to_regclass('"CustomerAccountLink_one_active_per_customer_idx"') IS NOT NULL AS has_partial_unique_account`,
    );
    assert.deepEqual(clean.rows[0], {
      has_booking_item: true,
      has_staff_allocation: true,
      has_booking_envelope: true,
      has_booking_gap: true,
      exclusion_constraints: 2,
      expected_exclusions: 2,
      has_partial_unique_contact: true,
      has_partial_unique_account: true,
    });
  } finally {
    await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await client.end();
  }
});
