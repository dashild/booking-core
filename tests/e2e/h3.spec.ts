import { createHash, randomUUID } from "node:crypto";

import { expect, type Page, test } from "@playwright/test";
// @ts-expect-error pg no incluye declaraciones de tipos en este proyecto.
import { Client } from "pg";

const baseUrl = process.env.E2E_BASE_URL ?? "http://localhost:3000";

function unfoldIcs(value: string): string {
  return value.replace(/\r\n[ \t]/g, "");
}

async function signInOwner(page: Page) {
  const email = process.env.E2E_OWNER_EMAIL;
  const password = process.env.E2E_OWNER_PASSWORD;
  if (!email || !password) throw new Error("Faltan las credenciales E2E.");
  await page.goto("/login");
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

test("H3 ICS: descarga autenticada, token de invitado, cancelación reflejada y sin feed público", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  await signInOwner(page);
  const suffix = randomUUID().slice(0, 8);
  const serviceId = `e2e-ics-svc-${suffix}`;
  const staffId = `e2e-ics-stf-${suffix}`;
  const customerId = `e2e-ics-cus-${suffix}`;
  const bookingId = `e2e-ics-bk-${suffix}`;
  const seriesId = `e2e-ics-srs-${suffix}`;
  const sessionId = `e2e-ics-ses-${suffix}`;
  const reference = `ICS-${suffix.toUpperCase()}`;
  const rawToken = `guest-token-${suffix}-${randomUUID()}`;
  const tokenHash = createHash("sha256").update(rawToken).digest("hex");
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    const startsAt = new Date(Date.now() + 6 * 86_400_000);
    const endsAt = new Date(startsAt.getTime() + 30 * 60_000);
    await db.query(
      `INSERT INTO "Service" ("id","name","slug","priceCents","durationMinutes","bufferAfterMinutes","updatedAt")
       VALUES ($1,$2,$3,2500,30,0,NOW())`,
      [serviceId, `ICS Servicio ${suffix}`, `e2e-ics-svc-${suffix}`],
    );
    await db.query(
      `INSERT INTO "Staff" ("id","firstName","lastName","updatedAt") VALUES ($1,'ICS','E2E',NOW())`,
      [staffId],
    );
    await db.query(
      `INSERT INTO "Customer" ("id","firstName","lastName","updatedAt")
       VALUES ($1,'Cliente','ICS',NOW())`,
      [customerId],
    );
    await db.query(
      `INSERT INTO "CustomerContact" ("id","customerId","type","value","isPrimary","updatedAt")
       VALUES ($1,$2,'phone',$3,true,NOW())`,
      [
        `e2e-ics-ctc-${suffix}`,
        customerId,
        `+3467${Math.floor(1000000 + Math.random() * 8999999)}`,
      ],
    );
    await db.query(
      `INSERT INTO "Series" ("id","name","customerId","serviceId","staffId","frequency","startDate","count","timeOfDayMinute","status","maxOccurrences","updatedAt")
       VALUES ($1,$2,$3,$4,$5,'weekly',$6,1,600,'active',60,NOW())`,
      [
        seriesId,
        `Serie ICS ${suffix}`,
        customerId,
        serviceId,
        staffId,
        startsAt.toISOString().slice(0, 10),
      ],
    );
    await db.query(
      `INSERT INTO "Booking"
        ("id","reference","customerId","priceCents","source","commercialStatus",
         "fulfillmentStatus","currency","version","policySnapshot","seriesId","occurrenceKey","createdAt","updatedAt")
       VALUES ($1,$2,$3,2500,'manual','confirmed','scheduled','EUR',2,
         '{"allowCancellation":true,"allowRescheduling":true,"cancellationMinutes":60,"reschedulingMinutes":60}'::jsonb,
         $4,$5,NOW(),NOW())`,
      [
        bookingId,
        reference,
        customerId,
        seriesId,
        `${seriesId}:${startsAt.toISOString().slice(0, 10)}`,
      ],
    );
    await db.query(
      `INSERT INTO "BookingItem"
        ("id","bookingId","serviceId","staffId","order","startsAt","endsAt",
         "originalStartsAt","originalEndsAt","durationMinutes","bufferBeforeMinutes",
         "bufferAfterMinutes","gapMinutes","priceCents","currency","serviceNameSnapshot",
         "staffNameSnapshot","policySnapshot","fulfillment","version","createdAt","updatedAt")
       VALUES ($1,$2,$3,$4,1,$5,$6,$5,$6,30,0,0,0,2500,'EUR',$7,'ICS E2E',
         '{"allowCancellation":true,"allowRescheduling":true,"cancellationMinutes":60,"reschedulingMinutes":60}'::jsonb,
         'scheduled',1,NOW(),NOW())`,
      [
        `e2e-ics-bi-${suffix}`,
        bookingId,
        serviceId,
        staffId,
        startsAt,
        endsAt,
        `ICS Servicio ${suffix}`,
      ],
    );
    await db.query(
      `INSERT INTO "StaffAllocation"
        ("id","bookingId","bookingItemId","staffId","occupiedFrom","occupiedUntil","createdAt","updatedAt")
       VALUES ($1,$2,$3,$4,$5,$6,NOW(),NOW())`,
      [
        `e2e-ics-alloc-${suffix}`,
        bookingId,
        `e2e-ics-bi-${suffix}`,
        staffId,
        startsAt,
        endsAt,
      ],
    );
    await db.query(
      `INSERT INTO "BookingEnvelope"
        ("id","bookingId","staffId","envelopeFrom","envelopeUntil","gapMinutes","createdAt","updatedAt")
       VALUES ($1,$2,$3,$4,$5,0,NOW(),NOW())`,
      [`e2e-ics-env-${suffix}`, bookingId, staffId, startsAt, endsAt],
    );
    await db.query(
      `INSERT INTO "BookingAccessToken" ("id","bookingId","tokenHash","expiresAt")
       VALUES ($1,$2,$3,$4)`,
      [`e2e-ics-tok-${suffix}`, bookingId, tokenHash, new Date(Date.now() + 86_400_000)],
    );
    await db.query(
      `INSERT INTO "GroupSession"
        ("id","name","serviceId","staffId","startsAt","endsAt","capacityMax","priceMode","priceCents","visibility","active","updatedAt")
       VALUES ($1,$2,$3,$4,$5,$6,8,'per_place',1500,'open',true,NOW())`,
      [sessionId, `Sesión ICS ${suffix}`, serviceId, staffId, startsAt, endsAt],
    );

    const authHeaders = await page.context().storageState();
    void authHeaders;
    const bookingIcs = await page.request.get(`${baseUrl}/api/ics/booking/${bookingId}`);
    expect(bookingIcs.status()).toBe(200);
    expect(bookingIcs.headers()["content-type"]).toContain("text/calendar");
    expect(bookingIcs.headers()["content-disposition"]).toContain(".ics");
    const body = unfoldIcs(await bookingIcs.text());
    expect(body).toContain("BEGIN:VCALENDAR");
    expect(body).toContain(`UID:series-${seriesId}-${seriesId}:${startsAt.toISOString().slice(0, 10)}@booking-core`);
    expect(body).toContain("SEQUENCE:2");
    expect(body).toContain("STATUS:CONFIRMED");
    expect(body).not.toContain("Cliente ICS");

    // Sin credenciales ni token: 401. Token inválido: 403. Token válido: 200.
    const anonymous = await request.get(`${baseUrl}/api/ics/booking/${bookingId}`);
    expect(anonymous.status()).toBe(401);
    const wrongToken = await request.get(
      `${baseUrl}/api/ics/booking/${bookingId}?token=token-invalido-${suffix}`,
    );
    expect(wrongToken.status()).toBe(403);
    const guestIcs = await request.get(
      `${baseUrl}/api/ics/booking/${bookingId}?token=${encodeURIComponent(rawToken)}`,
    );
    expect(guestIcs.status()).toBe(200);
    expect(unfoldIcs(await guestIcs.text())).toContain(`UID:series-${seriesId}`);

    // Cancelación desde panel: el archivo descargado refleja STATUS:CANCELLED y SEQUENCE sube.
    await page.goto(`/dashboard/bookings?q=${encodeURIComponent(reference)}`);
    await openRowAction(page, reference, "Cancelar");
    await page.getByLabel("Motivo de cancelación (opcional)", { exact: true }).fill("Cancelada E2E ICS");
    await page.getByRole("button", { name: "Confirmar", exact: true }).click();
    await expect
      .poll(async () => {
        const result = await db.query(
          'SELECT "commercialStatus"::text AS "commercialStatus", "fulfillmentStatus"::text AS "fulfillmentStatus" FROM "Booking" WHERE "id" = $1',
          [bookingId],
        );
        return result.rows[0] ?? null;
      })
      .toEqual({
        commercialStatus: "cancelled",
        fulfillmentStatus: "cancelled",
      });
    const cancelledIcs = await page.request.get(`${baseUrl}/api/ics/booking/${bookingId}`);
    expect(cancelledIcs.status()).toBe(200);
    const cancelledBody = unfoldIcs(await cancelledIcs.text());
    expect(cancelledBody).toContain("STATUS:CANCELLED");
    expect(cancelledBody).toContain("SEQUENCE:3");
    expect(cancelledBody).toContain("Cita cancelada");

    // Serie: descarga incluye la ocurrencia estable.
    const seriesIcs = await page.request.get(`${baseUrl}/api/ics/series/${seriesId}`);
    expect(seriesIcs.status()).toBe(200);
    const seriesBody = unfoldIcs(await seriesIcs.text());
    expect(seriesBody).toContain("STATUS:CANCELLED");
    expect(seriesBody).toContain(`UID:series-${seriesId}`);

    // Sesión: activa confirmada y luego cancelada si se archiva/desactiva.
    const sessionIcs = await page.request.get(`${baseUrl}/api/ics/session/${sessionId}`);
    expect(sessionIcs.status()).toBe(200);
    expect(unfoldIcs(await sessionIcs.text())).toContain("STATUS:CONFIRMED");
    const anonymousSession = await request.get(`${baseUrl}/api/ics/session/${sessionId}`);
    expect(anonymousSession.status()).toBe(401);
    await db.query('UPDATE "GroupSession" SET "active" = false WHERE "id" = $1', [sessionId]);
    const cancelledSessionIcs = await page.request.get(`${baseUrl}/api/ics/session/${sessionId}`);
    expect(cancelledSessionIcs.status()).toBe(200);
    expect(unfoldIcs(await cancelledSessionIcs.text())).toContain("STATUS:CANCELLED");
  } finally {
    await db.query('DELETE FROM "BookingAccessToken" WHERE "bookingId" = $1', [bookingId]);
    await db.query('DELETE FROM "Booking" WHERE "id" = $1', [bookingId]);
    await db.query('DELETE FROM "Series" WHERE "id" = $1', [seriesId]);
    await db.query('DELETE FROM "GroupSession" WHERE "id" = $1', [sessionId]);
    await db.query('DELETE FROM "Staff" WHERE "id" = $1', [staffId]);
    await db.query('DELETE FROM "Service" WHERE "id" = $1', [serviceId]);
    await db.query('DELETE FROM "Customer" WHERE "id" = $1', [customerId]);
    await db.end();
  }
});

