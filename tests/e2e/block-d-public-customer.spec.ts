import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

import AxeBuilder from "@axe-core/playwright";
import { Temporal } from "@js-temporal/polyfill";
import { expect, type Page, test } from "@playwright/test";
import { waitForReactHydration } from "./helpers/hydration";
// @ts-expect-error pg no incluye declaraciones de tipos en este proyecto.
import { Client } from "pg";

const baseUrl = process.env.E2E_BASE_URL ?? "http://localhost:3000";

function futureOpenDate(minDays: number): string {
  const today = Temporal.Now.plainDateISO("Europe/Madrid");
  let date = today.add({ days: minDays });
  while (![2, 3, 4, 5].includes(date.dayOfWeek % 7)) {
    date = date.add({ days: 1 });
  }
  return date.toString();
}

function addDays(date: string, days: number): string {
  return Temporal.PlainDate.from(date).add({ days }).toString();
}

function madridInstant(date: string, time: string): string {
  return Temporal.PlainDate.from(date)
    .toZonedDateTime({ timeZone: "Europe/Madrid", plainTime: time })
    .toInstant()
    .toString();
}

function outboxDirectory(): string {
  const configured = process.env.EMAIL_OUTBOX ?? ".local-mail";
  return resolve(process.cwd(), configured);
}

async function waitForEmail(
  to: string,
  subjectPart: string,
  timeoutMs = 20_000,
): Promise<{ subject: string; text: string }> {
  const directory = outboxDirectory();
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    let files: string[] = [];
    try {
      files = readdirSync(directory).filter((name) => name.endsWith(".json"));
    } catch {
      files = [];
    }
    const sorted = files
      .map((name) => {
        const path = join(directory, name);
        return { path, mtime: statSync(path).mtimeMs };
      })
      .sort((a, b) => b.mtime - a.mtime);
    for (const file of sorted) {
      try {
        const message = JSON.parse(readFileSync(file.path, "utf8")) as {
          to?: string;
          subject?: string;
          text?: string;
        };
        if (
          message.to?.toLowerCase() === to.toLowerCase() &&
          message.subject?.includes(subjectPart) &&
          message.text
        ) {
          return { subject: message.subject, text: message.text };
        }
      } catch {
        // Archivo escribiéndose en paralelo.
      }
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 250));
  }
  throw new Error(`No llegó el correo a ${to} con asunto "${subjectPart}".`);
}

function appUrlFor(raw: string): string {
  const parsed = new URL(raw);
  const base = new URL(baseUrl);
  return `${base.origin}${parsed.pathname}${parsed.search}`;
}

const SETTINGS_FIELDS = [
  "onlineBooking",
  "allowGuests",
  "publicRegistration",
  "publicBookingMode",
  "allowThirdPartyBookings",
  "allowPublicSeries",
  "autoConfirm",
  "allowCancellation",
  "allowRescheduling",
  "cancellationMinutes",
  "reschedulingMinutes",
  "maxLeadDays",
] as const;

async function snapshotSettings(db: Client): Promise<Record<string, unknown>> {
  const result = await db.query(
    `SELECT ${SETTINGS_FIELDS.map((field) => `"${field}"`).join(", ")} FROM "BusinessSettings" WHERE id = 1`,
  );
  return result.rows[0] ?? {};
}

async function enablePublicFlowSettings(db: Client): Promise<void> {
  await db.query(
    `UPDATE "BusinessSettings" SET
       "onlineBooking" = true,
       "allowGuests" = true,
       "publicRegistration" = true,
       "publicBookingMode" = 'both',
       "allowThirdPartyBookings" = true,
       "allowPublicSeries" = true,
       "autoConfirm" = false,
       "allowCancellation" = true,
       "allowRescheduling" = true,
       "cancellationMinutes" = 0,
       "reschedulingMinutes" = 0,
       "maxLeadDays" = 365,
       "updatedAt" = NOW()
     WHERE id = 1`,
  );
}

async function restoreSettings(db: Client, snapshot: Record<string, unknown>): Promise<void> {
  if (Object.keys(snapshot).length === 0) return;
  const params = SETTINGS_FIELDS.map((field) => snapshot[field]);
  await db.query(
    `UPDATE "BusinessSettings" SET ${SETTINGS_FIELDS.map(
      (field, index) => `"${field}" = $${index + 1}`,
    ).join(", ")}, "updatedAt" = NOW() WHERE id = 1`,
    params,
  );
}

