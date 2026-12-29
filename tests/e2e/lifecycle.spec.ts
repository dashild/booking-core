import { randomUUID } from "node:crypto";

import { expect, type Page, test } from "@playwright/test";
import { waitForReactHydration } from "./helpers/hydration";
// @ts-expect-error pg no incluye declaraciones de tipos en este proyecto.
import { Client } from "pg";

async function signInOwner(page: Page) {
  const email = process.env.E2E_OWNER_EMAIL;
  const password = process.env.E2E_OWNER_PASSWORD;
  if (!email || !password) throw new Error("Faltan las credenciales E2E.");
  await page.goto("/login");
  await waitForReactHydration(page, "#email");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

async function openRowAction(page: Page, rowText: string, actionLabel: string) {
  const card = page
    .locator('[data-slot="resource-card"]')
    .filter({ hasText: rowText })
    .first();
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Acciones" }).click();
  await page
    .getByRole("menuitem", { name: actionLabel, exact: true })
    .click();
}

async function confirmDialog(page: Page) {
  await page.getByRole("button", { name: "Confirmar", exact: true }).click();
}

test("Ciclo de vida: iniciar, finalizar, liberar temprano, no-show y corrección final auditada", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await signInOwner(page);
  const suffix = randomUUID().slice(0, 8);
  const serviceId = `e2e-life-svc-${suffix}`;
  const staffId = `e2e-life-staff-${suffix}`;
  const customerId = `e2e-life-cus-${suffix}`;
  const booking1Id = `e2e-life-b1-${suffix}`;
  const booking2Id = `e2e-life-b2-${suffix}`;
  const reference1 = `LIFE-A-${suffix.toUpperCase()}`;
  const reference2 = `LIFE-B-${suffix.toUpperCase()}`;
  const hourIds = Array.from({ length: 7 }, (_, day) => `e2e-life-h-${day}-${suffix}`);
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    const settings = await db.query(
      'SELECT "noShowToleranceMinutes" FROM "BusinessSettings" WHERE "id" = 1',
    );
    const tolerance = Number(settings.rows[0]?.noShowToleranceMinutes ?? 15);
    const now = new Date();
    const firstStart = new Date(now.getTime() + 10 * 60_000);
    const firstEnd = new Date(firstStart.getTime() + 30 * 60_000);
    const firstOccupiedUntil = new Date(firstEnd.getTime() + 15 * 60_000);
    const firstOccupiedFrom = new Date(firstStart.getTime() - 5 * 60_000);
    const secondStart = new Date(now.getTime() - (tolerance + 45) * 60_000);
    const secondEnd = new Date(secondStart.getTime() + 30 * 60_000);
    const secondOccupiedFrom = new Date(secondStart.getTime() - 5 * 60_000);
    const secondOccupiedUntil = new Date(secondEnd.getTime() + 15 * 60_000);

    await db.query(
      `INSERT INTO "Service" ("id","name","slug","priceCents","durationMinutes","bufferAfterMinutes","bufferBeforeMinutes","updatedAt")
       VALUES ($1,$2,$3,3000,30,10,5,NOW())`,
      [serviceId, `Lifecycle E2E ${suffix}`, `lifecycle-e2e-${suffix}`],
    );
    await db.query(
      `INSERT INTO "Staff" ("id","firstName","lastName","updatedAt")
       VALUES ($1,'Lifecycle','E2E',NOW())`,
      [staffId],
    );
    await db.query(
      `INSERT INTO "Customer" ("id","firstName","lastName","updatedAt")
       VALUES ($1,'Cliente','Lifecycle',NOW())`,
      [customerId],
    );
    await db.query(
      `INSERT INTO "CustomerContact" ("id","customerId","type","value","isPrimary","updatedAt")
       VALUES ($1,$2,'phone',$3,true,NOW())`,
      [
        `e2e-life-ctc-${suffix}`,
        customerId,
        `+3466${Math.floor(1000000 + Math.random() * 8999999)}`,
      ],
    );
    for (const [day, id] of hourIds.entries()) {
      await db.query(
        `INSERT INTO "BusinessHour" ("id","dayOfWeek","opensMinute","closesMinute")
         VALUES ($1,$2,0,1440)`,
        [id, day],
      );
    }

    const insertBooking = async (input: {
      id: string;
      reference: string;
      startsAt: Date;
      endsAt: Date;
      occupiedFrom: Date;
      occupiedUntil: Date;
    }) => {
      const itemId = `${input.id}-item`;
      const envelopeId = `${input.id}-env`;
      const allocationId = `${input.id}-alloc`;
      await db.query(
        `INSERT INTO "Booking"
          ("id","reference","customerId","priceCents","source","commercialStatus",
           "fulfillmentStatus","currency","version","policySnapshot","createdAt","updatedAt")
         VALUES ($1,$2,$3,3000,'manual','confirmed','scheduled','EUR',1,
           '{"allowCancellation":true,"allowRescheduling":true,"cancellationMinutes":60,"reschedulingMinutes":60}'::jsonb,
           NOW(),NOW())`,
        [input.id, input.reference, customerId],
      );
      await db.query(
        `INSERT INTO "BookingItem"
          ("id","bookingId","serviceId","staffId","order","startsAt","endsAt","originalStartsAt","originalEndsAt",
           "durationMinutes","bufferBeforeMinutes","bufferAfterMinutes","gapMinutes","priceCents","currency",
           "serviceNameSnapshot","staffNameSnapshot","policySnapshot","fulfillment","version","createdAt","updatedAt")
         VALUES ($1,$2,$3,$4,1,$5,$6,$5,$6,30,5,10,5,3000,'EUR',
           $7,'Lifecycle E2E','{"allowCancellation":true,"allowRescheduling":true,"cancellationMinutes":60,"reschedulingMinutes":60}'::jsonb,
           'scheduled',1,NOW(),NOW())`,
        [
          itemId,
          input.id,
          serviceId,
          staffId,
          input.startsAt,
          input.endsAt,
          `Lifecycle E2E ${suffix}`,
        ],
      );
      await db.query(
        `INSERT INTO "StaffAllocation"
          ("id","bookingId","bookingItemId","staffId","occupiedFrom","occupiedUntil","createdAt","updatedAt")
         VALUES ($1,$2,$3,$4,$5,$6,NOW(),NOW())`,
        [
          allocationId,
          input.id,
          itemId,
          staffId,
          input.occupiedFrom,
          input.occupiedUntil,
        ],
      );
      await db.query(
        `INSERT INTO "BookingEnvelope"
          ("id","bookingId","staffId","envelopeFrom","envelopeUntil","gapMinutes","createdAt","updatedAt")
         VALUES ($1,$2,$3,$4,$5,5,NOW(),NOW())`,
        [envelopeId, input.id, staffId, input.occupiedFrom, input.occupiedUntil],
      );
    };

    await insertBooking({
      id: booking1Id,
      reference: reference1,
      startsAt: firstStart,
      endsAt: firstEnd,
      occupiedFrom: firstOccupiedFrom,
      occupiedUntil: firstOccupiedUntil,
    });
    await insertBooking({
      id: booking2Id,
      reference: reference2,
      startsAt: secondStart,
      endsAt: secondEnd,
      occupiedFrom: secondOccupiedFrom,
      occupiedUntil: secondOccupiedUntil,
    });

    const waitFor = async (sql: string, params: unknown[], expected: unknown) => {
      await expect
        .poll(async () => {
          const result = await db.query(sql, params);
          return result.rows[0] ?? null;
        })
        .toEqual(expected);
    };

    await page.goto(`/dashboard/bookings?q=${encodeURIComponent(reference1)}`);
    await openRowAction(page, reference1, "Iniciar");
    await waitFor(
      `SELECT b."commercialStatus"::text AS "commercialStatus",
              b."fulfillmentStatus"::text AS "fulfillmentStatus",
              i."fulfillment"::text AS "itemFulfillment",
              i."actualStartedAt" IS NOT NULL AS started
         FROM "Booking" b
         JOIN "BookingItem" i ON i."bookingId" = b."id" AND i."order" = 1
        WHERE b."id" = $1`,
      [booking1Id],
      {
        commercialStatus: "confirmed",
        fulfillmentStatus: "in_progress",
        itemFulfillment: "in_progress",
        started: true,
      },
    );

    await page.goto(`/dashboard/bookings?q=${encodeURIComponent(reference1)}`);
    await openRowAction(page, reference1, "Finalizar");
    await waitFor(
      `SELECT b."commercialStatus"::text AS "commercialStatus",
              b."fulfillmentStatus"::text AS "fulfillmentStatus",
              i."fulfillment"::text AS "itemFulfillment",
              i."actualEndedAt" IS NOT NULL AS ended
         FROM "Booking" b
         JOIN "BookingItem" i ON i."bookingId" = b."id" AND i."order" = 1
        WHERE b."id" = $1`,
      [booking1Id],
      {
        commercialStatus: "confirmed",
        fulfillmentStatus: "completed",
        itemFulfillment: "completed",
        ended: true,
      },
    );
    const kept = await db.query(
      `SELECT a."occupiedUntil", i."actualEndedAt"
         FROM "StaffAllocation" a
         JOIN "BookingItem" i ON i."id" = a."bookingItemId"
        WHERE a."bookingId" = $1 AND a."releasedAt" IS NULL
        ORDER BY a."createdAt" ASC
        LIMIT 1`,
      [booking1Id],
    );
    expect(new Date(kept.rows[0].occupiedUntil).getTime()).toBe(
      firstOccupiedUntil.getTime(),
    );
    expect(kept.rows[0].actualEndedAt).not.toBeNull();

    await page.goto(`/dashboard/bookings?q=${encodeURIComponent(reference1)}`);
    await openRowAction(page, reference1, "Liberar ocupación restante");
    await page.getByLabel("Motivo de la liberación (opcional)", { exact: true }).fill("Prueba E2E");
    await confirmDialog(page);
    await expect
      .poll(async () => {
        const result = await db.query(
          `SELECT "occupiedUntil"
             FROM "StaffAllocation"
            WHERE "bookingId" = $1 AND "releasedAt" IS NULL
            ORDER BY "createdAt" ASC
            LIMIT 1`,
          [booking1Id],
        );
        return new Date(result.rows[0].occupiedUntil).getTime();
      })
      .toBeLessThan(firstOccupiedUntil.getTime());

    await page.goto(`/dashboard/bookings?q=${encodeURIComponent(reference2)}`);
    await openRowAction(page, reference2, "No presentado");
    await confirmDialog(page);
    await waitFor(
      'SELECT "commercialStatus"::text AS "commercialStatus", "fulfillmentStatus"::text AS "fulfillmentStatus" FROM "Booking" WHERE "id" = $1',
      [booking2Id],
      { commercialStatus: "confirmed", fulfillmentStatus: "no_show" },
    );

    await page.goto(`/dashboard/bookings?q=${encodeURIComponent(reference2)}`);
    await openRowAction(page, reference2, "Corregir estado final");
    await page
      .getByLabel(
        "Nuevo estado final (completed/no_show/cancelled/expired/interrupted)",
        { exact: true },
      )
      .fill("completed");
    await page.getByLabel("Motivo de la corrección", { exact: true }).fill("Corrección E2E");
    await confirmDialog(page);
    await waitFor(
      'SELECT "commercialStatus"::text AS "commercialStatus", "fulfillmentStatus"::text AS "fulfillmentStatus" FROM "Booking" WHERE "id" = $1',
      [booking2Id],
      { commercialStatus: "confirmed", fulfillmentStatus: "completed" },
    );
    const corrections = await db.query(
      `SELECT count(*)::int AS count FROM "AuditEvent"
       WHERE "bookingId" = $1 AND "eventType" = 'booking.status_corrected'`,
      [booking2Id],
    );
    expect(corrections.rows[0].count).toBe(1);
  } finally {
    await db.query('DELETE FROM "Booking" WHERE "customerId" = $1', [
      customerId,
    ]);
    await db.query('DELETE FROM "Staff" WHERE "id" = $1', [staffId]);
    await db.query('DELETE FROM "Service" WHERE "id" = $1', [serviceId]);
    await db.query('DELETE FROM "Customer" WHERE "id" = $1', [customerId]);
    await db.query('DELETE FROM "BusinessHour" WHERE "id" = ANY($1::text[])', [hourIds]);
    await db.end();
  }
});