test("H3 panel: acciones de sesión, serie, horario y lista de espera disponibles y sesión grupal creada", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signInOwner(page);
  const suffix = randomUUID().slice(0, 8);
  const serviceId = `e2e-h3-svc-${suffix}`;
  const slug = `e2e-h3-svc-${suffix}`;
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    await db.query(
      `INSERT INTO "Service" ("id","name","slug","priceCents","durationMinutes","bufferAfterMinutes","updatedAt")
       VALUES ($1,$2,$3,2000,30,0,NOW())`,
      [serviceId, `H3 Panel ${suffix}`, slug],
    );
    await page.goto(`/dashboard/services?q=${encodeURIComponent(slug)}`);
    const serviceRow = () =>
      page.getByRole("listitem").filter({ hasText: `H3 Panel ${suffix}` }).first();
    for (const actionLabel of [
      "Nueva sesión grupal",
      "Regla semanal de horario",
      "Excepción de horario",
      "Previsualizar serie",
      "Crear serie",
      "Lista de espera",
    ]) {
      await page.goto(`/dashboard/services?q=${encodeURIComponent(slug)}`);
      await expect(serviceRow()).toBeVisible();
      await serviceRow().getByRole("button", { name: "Acciones" }).click();
      await expect(
        page.getByRole("menuitem", { name: actionLabel, exact: true }),
      ).toBeVisible();
      await page.keyboard.press("Escape");
    }

    await page.goto(`/dashboard/services?q=${encodeURIComponent(slug)}`);
    await expect(serviceRow()).toBeVisible();
    await serviceRow().getByRole("button", { name: "Acciones" }).click();
    await page
      .getByRole("menuitem", { name: "Nueva sesión grupal", exact: true })
      .click();
    const date = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
    await page.getByLabel("Nombre", { exact: true }).fill(`Sesión Panel ${suffix}`);
    await page.getByLabel("Fecha", { exact: true }).fill(date);
    await page.getByLabel("Inicio", { exact: true }).fill("10:00");
    await page.getByLabel("Fin", { exact: true }).fill("11:00");
    await page.getByLabel("Plazas máximas", { exact: true }).fill("4");
    await page.getByLabel("Precio (céntimos)", { exact: true }).fill("1500");
    const confirmSession = page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Confirmar", exact: true });
    await confirmSession.evaluate((element) =>
      (element as HTMLElement).focus(),
    );
    await page.keyboard.press("Enter");
    await expect
      .poll(async () => {
        const result = await db.query(
          'SELECT count(*)::int AS count FROM "GroupSession" WHERE "serviceId" = $1',
          [serviceId],
        );
        return result.rows[0]?.count;
      })
      .toBe(1);
  } finally {
    await db.query('DELETE FROM "GroupSession" WHERE "serviceId" = $1', [serviceId]);
    await db.query('DELETE FROM "Service" WHERE "id" = $1', [serviceId]);
    await db.end();
  }
});