async function findServiceStaffPair(db: Client) {
  const result = await db.query<{ service_a: string; service_b: string; staff_id: string; staff_first: string; staff_last: string }>(
    `SELECT s1.id AS service_a, s2.id AS service_b, st.id AS staff_id,
            st."firstName" AS staff_first, st."lastName" AS staff_last
     FROM "Staff" st
     JOIN "StaffService" ss1 ON ss1."staffId" = st.id AND ss1.enabled = true AND ss1."archivedAt" IS NULL
     JOIN "Service" s1 ON s1.id = ss1."serviceId" AND s1.active = true AND s1."archivedAt" IS NULL AND s1."bookableOnline" = true
     JOIN "StaffService" ss2 ON ss2."staffId" = st.id AND ss2.enabled = true AND ss2."archivedAt" IS NULL AND ss2."serviceId" <> ss1."serviceId"
     JOIN "Service" s2 ON s2.id = ss2."serviceId" AND s2.active = true AND s2."archivedAt" IS NULL AND s2."bookableOnline" = true
     WHERE st.active = true AND st."archivedAt" IS NULL AND st."publiclyBookable" = true
     ORDER BY st."displayOrder" ASC, s1."displayOrder" ASC, s2."displayOrder" ASC
     LIMIT 1`,
  );
  expect(result.rows.length).toBe(1);
  return result.rows[0]!;
}

async function createSessionFixture(
  db: Client,
  input: {
    id: string;
    name: string;
    serviceId: string;
    staffId: string;
    startsAt: string;
    endsAt: string;
    capacityMax: number;
    priceCents: number;
  },
): Promise<void> {
  await db.query(
    `INSERT INTO "GroupSession"
       ("id","name","serviceId","staffId","startsAt","endsAt","capacityMax","priceMode","priceCents","currency","visibility","active","updatedAt")
     VALUES ($1,$2,$3,$4,$5,$6,$7,'per_place',$8,'EUR','open',true,NOW())`,
    [
      input.id,
      input.name,
      input.serviceId,
      input.staffId,
      input.startsAt,
      input.endsAt,
      input.capacityMax,
      input.priceCents,
    ],
  );
}

async function registerCustomer(
  page: Page,
  input: { firstName: string; lastName: string; email: string; password: string; phone: string },
) {
  await page.goto("/cuenta/registro");
  await waitForReactHydration(page, 'input[name="email"]');
  await page.getByLabel("Nombre", { exact: true }).fill(input.firstName);
  await page.getByLabel("Apellidos", { exact: true }).fill(input.lastName);
  await page.getByLabel("Teléfono", { exact: true }).fill(input.phone);
  await page.getByLabel("Correo electrónico", { exact: true }).fill(input.email);
  await page.getByLabel("Contraseña", { exact: true }).fill(input.password);
  await page.getByLabel("Repetir contraseña", { exact: true }).fill(input.password);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  await expect(page.getByText(/Te hemos enviado un correo para verificar tu cuenta/)).toBeVisible();
  const email = await waitForEmail(input.email, "Verifica tu correo");
  const url = email.text.match(/https?:\/\/\S+/)?.[0];
  expect(url).toBeTruthy();
  await page.goto(appUrlFor(url!));
  await expect(page.getByText("Tu correo está verificado")).toBeVisible();
  await page.getByRole("link", { name: "Entrar en mi cuenta" }).click();
  await expect(page).toHaveURL(/\/cuenta$/);
}

