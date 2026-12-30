import { randomUUID } from "node:crypto";

import { Temporal } from "@js-temporal/polyfill";
import { expect, type Locator, type Page, test } from "@playwright/test";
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
  await page.getByRole("button", { name: "Iniciar sesión", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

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

function card(page: Page, section: string, text: string): Locator {
  return page.locator(`#${section} li`).filter({ hasText: text }).first();
}

async function waitForHydratedLocator(locator: Locator) {
  await expect
    .poll(async () =>
      locator.evaluate((element) =>
        Object.keys(element).some((key) => key.startsWith("__reactProps$")),
      ),
    )
    .toBe(true);
}

test("Reservas avanzadas: multiservicio, pack, parcial, sesión, serie y lista de espera", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const suffix = randomUUID().slice(0, 8);
  const baseDay = futureOpenDate(35);
  const multiDay = baseDay;
  const packDay = baseDay;
  const waitlistDay = addDays(baseDay, 7);
  const seriesDay = addDays(baseDay, 14);
  const sessionName = `Sesión E2E ${suffix}`;
  const seriesName = `Serie E2E ${suffix}`;
  const packName = `Pack E2E ${suffix}`;
  const packSlug = `pack-e2e-${suffix}`;
  const guestName = `Invitado Espera ${suffix}`;
  const packId = `e2e-pack-${suffix}`;
  const bookingRefs: string[] = [];
  const bookingIds: string[] = [];
  let seriesId: string | null = null;

  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();

  try {
    const pairResult = await db.query<{
      service_a: string;
      service_b: string;
      staff_id: string;
    }>(
      `SELECT s1.id AS service_a, s2.id AS service_b, st.id AS staff_id
       FROM "Staff" st
       JOIN "StaffService" ss1 ON ss1."staffId" = st.id AND ss1.enabled = true AND ss1."archivedAt" IS NULL
       JOIN "Service" s1 ON s1.id = ss1."serviceId" AND s1.active = true AND s1."archivedAt" IS NULL
       JOIN "StaffService" ss2 ON ss2."staffId" = st.id AND ss2.enabled = true AND ss2."archivedAt" IS NULL AND ss2."serviceId" <> ss1."serviceId"
       JOIN "Service" s2 ON s2.id = ss2."serviceId" AND s2.active = true AND s2."archivedAt" IS NULL
       WHERE st.active = true AND st."archivedAt" IS NULL
       ORDER BY st."displayOrder" ASC, s1."displayOrder" ASC, s2."displayOrder" ASC
       LIMIT 1`,
    );
    expect(pairResult.rows.length).toBe(1);
    const { service_a: serviceA, service_b: serviceB, staff_id: staffId } = pairResult.rows[0]!;
    const customerResult = await db.query<{ id: string }>(
      `SELECT id FROM "Customer" WHERE active = true ORDER BY "createdAt" ASC LIMIT 1`,
    );
    expect(customerResult.rows.length).toBe(1);
    const customerId = customerResult.rows[0]!.id;

    await db.query(
      `INSERT INTO "Pack" ("id","name","slug","pricingMode","fixedPriceCents","divisible","active","translations","updatedAt")
       VALUES ($1,$2,$3,'fixed',2500,false,true,'{}'::jsonb,NOW())`,
      [packId, packName, packSlug],
    );
    await db.query(
      `INSERT INTO "PackItem" ("id","packId","serviceId","quantity","order","updatedAt")
       VALUES ($1,$2,$3,1,1,NOW()), ($4,$2,$5,1,2,NOW())`,
      [`e2e-pi-a-${suffix}`, packId, serviceA, `e2e-pi-b-${suffix}`, serviceB],
    );

    await signInOwner(page);
    await page.goto("/dashboard/advanced-bookings");
    await expect(
      page.getByRole("heading", { name: "Reservas avanzadas", exact: true }),
    ).toBeVisible();
    await waitForReactHydration(
      page,
      '#multi-booking-quote-form select[name="qCustomerId"]',
    );

    // 1. Multiservicio: dos servicios consecutivos con cotización y confirmación.
    const quoteForm = page.locator("#multi-booking-quote-form");
    await quoteForm.locator('select[name="qCustomerId"]').selectOption(customerId);
    await quoteForm.locator('select[name="qStaffId"]').selectOption(staffId);
    await quoteForm.locator('input[name="qDate"]').fill(multiDay);
    await quoteForm.locator('input[name="qTime"]').fill("10:00");
    await quoteForm
      .locator('select[name="qItem0ServiceId"]')
      .selectOption(serviceA);
    await quoteForm.getByRole("button", { name: "Añadir servicio" }).click();
    await quoteForm
      .locator('select[name="qItem1ServiceId"]')
      .selectOption(serviceB);
    await quoteForm.getByRole("button", { name: "Cotizar" }).click();
    await expect(page).toHaveURL(/\/dashboard\/advanced-bookings\?.*qCustomerId=/);
    const quoteBox = page.locator("#multi-booking-quote");
    await expect(quoteBox).toBeVisible();
    await expect(quoteBox).toContainText("2 línea(s)");
    await expect(quoteBox).toContainText("Política combinada");
    await expect(quoteBox.locator("tbody tr")).toHaveCount(2);
    await quoteBox.getByRole("button", { name: "Confirmar reserva múltiple" }).click();
    await expect(page).toHaveURL(/\/dashboard\/calendar\?.*created=BK-/);
    const multiRef = new URL(page.url()).searchParams.get("created")!;
    bookingRefs.push(multiRef);
    const multiRow = await db.query<{ id: string; priceCents: number }>(
      `SELECT id, "priceCents" AS "priceCents" FROM "Booking" WHERE reference = $1`,
      [multiRef],
    );
    expect(multiRow.rows.length).toBe(1);
    bookingIds.push(multiRow.rows[0]!.id);
    const multiItems = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM "BookingItem" WHERE "bookingId" = $1 AND fulfillment <> 'cancelled'`,
      [multiRow.rows[0]!.id],
    );
    expect(Number(multiItems.rows[0]!.count)).toBe(2);

    // Cambio de condiciones con selectores (fecha/hora nuevas, sin IDs manuales).
    const termsDay = addDays(baseDay, 7);
    await page.goto(
      `/dashboard/advanced-bookings?qBooking=${encodeURIComponent(multiRef)}#partial-cancellation`,
    );
    const termsCard = card(page, "partial-cancellation", multiRef);
    await termsCard.locator("summary", { hasText: "Cambiar condiciones" }).click();
    const termsForm = termsCard
      .locator("form")
      .filter({ has: page.locator('button', { hasText: "Recotizar y cambiar" }) });
    await waitForHydratedLocator(termsForm.locator('input[name="time"]'));
    await termsForm.locator('input[name="date"]').fill(termsDay);
    await termsForm.locator('input[name="time"]').fill("12:00");
    await termsForm.getByRole("button", { name: "Recotizar y cambiar" }).click();
    await expect
      .poll(async () => {
        const rows = await db.query<{ day: string; hour: number }>(
          `SELECT to_char("startsAt" AT TIME ZONE 'Europe/Madrid', 'YYYY-MM-DD') AS day,
                  EXTRACT(HOUR FROM ("startsAt" AT TIME ZONE 'Europe/Madrid'))::int AS hour
           FROM "BookingItem" WHERE "bookingId" = $1 ORDER BY "order" ASC LIMIT 1`,
          [multiRow.rows[0]!.id],
        );
        return rows.rows[0] ? `${rows.rows[0].day} ${rows.rows[0].hour}` : "";
      })
      .toBe(`${termsDay} 12`);
    await expect(page).toHaveURL(/saved=1#partial-cancellation/);

    // 2. Pack fijo: cotización desde pack y confirmación atómica.
    await page.goto("/dashboard/advanced-bookings");
    await waitForReactHydration(
      page,
      '#multi-booking-quote-form select[name="qCustomerId"]',
    );
    const packForm = page.locator("#multi-booking-quote-form");
    await packForm.locator('select[name="qCustomerId"]').selectOption(customerId);
    await packForm.locator('select[name="qStaffId"]').selectOption(staffId);
    await packForm.locator('input[name="qDate"]').fill(packDay);
    await packForm.locator('input[name="qTime"]').fill("12:00");
    await packForm.locator('select[name="qPackId"]').selectOption(packId);
    await packForm.getByRole("button", { name: "Cotizar" }).click();
    const packQuote = page.locator("#multi-booking-quote");
    await expect(packQuote).toBeVisible();
    await expect(packQuote).toContainText(`pack ${packName}`);
    await expect(packQuote).toContainText("25,00");
    await packQuote.getByRole("button", { name: "Confirmar reserva múltiple" }).click();
    await expect(page).toHaveURL(/\/dashboard\/calendar\?.*created=BK-/);
    const packRef = new URL(page.url()).searchParams.get("created")!;
    bookingRefs.push(packRef);
    const packRow = await db.query<{ id: string; priceCents: number; packId: string }>(
      `SELECT id, "priceCents" AS "priceCents", "packId" AS "packId" FROM "Booking" WHERE reference = $1`,
      [packRef],
    );
    expect(packRow.rows[0]?.packId).toBe(packId);
    expect(packRow.rows[0]?.priceCents).toBe(2500);
    bookingIds.push(packRow.rows[0]!.id);
    const packItems = await db.query<{ count: string; total: string }>(
      `SELECT COUNT(*)::text AS count, COALESCE(SUM("priceCents"),0)::text AS total
       FROM "BookingItem" WHERE "bookingId" = $1 AND fulfillment <> 'cancelled'`,
      [packRow.rows[0]!.id],
    );
    expect(Number(packItems.rows[0]!.count)).toBe(2);
    expect(Number(packItems.rows[0]!.total)).toBe(2500);

    // 3. Cancelación parcial mediante selector de item del panel.
    await page.goto(
      `/dashboard/advanced-bookings?qBooking=${encodeURIComponent(multiRef)}#partial-cancellation`,
    );
    const bookingCard = card(page, "partial-cancellation", multiRef);
    await expect(bookingCard).toBeVisible();
    await bookingCard
      .getByLabel(`Motivo cancelación ${multiRef} item 2`)
      .fill("Cambio de servicio solicitado");
    await bookingCard.getByRole("button", { name: "Cancelar item #2" }).click();
    await expect(page).toHaveURL(/saved=1#partial-cancellation/);
    const partialRow = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM "BookingItem"
       WHERE "bookingId" = $1 AND fulfillment <> 'cancelled'`,
      [multiRow.rows[0]!.id],
    );
    expect(Number(partialRow.rows[0]!.count)).toBe(1);
    const cancelledItem = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM "BookingItem"
       WHERE "bookingId" = $1 AND fulfillment = 'cancelled'`,
      [multiRow.rows[0]!.id],
    );
    expect(Number(cancelledItem.rows[0]!.count)).toBe(1);
    await expect(
      bookingCard.locator("summary", { hasText: "Cambiar condiciones" }),
    ).toHaveCount(0);

    // 4. Sesiones grupales: alta, inscripción, confirmación, cancelación parcial,
    // edición de capacidad y desactivación.
    await page.goto("/dashboard/advanced-bookings#group-sessions");
    const sessionForm = page.locator("#group-session-create-form");
    await sessionForm.locator('input[name="name"]').fill(sessionName);
    await sessionForm.locator('input[name="description"]').fill("Sesión E2E de prueba");
    await sessionForm.locator('input[name="date"]').fill(multiDay);
    await sessionForm.locator('input[name="startTime"]').fill("11:00");
    await sessionForm.locator('input[name="endTime"]').fill("12:00");
    await sessionForm.locator('input[name="capacityMax"]').fill("3");
    await sessionForm.locator('input[name="capacityMin"]').fill("2");
    await sessionForm.locator('input[name="priceCents"]').fill("1000");
    await sessionForm.getByRole("button", { name: "Crear sesión grupal" }).click();
    await expect(page).toHaveURL(/saved=1#group-sessions/);
    let sessionCard = card(page, "group-sessions", sessionName);
    await expect(sessionCard).toBeVisible();
    await expect(sessionCard).toContainText("Aviso: por debajo del mínimo");
    const enrollForm = sessionCard.locator("form").filter({
      has: page.locator(`select[aria-label="Cliente inscripción ${sessionName}"]`),
    });
    await enrollForm
      .locator(`select[aria-label="Cliente inscripción ${sessionName}"]`)
      .selectOption(customerId);
    await enrollForm
      .locator(`input[aria-label="Plazas inscripción ${sessionName}"]`)
      .fill("2");
    await enrollForm.locator('textarea[name="participantNames"]').fill("Ana E2E\nLuis E2E");
    await enrollForm.getByRole("button", { name: "Inscribir" }).click();
    await expect(page).toHaveURL(/saved=1#group-sessions/);
    sessionCard = card(page, "group-sessions", sessionName);
    await expect(sessionCard).toContainText("2/3 plazas");
    await sessionCard.getByRole("button", { name: "Confirmar inscripción" }).click();
    await expect(page).toHaveURL(/saved=1#group-sessions/);
    sessionCard = card(page, "group-sessions", sessionName);
    await expect(sessionCard).toContainText("confirmed");
    await sessionCard.locator('input[name="seatId"]').first().check();
    await sessionCard.getByLabel("Motivo cancelación plazas").fill("Una persona no puede asistir");
    await sessionCard.getByRole("button", { name: "Cancelar plazas" }).click();
    await expect(page).toHaveURL(/saved=1#group-sessions/);
    sessionCard = card(page, "group-sessions", sessionName);
    await expect(sessionCard).toContainText("1/3 plazas");
    const sessionRow = await db.query<{ id: string }>(
      `SELECT id FROM "GroupSession" WHERE name = $1 ORDER BY "createdAt" DESC LIMIT 1`,
      [sessionName],
    );
    const sessionId = sessionRow.rows[0]!.id;
    const enrollmentRow = await db.query<{ totalPriceCents: number; status: string }>(
      `SELECT "totalPriceCents" AS "totalPriceCents", status FROM "GroupSessionEnrollment" WHERE "sessionId" = $1`,
      [sessionId],
    );
    expect(enrollmentRow.rows[0]?.totalPriceCents).toBe(1000);
    const seatsRow = await db.query<{ booked: string; cancelled: string }>(
      `SELECT
         COUNT(*) FILTER (WHERE status = 'booked')::text AS booked,
         COUNT(*) FILTER (WHERE status = 'cancelled')::text AS cancelled
       FROM "GroupSessionSeat" WHERE "sessionId" = $1`,
      [sessionId],
    );
    expect(Number(seatsRow.rows[0]!.booked)).toBe(1);
    expect(Number(seatsRow.rows[0]!.cancelled)).toBe(1);
    await sessionCard.locator("summary").click();
    await sessionCard.locator('input[name="capacityMax"]').fill("4");
    await sessionCard.getByRole("button", { name: "Guardar sesión" }).click();
    await expect(page).toHaveURL(/saved=1#group-sessions/);
    sessionCard = card(page, "group-sessions", sessionName);
    await expect(sessionCard).toContainText("/4 plazas");
    await sessionCard.getByRole("button", { name: "Desactivar sesión" }).click();
    await expect(page).toHaveURL(/saved=1#group-sessions/);
    sessionCard = card(page, "group-sessions", sessionName);
    await expect(sessionCard).toContainText("inactiva/archivada");
    const inactiveRow = await db.query<{ active: boolean }>(
      `SELECT active FROM "GroupSession" WHERE id = $1`,
      [sessionId],
    );
    expect(inactiveRow.rows[0]?.active).toBe(false);

    // 5. Serie de citas: previsualización, creación atómica y cancelación de una ocurrencia.
    await page.goto("/dashboard/advanced-bookings#series");
    const previewForm = page.locator("#series-preview-form");
    await previewForm.locator('input[name="sSeriesName"]').fill(seriesName);
    await previewForm.locator('select[name="sSeriesCustomerId"]').selectOption(customerId);
    await previewForm.locator('select[name="sSeriesServiceId"]').selectOption(serviceA);
    await previewForm.locator('select[name="sSeriesStaffId"]').selectOption(staffId);
    await previewForm.locator('select[name="sSeriesFrequency"]').selectOption("weekly");
    await previewForm.locator('input[name="sSeriesStartDate"]').fill(seriesDay);
    await previewForm.locator('input[name="sSeriesCount"]').fill("2");
    await previewForm.locator('input[name="sSeriesTime"]').fill("13:00");
    await previewForm.getByRole("button", { name: "Previsualizar serie" }).click();
    await expect(page).toHaveURL(/previewSeries=1/);
    const previewBox = page.locator("#series-preview");
    await expect(previewBox).toBeVisible();
    await expect(previewBox).toContainText("2 disponibles");
    await previewBox.getByRole("button", { name: "Crear serie" }).click();
    await expect(page).toHaveURL(/saved=1#series/);
    const seriesRow = await db.query<{ id: string }>(
      `SELECT id FROM "Series" WHERE name = $1 ORDER BY "createdAt" DESC LIMIT 1`,
      [seriesName],
    );
    expect(seriesRow.rows.length).toBe(1);
    seriesId = seriesRow.rows[0]!.id;
    const seriesBookings = await db.query<{ id: string; occurrenceKey: string }>(
      `SELECT id, "occurrenceKey" AS "occurrenceKey" FROM "Booking" WHERE "seriesId" = $1 ORDER BY "occurrenceKey" ASC`,
      [seriesId],
    );
    expect(seriesBookings.rows.length).toBe(2);
    for (const row of seriesBookings.rows) bookingIds.push(row.id);
    const seriesCard = card(page, "series", seriesName);
    await expect(seriesCard).toBeVisible();
    const cancelOccurrenceForm = seriesCard
      .locator("form")
      .filter({ has: page.locator('button', { hasText: "Cancelar esta" }) })
      .first();
    await waitForHydratedLocator(cancelOccurrenceForm.locator('input[name="reason"]'));
    await cancelOccurrenceForm.locator('input[name="reason"]').fill("Cita cancelada por el cliente");
    await cancelOccurrenceForm.getByRole("button", { name: "Cancelar esta" }).click();
    await expect
      .poll(async () => {
        const rows = await db.query<{ count: string }>(
          `SELECT COUNT(*)::text AS count FROM "Booking"
           WHERE "seriesId" = $1 AND "commercialStatus" = 'cancelled'`,
          [seriesId],
        );
        return Number(rows.rows[0]!.count);
      })
      .toBe(1);

    // 6. Lista de espera: alta de invitado, oferta FIFO y conversión explícita.
    await page.goto("/dashboard/advanced-bookings#waitlist");
    const waitlistForm = page.locator("#waitlist-create-form");
    await waitlistForm.locator('select[name="targetType"]').selectOption("service");
    await waitlistForm.locator('select[name="serviceId"]').selectOption(serviceA);
    await waitlistForm.locator('select[name="staffId"]').selectOption(staffId);
    await waitlistForm.locator('input[name="guestName"]').fill(guestName);
    await waitlistForm.locator('input[name="guestPhone"]').fill("+34600123456");
    await waitlistForm.locator('input[name="preferredDateFrom"]').fill(waitlistDay);
    await waitlistForm.locator('input[name="preferredDateTo"]').fill(waitlistDay);
    await waitlistForm.locator('input[name="preferredTimeFrom"]').fill("10:00");
    await waitlistForm.locator('input[name="preferredTimeTo"]').fill("12:00");
    await waitlistForm.getByRole("button", { name: "Añadir a lista de espera" }).click();
    await expect(page).toHaveURL(/saved=1#waitlist/);
    const entryRow = await db.query<{ id: string }>(
      `SELECT id FROM "WaitlistEntry" WHERE "guestName" = $1 ORDER BY "createdAt" DESC LIMIT 1`,
      [guestName],
    );
    const entryId = entryRow.rows[0]!.id;
    const offerId = `e2e-offer-${suffix}`;
    const expiresAt = new Date(Date.now() + 30 * 60_000);
    const offerStartInstant = Temporal.PlainDate.from(waitlistDay)
      .toZonedDateTime({ timeZone: "Europe/Madrid", plainTime: "10:00" })
      .toInstant();
    const offerStarts = offerStartInstant.toString();
    const offerEnds = offerStartInstant.add({ minutes: 30 }).toString();
    await db.query(
      `INSERT INTO "WaitlistOffer" ("id","entryId","startsAt","endsAt","staffId","expiresAt","status","updatedAt")
       VALUES ($1,$2,$3,$4,$5,$6,'active',NOW())`,
      [offerId, entryId, offerStarts, offerEnds, staffId, expiresAt],
    );
    await db.query(
      `UPDATE "WaitlistEntry" SET status = 'offered', "offerExpiresAt" = $2, "updatedAt" = NOW() WHERE id = $1`,
      [entryId, expiresAt],
    );
    await page.goto("/dashboard/advanced-bookings#waitlist");
    const waitlistCard = card(page, "waitlist", guestName);
    await expect(waitlistCard).toBeVisible();
    await expect(waitlistCard).toContainText("10:00");
    const convertButton = waitlistCard.getByRole("button", { name: "Convertir oferta" });
    await waitForHydratedLocator(convertButton);
    await waitlistCard
      .getByLabel("Cliente para convertir oferta de invitado")
      .selectOption(customerId);
    await convertButton.click();
    await expect
      .poll(async () => {
        const rows = await db.query<{ status: string }>(
          `SELECT status FROM "WaitlistEntry" WHERE id = $1`,
          [entryId],
        );
        return rows.rows[0]?.status;
      })
      .toBe("converted");
    const convertedRow = await db.query<{
      status: string;
      convertedBookingId: string | null;
    }>(
      `SELECT status, "convertedBookingId" AS "convertedBookingId" FROM "WaitlistEntry" WHERE id = $1`,
      [entryId],
    );
    expect(convertedRow.rows[0]?.status).toBe("converted");
    expect(convertedRow.rows[0]?.convertedBookingId).toBeTruthy();
    if (convertedRow.rows[0]?.convertedBookingId) {
      bookingIds.push(convertedRow.rows[0].convertedBookingId);
    }
    const acceptedOffer = await db.query<{ status: string }>(
      `SELECT status FROM "WaitlistOffer" WHERE id = $1`,
      [offerId],
    );
    expect(acceptedOffer.rows[0]?.status).toBe("accepted");
  } finally {
    try {
      if (bookingIds.length > 0) {
        await db.query(`DELETE FROM "Booking" WHERE id = ANY($1::text[])`, [bookingIds]);
      }
      if (bookingRefs.length > 0) {
        await db.query(`DELETE FROM "Booking" WHERE reference = ANY($1::text[])`, [bookingRefs]);
      }
      if (seriesId) {
        await db.query(`DELETE FROM "Series" WHERE id = $1`, [seriesId]);
      }
      await db.query(`DELETE FROM "Series" WHERE name = $1`, [seriesName]);
      await db.query(
        `DELETE FROM "WaitlistOffer" WHERE "entryId" IN (SELECT id FROM "WaitlistEntry" WHERE "guestName" = $1)`,
        [guestName],
      );
      await db.query(`DELETE FROM "WaitlistEntry" WHERE "guestName" = $1`, [guestName]);
      await db.query(`DELETE FROM "GroupSession" WHERE name = $1`, [sessionName]);
      await db.query(`DELETE FROM "Pack" WHERE id = $1`, [packId]);
    } finally {
      await db.end();
    }
  }
});