test("BC-D público: multiservicio con tercero, sesión invitada y lista de espera", async ({
  page,
}) => {
  test.setTimeout(360_000);
  const suffix = randomUUID().slice(0, 8);
  const baseDay = futureOpenDate(40);
  const sessionName = `Sesión pública D ${suffix}`;
  const guestEmail = `guest-d-${suffix}@example.test`;
  const beneficiaryEmail = `benef-d-${suffix}@example.test`;
  const seriesEmail = `serie-d-${suffix}@example.test`;
  const sessionId = `e2e-d-session-${suffix}`;
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const snapshot = await snapshotSettings(db);
  const bookingsToClean: string[] = [];
  try {
    await enablePublicFlowSettings(db);
    const pair = await findServiceStaffPair(db);
    // Public advanced booking as guest with third-party beneficiary.
    await page.goto("/reservar/avanzada");
    await waitForReactHydration(page, 'select[name="item0ServiceId"]');
    await page.locator('select[name="item0ServiceId"]').selectOption(pair.service_a);
    await page.getByRole("button", { name: "Añadir servicio" }).click();
    await page.locator('select[name="item1ServiceId"]').selectOption(pair.service_b);
    await page.getByRole("button", { name: "Ver profesionales" }).click();
    await expect(page).toHaveURL(/item0ServiceId=/);
    await page.getByRole("link", { name: `${pair.staff_first} ${pair.staff_last}` }).first().click();
    await waitForReactHydration(page, 'input[name="date"]');
    await page.locator('input[name="date"]').fill(baseDay);
    await page.getByRole("button", { name: "Ver horas" }).click();
    await expect(page).toHaveURL(new RegExp(`date=${baseDay}`));
    await page.getByRole("link", { name: /10:00/ }).first().click();
    await expect(page.getByText(/Duración total:/)).toBeVisible();
    await page.fill('input[name="firstName"]', "Invitado");
    await page.fill('input[name="lastName"]', suffix);
    await page.fill('input[name="phone"]', `+3469${Math.floor(1000000 + Math.random() * 8999999)}`);
    await page.fill('input[name="email"]', guestEmail);
    await page.locator('input[name="privacyAccepted"]').check();
    await page.locator("summary", { hasText: "Reservar para otra persona" }).click();
    await page.locator('input[name="thirdParty"]').check();
    await page.fill('input[name="beneficiaryFirstName"]', "Beneficiaria");
    await page.fill('input[name="beneficiaryLastName"]', suffix);
    await page.fill('input[name="beneficiaryEmail"]', beneficiaryEmail);
    await page.getByRole("button", { name: "Confirmar reserva" }).click();
    await expect(page).toHaveURL(/\/reservar\/confirmacion\?ref=BK-/);
    const reference = new URL(page.url()).searchParams.get("ref")!;
    const bookingRow = await db.query<{ id: string }>(
      `SELECT id FROM "Booking" WHERE reference = $1`,
      [reference],
    );
    const bookingId = bookingRow.rows[0]!.id;
    bookingsToClean.push(bookingId);
    const bookingItems = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM "BookingItem" WHERE "bookingId" = $1`,
      [bookingId],
    );
    expect(Number(bookingItems.rows[0]!.count)).toBe(2);
    const beneficiaryRow = await db.query<{ email: string; verifiedAt: Date | null }>(
      `SELECT email, "verifiedAt" AS "verifiedAt" FROM "BookingBeneficiary" WHERE "bookingId" = $1`,
      [bookingId],
    );
    expect(beneficiaryRow.rows[0]?.email).toBe(beneficiaryEmail);
    expect(beneficiaryRow.rows[0]?.verifiedAt).toBeNull();
    const beneficiaryCustomer = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM "CustomerContact" WHERE type = 'email' AND value = $1`,
      [beneficiaryEmail],
    );
    expect(Number(beneficiaryCustomer.rows[0]!.count)).toBe(0);
    const beneficiaryMail = await waitForEmail(beneficiaryEmail, "Confirma tu cita");
    const beneficiaryUrl = beneficiaryMail.text.match(/https?:\/\/\S+/)?.[0];
    expect(beneficiaryUrl).toBeTruthy();
    await page.goto(appUrlFor(beneficiaryUrl!));
    await page.getByRole("button", { name: "Confirmar y verificar" }).click();
    await expect(page.getByText("Beneficiario verificado correctamente.")).toBeVisible();
    const verifiedRow = await db.query<{ verifiedAt: Date | null }>(
      `SELECT "verifiedAt" AS "verifiedAt" FROM "BookingBeneficiary" WHERE "bookingId" = $1`,
      [bookingId],
    );
    expect(verifiedRow.rows[0]?.verifiedAt).not.toBeNull();

    // Public session enrollment as guest with token confirmation and partial cancellation.
    await createSessionFixture(db, {
      id: sessionId,
      name: sessionName,
      serviceId: pair.service_a,
      staffId: pair.staff_id,
      startsAt: madridInstant(baseDay, "11:00"),
      endsAt: madridInstant(baseDay, "12:00"),
      capacityMax: 4,
      priceCents: 1000,
    });
    await page.goto("/sesiones");
    const sessionCard = page.locator("li").filter({ hasText: sessionName }).first();
    await expect(sessionCard).toBeVisible();
    await sessionCard.getByRole("link", { name: "Inscribirme" }).click();
    await expect(page).toHaveURL(new RegExp(`/sesiones/${sessionId}`));
    await waitForReactHydration(page, 'input[name="firstName"]');
    await page.fill('input[name="firstName"]', "Invitada");
    await page.fill('input[name="lastName"]', suffix);
    await page.fill('input[name="phone"]', `+3468${Math.floor(1000000 + Math.random() * 8999999)}`);
    await page.fill('input[name="email"]', `sesion-${suffix}@example.test`);
    await page.fill('input[name="seatsCount"]', "2");
    await page.fill('textarea[name="participantNames"]', "Ana D\nLuis D");
    await page.locator('input[name="privacyAccepted"]').check();
    await page.getByRole("button", { name: "Confirmar reserva" }).click();
    await expect(page).toHaveURL(/\/sesiones\/inscripcion\//);
    await expect(page.getByRole("heading", { name: "Tu inscripción en la sesión" })).toBeVisible();
    await page.getByRole("button", { name: "Confirmar inscripción" }).click();
    await expect(page.getByText("Inscripción confirmada.")).toBeVisible();
    await page.locator('form input[name="seatId"]').first().check();
    await page.locator('textarea[name="reason"]').fill("Una persona no puede asistir");
    await page.getByRole("button", { name: "Cancelar plazas" }).click();
    await expect(page.getByText("Plazas canceladas correctamente.")).toBeVisible();
    const sessionSeats = await db.query<{ booked: string; cancelled: string }>(
      `SELECT
         COUNT(*) FILTER (WHERE status = 'booked')::text AS booked,
         COUNT(*) FILTER (WHERE status = 'cancelled')::text AS cancelled
       FROM "GroupSessionSeat" WHERE "sessionId" = $1`,
      [sessionId],
    );
    expect(Number(sessionSeats.rows[0]!.booked)).toBe(1);
    expect(Number(sessionSeats.rows[0]!.cancelled)).toBe(1);

    // Public guest waiting list with token and explicit offer conversion.
    await page.goto("/lista-espera");
    await waitForReactHydration(page, 'select[name="targetType"]');
    await page.selectOption('select[name="targetType"]', "service");
    await page.selectOption('select[name="serviceId"]', pair.service_a);
    await page.selectOption('select[name="staffId"]', pair.staff_id);
    await page.fill('input[name="firstName"]', "Espera");
    await page.fill('input[name="lastName"]', suffix);
    await page.fill('input[name="phone"]', `+3467${Math.floor(1000000 + Math.random() * 8999999)}`);
    await page.fill('input[name="email"]', `wait-d-${suffix}@example.test`);
    await page.fill('input[name="preferredDateFrom"]', addDays(baseDay, 7));
    await page.locator('input[name="privacyAccepted"]').check();
    await page.getByRole("button", { name: "Confirmar reserva" }).click();
    await expect(page).toHaveURL(/\/lista-espera\//);
    await expect(page.getByRole("heading", { name: "Tu lista de espera" })).toBeVisible();
    const waitToken = page.url().split("/lista-espera/")[1]!.split("?")[0]!;
    const entryRow = await db.query<{ id: string }>(
      `SELECT id FROM "WaitlistEntry" WHERE "guestEmail" = $1 ORDER BY "createdAt" DESC LIMIT 1`,
      [`wait-d-${suffix}@example.test`],
    );
    const entryId = entryRow.rows[0]!.id;
    const offerId = `e2e-d-offer-${suffix}`;
    await db.query(
      `INSERT INTO "WaitlistOffer" ("id","entryId","startsAt","endsAt","staffId","expiresAt","status","updatedAt")
       VALUES ($1,$2,$3,$4,$5,$6,'active',NOW())`,
      [
        offerId,
        entryId,
        madridInstant(addDays(baseDay, 7), "10:00"),
        madridInstant(addDays(baseDay, 7), "10:30"),
        pair.staff_id,
        new Date(Date.now() + 30 * 60_000),
      ],
    );
    await db.query(
      `UPDATE "WaitlistEntry" SET status = 'offered', "offerExpiresAt" = $2, "updatedAt" = NOW() WHERE id = $1`,
      [entryId, new Date(Date.now() + 30 * 60_000)],
    );
    await page.goto(`/lista-espera/${waitToken}`);
    await expect(page.getByText("Oferta · Activa")).toBeVisible();
    await page.getByRole("button", { name: "Convertir oferta" }).click();
    await expect(page).toHaveURL(/\/reserva\//);
    const convertedEntry = await db.query<{
      status: string;
      convertedBookingId: string | null;
    }>(
      `SELECT status, "convertedBookingId" AS "convertedBookingId" FROM "WaitlistEntry" WHERE id = $1`,
      [entryId],
    );
    expect(convertedEntry.rows[0]?.status).toBe("converted");
    expect(convertedEntry.rows[0]?.convertedBookingId).toBeTruthy();
    if (convertedEntry.rows[0]?.convertedBookingId) {
      bookingsToClean.push(convertedEntry.rows[0].convertedBookingId);
    }

    // Public recurring series as guest with access token, then cancel one occurrence.
    await page.goto("/reservar/series");
    await waitForReactHydration(page, 'select[name="serviceId"]');
    await page.selectOption('select[name="serviceId"]', pair.service_a);
    await page.selectOption('select[name="staffId"]', pair.staff_id);
    await page.fill('input[name="name"]', `Serie invitada D ${suffix}`);
    await page.fill('input[name="startDate"]', addDays(baseDay, 14));
    await page.fill('input[name="count"]', "2");
    await page.fill('input[name="time"]', "13:00");
    await page.getByRole("button", { name: "Previsualizar serie" }).click();
    await expect(page).toHaveURL(/preview=1/);
    await expect(page.getByRole("heading", { name: "Previsualización" })).toBeVisible();
    await page.fill('input[name="firstName"]', "Serie");
    await page.fill('input[name="lastName"]', suffix);
    await page.fill('input[name="phone"]', `+3465${Math.floor(1000000 + Math.random() * 8999999)}`);
    await page.fill('input[name="email"]', seriesEmail);
    await page.locator('input[name="privacyAccepted"]').check();
    await page.getByRole("button", { name: "Confirmar reserva" }).click();
    await expect(page).toHaveURL(/\/reserva\//);
    await expect(page.getByRole("heading", { name: "Gestionar serie recurrente" })).toBeVisible();
    const guestSeriesRow = await db.query<{ id: string }>(
      `SELECT id FROM "Series" WHERE name = $1 ORDER BY "createdAt" DESC LIMIT 1`,
      [`Serie invitada D ${suffix}`],
    );
    const guestSeriesId = guestSeriesRow.rows[0]!.id;
    const guestSeriesBookings = await db.query<{ id: string }>(
      `SELECT id FROM "Booking" WHERE "seriesId" = $1 ORDER BY "occurrenceKey" ASC`,
      [guestSeriesId],
    );
    expect(guestSeriesBookings.rows.length).toBe(2);
    const guestCancelForm = page
      .locator("form")
      .filter({ has: page.getByRole("button", { name: "Cancelar esta" }) })
      .first();
    await guestCancelForm.locator('input[name="reason"]').fill("Cancelo la primera ocurrencia");
    await guestCancelForm.getByRole("button", { name: "Cancelar esta" }).click();
    await expect(page).toHaveURL(/serie_cancelada=1/);
    await expect(page.getByText("Cancelación de la serie aplicada.")).toBeVisible();
    const guestSeriesCancelled = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM "Booking" WHERE "seriesId" = $1 AND "commercialStatus" = 'cancelled'`,
      [guestSeriesId],
    );
    expect(Number(guestSeriesCancelled.rows[0]!.count)).toBe(1);
  } finally {
    try {
      if (bookingsToClean.length > 0) {
        await db.query(`DELETE FROM "Booking" WHERE id = ANY($1::text[])`, [bookingsToClean]);
      }
      const customerEmails = [guestEmail, `sesion-${suffix}@example.test`, `wait-d-${suffix}@example.test`, seriesEmail];
      await db.query(`DELETE FROM "Booking" WHERE "customerId" IN (SELECT c.id FROM "Customer" c JOIN "CustomerContact" cc ON cc."customerId" = c.id WHERE cc.value = ANY($1::text[]))`, [customerEmails]);
      await db.query(`DELETE FROM "Series" WHERE "customerId" IN (SELECT c.id FROM "Customer" c JOIN "CustomerContact" cc ON cc."customerId" = c.id WHERE cc.value = ANY($1::text[]))`, [customerEmails]);
      await db.query(`DELETE FROM "WaitlistEntry" WHERE "customerId" IN (SELECT c.id FROM "Customer" c JOIN "CustomerContact" cc ON cc."customerId" = c.id WHERE cc.value = ANY($1::text[]))`, [customerEmails]);
      await db.query(`DELETE FROM "WaitlistEntry" WHERE "guestEmail" = $1`, [`wait-d-${suffix}@example.test`]);
      await db.query(`DELETE FROM "GroupSession" WHERE id = $1`, [sessionId]);
      await db.query(`DELETE FROM "Customer" WHERE id IN (SELECT c.id FROM "Customer" c JOIN "CustomerContact" cc ON cc."customerId" = c.id WHERE cc.value = ANY($1::text[]))`, [customerEmails]);
      await restoreSettings(db, snapshot);
    } finally {
      await db.end();
    }
  }
});

test("BC-D cliente: series, cancelación parcial, sesión y lista de espera en área cliente", async ({
  page,
}) => {
  test.setTimeout(360_000);
  const suffix = randomUUID().slice(0, 8);
  const baseDay = futureOpenDate(60);
  const email = `cliente-d-${suffix}@example.test`;
  const password = `Clave-D-${suffix}-2026`;
  const seriesName = `Serie pública D ${suffix}`;
  const sessionName = `Sesión cliente D ${suffix}`;
  const sessionId = `e2e-d-csession-${suffix}`;
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const snapshot = await snapshotSettings(db);
  try {
    await enablePublicFlowSettings(db);
    const pair = await findServiceStaffPair(db);
    await registerCustomer(page, {
      firstName: "Cliente",
      lastName: `D ${suffix}`,
      email,
      password,
      phone: `+3466${Math.floor(1000000 + Math.random() * 8999999)}`,
    });
    for (const accountPath of [
      "/cuenta/sesiones",
      "/cuenta/series",
      "/cuenta/lista-espera",
    ]) {
      await page.goto(accountPath);
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      const serious = results.violations.filter(
        (violation) => violation.impact === "serious" || violation.impact === "critical",
      );
      expect(
        serious.map((violation) => ({
          id: violation.id,
          targets: violation.nodes.map((node) => node.target.join(" ")),
        })),
        `Violaciones graves de accesibilidad en ${accountPath}`,
      ).toEqual([]);
    }
    const customerRow = await db.query<{ id: string }>(
      `SELECT id FROM "Customer" WHERE "userId" = (SELECT id FROM "User" WHERE email = $1)`,
      [email.toLowerCase()],
    );
    const customerId = customerRow.rows[0]!.id;

    // Public series with preview and atomic creation.
    await page.goto("/reservar/series");
    await expect(page.getByRole("heading", { name: "Reservar serie recurrente" })).toBeVisible();
    await page.selectOption('select[name="serviceId"]', pair.service_a);
    await page.selectOption('select[name="staffId"]', pair.staff_id);
    await page.fill('input[name="name"]', seriesName);
    await page.fill('input[name="startDate"]', baseDay);
    await page.fill('input[name="count"]', "2");
    await page.fill('input[name="time"]', "13:00");
    await page.getByRole("button", { name: "Previsualizar serie" }).click();
    await expect(page).toHaveURL(/preview=1/);
    await expect(page.getByRole("heading", { name: "Previsualización" })).toBeVisible();
    await expect(page.getByText(/disponibles/)).toBeVisible();
    await page.locator('input[name="privacyAccepted"]').check();
    await page.getByRole("button", { name: "Confirmar reserva" }).click();
    await expect(page).toHaveURL(/\/cuenta\/series\?creada=1/);
    await expect(page.getByText("Serie creada correctamente.")).toBeVisible();
    const seriesRow = await db.query<{ id: string }>(
      `SELECT id FROM "Series" WHERE name = $1 ORDER BY "createdAt" DESC LIMIT 1`,
      [seriesName],
    );
    const seriesId = seriesRow.rows[0]!.id;
    const seriesBookings = await db.query<{ id: string }>(
      `SELECT id FROM "Booking" WHERE "seriesId" = $1 ORDER BY "occurrenceKey" ASC`,
      [seriesId],
    );
    expect(seriesBookings.rows.length).toBe(2);

    // Account series: cancel one occurrence and reschedule the other.
    await page.goto("/cuenta/series");
    const seriesCard = page.locator("li").filter({ hasText: seriesName }).first();
    await expect(seriesCard).toBeVisible();
    const cancelOccurrence = seriesCard
      .locator("form")
      .filter({ has: page.locator('button', { hasText: "Cancelar esta" }) })
      .first();
    await cancelOccurrence.locator('input[name="reason"]').fill("Cancelo la primera");
    await cancelOccurrence.getByRole("button", { name: "Cancelar esta" }).click();
    await expect(page).toHaveURL(/\/cuenta\/series\?cancelada=1/);
    await expect(page.getByText("Cancelación aplicada.")).toBeVisible();
    const cancelledCount = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM "Booking" WHERE "seriesId" = $1 AND "commercialStatus" = 'cancelled'`,
      [seriesId],
    );
    expect(Number(cancelledCount.rows[0]!.count)).toBe(1);
    const rescheduleForm = page
      .locator("li")
      .filter({ hasText: seriesName })
      .first()
      .locator("form")
      .filter({ has: page.locator('button', { hasText: "Reprogramar" }) })
      .first();
    await rescheduleForm.locator('input[name="date"]').fill(addDays(baseDay, 8));
    await rescheduleForm.locator('input[name="time"]').fill("13:00");
    await rescheduleForm.getByRole("button", { name: "Reprogramar" }).click();
    await expect(page).toHaveURL(/\/cuenta\/series\?reprogramada=1/);
    await expect(page.getByText("Reprogramación aplicada.")).toBeVisible();

    // Public multi-service booking as authenticated customer, after partial cancel in account.
    const multiDay = addDays(baseDay, 14);
    await page.goto("/reservar/avanzada");
    await waitForReactHydration(page, 'select[name="item0ServiceId"]');
    await page.locator('select[name="item0ServiceId"]').selectOption(pair.service_a);
    await page.getByRole("button", { name: "Añadir servicio" }).click();
    await page.locator('select[name="item1ServiceId"]').selectOption(pair.service_b);
    await page.getByRole("button", { name: "Ver profesionales" }).click();
    await page.getByRole("link", { name: `${pair.staff_first} ${pair.staff_last}` }).first().click();
    await waitForReactHydration(page, 'input[name="date"]');
    await page.locator('input[name="date"]').fill(multiDay);
    await page.getByRole("button", { name: "Ver horas" }).click();
    await expect(page).toHaveURL(new RegExp(`date=${multiDay}`));
    await page.getByRole("link", { name: /10:00/ }).first().click();
    await expect(page.getByText(/Duración total:/)).toBeVisible();
    await page.locator('input[name="privacyAccepted"]').check();
    await page.getByRole("button", { name: "Confirmar reserva" }).click();
    await expect(page).toHaveURL(/\/cuenta\/citas\/[^/?]+\?creada=1/);
    const bookingId = new URL(page.url()).pathname.split("/").pop()!;
    await expect(page.getByRole("heading", { name: "Cancelación parcial" })).toBeVisible();
    const partialForm = page
      .locator("form")
      .filter({ has: page.getByRole("button", { name: "Cancelar este servicio" }) })
      .first();
    await partialForm.locator('input[name="reason"]').fill("Cancelo un servicio");
    await partialForm.getByRole("button", { name: "Cancelar este servicio" }).click();
    await expect(page).toHaveURL(/\?parcial=1$/);
    await expect(page.getByText("Servicio cancelado correctamente.")).toBeVisible();
    const activeItems = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM "BookingItem" WHERE "bookingId" = $1 AND fulfillment <> 'cancelled'`,
      [bookingId],
    );
    expect(Number(activeItems.rows[0]!.count)).toBe(1);

    // Public session as customer, confirm and partial cancel in account.
    await createSessionFixture(db, {
      id: sessionId,
      name: sessionName,
      serviceId: pair.service_a,
      staffId: pair.staff_id,
      startsAt: madridInstant(addDays(baseDay, 15), "12:00"),
      endsAt: madridInstant(addDays(baseDay, 15), "13:00"),
      capacityMax: 5,
      priceCents: 1200,
    });
    await page.goto(`/sesiones/${sessionId}`);
    await waitForReactHydration(page, 'input[name="seatsCount"]');
    await page.fill('input[name="seatsCount"]', "2");
    await page.locator('input[name="privacyAccepted"]').check();
    await page.getByRole("button", { name: "Confirmar reserva" }).click();
    await expect(page).toHaveURL(/\/cuenta\/sesiones\?creada=1/);
    const accountSessionCard = page.locator("li").filter({ hasText: sessionName }).first();
    await expect(accountSessionCard).toBeVisible();
    await accountSessionCard.getByRole("button", { name: "Confirmar inscripción" }).click();
    await expect(page).toHaveURL(/\/cuenta\/sesiones\?confirmada=1/);
    await expect(page.getByText("Inscripción confirmada.")).toBeVisible();
    const cancelSessionForm = page
      .locator("li")
      .filter({ hasText: sessionName })
      .first()
      .locator("form")
      .filter({ has: page.getByRole("button", { name: "Cancelar plazas" }) })
      .first();
    await cancelSessionForm.locator('input[name="seatId"]').first().check();
    await cancelSessionForm.locator('input[name="reason"]').fill("Cancelo una plaza");
    await cancelSessionForm.getByRole("button", { name: "Cancelar plazas" }).click();
    await expect(page).toHaveURL(/\/cuenta\/sesiones\?cancelada=1/);
    await expect(page.getByText("Plazas canceladas correctamente.")).toBeVisible();

    // Public waiting list as customer + offer conversion in account.
    await page.goto("/lista-espera");
    await waitForReactHydration(page, 'select[name="targetType"]');
    await page.selectOption('select[name="targetType"]', "service");
    await page.selectOption('select[name="serviceId"]', pair.service_a);
    await page.selectOption('select[name="staffId"]', pair.staff_id);
    await page.fill('input[name="preferredDateFrom"]', addDays(baseDay, 21));
    await page.locator('input[name="privacyAccepted"]').check();
    await page.getByRole("button", { name: "Confirmar reserva" }).click();
    await expect(page).toHaveURL(/\/cuenta\/lista-espera\?creada=1/);
    const entryRow = await db.query<{ id: string }>(
      `SELECT id FROM "WaitlistEntry" WHERE "customerId" = $1 ORDER BY "createdAt" DESC LIMIT 1`,
      [customerId],
    );
    const entryId = entryRow.rows[0]!.id;
    const offerId = `e2e-d-coffer-${suffix}`;
    await db.query(
      `INSERT INTO "WaitlistOffer" ("id","entryId","startsAt","endsAt","staffId","expiresAt","status","updatedAt")
       VALUES ($1,$2,$3,$4,$5,$6,'active',NOW())`,
      [
        offerId,
        entryId,
        madridInstant(addDays(baseDay, 21), "11:00"),
        madridInstant(addDays(baseDay, 21), "11:30"),
        pair.staff_id,
        new Date(Date.now() + 30 * 60_000),
      ],
    );
    await db.query(
      `UPDATE "WaitlistEntry" SET status = 'offered', "offerExpiresAt" = $2, "updatedAt" = NOW() WHERE id = $1`,
      [entryId, new Date(Date.now() + 30 * 60_000)],
    );
    await page.goto("/cuenta/lista-espera");
    const waitlistCard = page.locator("li").filter({ hasText: "Oferta" }).first();
    await expect(waitlistCard).toBeVisible();
    await waitlistCard.getByRole("button", { name: "Convertir oferta" }).click();
    await expect(page).toHaveURL(/\/cuenta\/lista-espera\?convertida=1/);
    await expect(page.getByText("Oferta convertida correctamente.")).toBeVisible();
    const converted = await db.query<{ status: string; convertedBookingId: string | null }>(
      `SELECT status, "convertedBookingId" AS "convertedBookingId" FROM "WaitlistEntry" WHERE id = $1`,
      [entryId],
    );
    expect(converted.rows[0]?.status).toBe("converted");
    expect(converted.rows[0]?.convertedBookingId).toBeTruthy();
  } finally {
    try {
      const customerRow = await db.query<{ id: string }>(
        `SELECT id FROM "Customer" WHERE "userId" = (SELECT id FROM "User" WHERE email = $1)`,
        [email.toLowerCase()],
      );
      const customerId = customerRow.rows[0]?.id;
      if (customerId) {
        await db.query(`DELETE FROM "Booking" WHERE "customerId" = $1`, [customerId]);
        await db.query(`DELETE FROM "Series" WHERE "customerId" = $1`, [customerId]);
        await db.query(`DELETE FROM "WaitlistOffer" WHERE "entryId" IN (SELECT id FROM "WaitlistEntry" WHERE "customerId" = $1)`, [customerId]);
        await db.query(`DELETE FROM "WaitlistEntry" WHERE "customerId" = $1`, [customerId]);
        await db.query(`DELETE FROM "GroupSessionEnrollment" WHERE "customerId" = $1`, [customerId]);
        await db.query(`DELETE FROM "Customer" WHERE id = $1`, [customerId]);
      }
      await db.query(`DELETE FROM "GroupSession" WHERE id = $1`, [sessionId]);
      await restoreSettings(db, snapshot);
    } finally {
      await db.end();
    }
  }
});
