import { randomUUID } from "node:crypto";

import { expect, type Page, test } from "@playwright/test";
import { waitForReactHydration } from "./helpers/hydration";
import { hashPassword } from "better-auth/crypto";
// @ts-expect-error pg no incluye declaraciones de tipos en este proyecto.
import { Client } from "pg";

import es from "../../src/messages/es.json";

const baseUrl = process.env.E2E_BASE_URL ?? "http://localhost:3000";

interface PgResult {
  rows: Array<Record<string, unknown>>;
}

interface PgClient {
  connect(): Promise<void>;
  end(): Promise<void>;
  query(sql: string, params?: unknown[]): Promise<PgResult>;
}

const REPORT_KEYS = [
  "overview",
  "staff",
  "resources",
  "sessions",
  "catalog",
  "financial",
] as const;

type ReportKey = (typeof REPORT_KEYS)[number];

function newId(): string {
  return randomUUID();
}

function absoluteUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return `${baseUrl}${path.startsWith("/") ? path : `/${path}`}`;
}

async function signIn(page: Page, email?: string, password?: string) {
  const resolvedEmail = email ?? process.env.E2E_OWNER_EMAIL;
  const resolvedPassword = password ?? process.env.E2E_OWNER_PASSWORD;
  if (!resolvedEmail || !resolvedPassword) {
    throw new Error("Faltan las credenciales E2E.");
  }
  await page.goto("/login");
  await waitForReactHydration(page, "#email");
  await page.getByLabel("Email", { exact: true }).fill(resolvedEmail);
  await page.getByLabel("Contraseña", { exact: true }).fill(resolvedPassword);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

function localDateKey(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function localDateAndTime(
  date: Date,
  timeZone: string,
): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    time: `${get("hour")}:${get("minute")}`,
  };
}

function addDays(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  const next = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, (day ?? 1) + days));
  return next.toISOString().slice(0, 10);
}

function weekdayOf(dateKey: string): number {
  return new Date(`${dateKey}T00:00:00.000Z`).getUTCDay();
}

function daysBetween(fromDateKey: string, toDateKey: string): number {
  const from = Date.parse(`${fromDateKey}T00:00:00.000Z`);
  const to = Date.parse(`${toDateKey}T00:00:00.000Z`);
  return Math.round((to - from) / 86_400_000);
}

function minutesToTime(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function zonedDateTimeToUtc(
  dateKey: string,
  timeKey: string,
  timeZone: string,
): Date {
  const [year, month, day] = dateKey.split("-").map(Number);
  const [hour, minute] = timeKey.split(":").map(Number);
  const targetUtc = Date.UTC(
    year ?? 1970,
    (month ?? 1) - 1,
    day ?? 1,
    hour ?? 0,
    minute ?? 0,
    0,
  );
  let guess = targetUtc;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(guess));
    const get = (type: string) =>
      Number(parts.find((part) => part.type === type)?.value ?? "0");
    const representedAsUtc = Date.UTC(
      get("year"),
      get("month") - 1,
      get("day"),
      get("hour"),
      get("minute"),
      get("second"),
    );
    const difference = representedAsUtc - targetUtc;
    if (difference === 0) break;
    guess -= difference;
  }
  return new Date(guess);
}

function asDate(value: unknown): Date {
  return value instanceof Date ? value : new Date(String(value));
}

function isoDay(offsetDays: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

interface CalendarFixture {
  suffix: string;
  timezone: string;
  date: string;
  secondDate: string;
  categoryId: string;
  serviceId: string;
  serviceName: string;
  staffA: { id: string; name: string };
  staffB: { id: string; name: string };
  resourceId: string;
  resourceName: string;
  customerId: string;
  customerName: string;
  groupSessionId: string;
  tempBusinessHourId: string | null;
  slots: {
    slot1: string;
    slot2: string;
    slot3: string;
  };
}

interface BookingFixture {
  id: string;
  reference: string;
  startsAt: Date;
  endsAt: Date;
  durationMinutes: number;
  staffId: string | null;
  status: string;
}

function displayStatusFromPair(
  commercialStatus: string,
  fulfillmentStatus: string,
): string {
  const pairs: Record<string, string> = {
    "pending/scheduled": "pending",
    "confirmed/scheduled": "confirmed",
    "confirmed/in_progress": "in_progress",
    "confirmed/completed": "completed",
    "confirmed/no_show": "no_show",
    "confirmed/interrupted": "interrupted",
    "cancelled/cancelled": "cancelled",
    "expired/cancelled": "expired",
  };
  const status = pairs[`${commercialStatus}/${fulfillmentStatus}`];
  if (!status) {
    throw new Error(
      `Combinación de estados no permitida: ${commercialStatus}/${fulfillmentStatus}.`,
    );
  }
  return status;
}

async function loadBooking(db: PgClient, reference: string): Promise<BookingFixture> {
  const result = await db.query(
    `SELECT b."id", b."reference",
            b."commercialStatus"::text AS "commercialStatus",
            b."fulfillmentStatus"::text AS "fulfillmentStatus",
            i."startsAt", i."endsAt", i."durationMinutes", i."staffId"
       FROM "Booking" b
       JOIN "BookingItem" i ON i."bookingId" = b."id" AND i."order" = 1
      WHERE b."reference" = $1`,
    [reference],
  );
  const row = result.rows[0];
  if (!row) throw new Error(`No se encontró la reserva ${reference}.`);
  return {
    id: String(row.id),
    reference: String(row.reference),
    startsAt: asDate(row.startsAt),
    endsAt: asDate(row.endsAt),
    durationMinutes: Number(row.durationMinutes),
    staffId: typeof row.staffId === "string" ? row.staffId : null,
    status: displayStatusFromPair(
      String(row.commercialStatus),
      String(row.fulfillmentStatus),
    ),
  };
}

async function setupCalendarFixture(db: PgClient): Promise<CalendarFixture> {
  const suffix = randomUUID().slice(0, 8);
  const settingsResult = await db.query(
    'SELECT "timezone","maxLeadDays" FROM "BusinessSettings" WHERE "id" = 1',
  );
  const timezone = String(settingsResult.rows[0]?.timezone ?? "Europe/Madrid");
  const maxLeadDays = Number(settingsResult.rows[0]?.maxLeadDays ?? 30);
  const today = localDateKey(new Date(), timezone);

  const hoursResult = await db.query(
    `SELECT "dayOfWeek","opensMinute","closesMinute"
     FROM "BusinessHour"
     WHERE ("closesMinute" - "opensMinute") >= 120
     ORDER BY ("closesMinute" - "opensMinute") DESC
     LIMIT 1`,
  );
  let hour = hoursResult.rows[0];
  let tempBusinessHourId: string | null = null;
  let date = "";

  if (hour) {
    const hourDay = Number(hour.dayOfWeek);
    const preferredMax = Math.min(Math.max(3, maxLeadDays - 8), 40);
    for (let offset = 3; offset <= preferredMax; offset += 1) {
      const candidate = addDays(today, offset);
      if (weekdayOf(candidate) === hourDay) {
        date = candidate;
        break;
      }
    }
    if (!date) {
      const absoluteMax = Math.min(Math.max(3, maxLeadDays - 1), 60);
      for (let offset = 3; offset <= absoluteMax; offset += 1) {
        const candidate = addDays(today, offset);
        if (weekdayOf(candidate) === hourDay) {
          date = candidate;
          break;
        }
      }
    }
  }

  if (!hour || !date) {
    const fallbackDate = addDays(today, 3);
    const fallbackDow = weekdayOf(fallbackDate);
    tempBusinessHourId = newId();
    await db.query(
      'INSERT INTO "BusinessHour" ("id","dayOfWeek","opensMinute","closesMinute") VALUES ($1,$2,$3,$4)',
      [tempBusinessHourId, fallbackDow, 2 * 60, 6 * 60],
    );
    hour = {
      dayOfWeek: fallbackDow,
      opensMinute: 2 * 60,
      closesMinute: 6 * 60,
    };
    date = fallbackDate;
  }

  const opensMinute = Number(hour.opensMinute);
  const candidateSecondDate = addDays(date, 7);
  const secondDate =
    daysBetween(today, candidateSecondDate) <= Math.max(1, maxLeadDays - 1)
      ? candidateSecondDate
      : date;

  const categoryId = newId();
  const serviceId = newId();
  const staffAId = newId();
  const staffBId = newId();
  const staffServiceAId = newId();
  const staffServiceBId = newId();
  const resourceId = newId();
  const requirementId = newId();
  const customerId = newId();
  const absenceId = newId();
  const blockId = newId();
  const resourceBlockId = newId();
  const groupSessionId = newId();
  const serviceName = `H5 Servicio ${suffix}`;
  const staffAName = `H5 StaffA ${suffix}`;
  const staffBName = `H5 StaffB ${suffix}`;
  const resourceName = `H5 Recurso ${suffix}`;
  const customerName = `H5 Cliente ${suffix}`;
  const phone = `+3468${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;

  const timeAt = (minute: number) =>
    zonedDateTimeToUtc(date, minutesToTime(minute), timezone);
  const absenceStart = timeAt(opensMinute);
  const absenceEnd = timeAt(opensMinute + 10);
  const blockStart = timeAt(opensMinute + 10);
  const blockEnd = timeAt(opensMinute + 20);
  const resourceBlockStart = timeAt(opensMinute + 20);
  const resourceBlockEnd = timeAt(opensMinute + 30);
  const groupStart = timeAt(opensMinute + 45);
  const groupEnd = timeAt(opensMinute + 60);

  await db.query(
    'INSERT INTO "ServiceCategory" ("id","name","slug","updatedAt") VALUES ($1,$2,$3,NOW())',
    [categoryId, `H5 Categoría ${suffix}`, `h5-cat-${suffix}`],
  );
  await db.query(
    `INSERT INTO "Service" ("id","name","slug","priceCents","durationMinutes","categoryId","updatedAt")
     VALUES ($1,$2,$3,2000,15,$4,NOW())`,
    [serviceId, serviceName, `h5-servicio-${suffix}`, categoryId],
  );
  await db.query(
    'INSERT INTO "Staff" ("id","firstName","lastName","updatedAt") VALUES ($1,$2,$3,NOW())',
    [staffAId, staffAName, "Prueba"],
  );
  await db.query(
    'INSERT INTO "Staff" ("id","firstName","lastName","updatedAt") VALUES ($1,$2,$3,NOW())',
    [staffBId, staffBName, "Prueba"],
  );
  await db.query(
    'INSERT INTO "StaffService" ("id","staffId","serviceId","updatedAt") VALUES ($1,$2,$3,NOW())',
    [staffServiceAId, staffAId, serviceId],
  );
  await db.query(
    'INSERT INTO "StaffService" ("id","staffId","serviceId","updatedAt") VALUES ($1,$2,$3,NOW())',
    [staffServiceBId, staffBId, serviceId],
  );
  await db.query(
    `INSERT INTO "Resource" ("id","name","slug","kind","capacity","updatedAt")
     VALUES ($1,$2,$3,'exclusive',1,NOW())`,
    [resourceId, resourceName, `h5-recurso-${suffix}`],
  );
  await db.query(
    `INSERT INTO "ServiceResourceRequirement" ("id","serviceId","resourceId","quantity","updatedAt")
     VALUES ($1,$2,$3,1,NOW())`,
    [requirementId, serviceId, resourceId],
  );
  await db.query(
    `INSERT INTO "Customer" ("id","firstName","lastName","updatedAt")
     VALUES ($1,$2,'Prueba',NOW())`,
    [customerId, customerName],
  );
  await db.query(
    `INSERT INTO "CustomerContact" ("id","customerId","type","value","isPrimary","updatedAt")
     VALUES ($1,$2,'phone',$3,true,NOW())`,
    [`h5-contact-${suffix}`, customerId, phone],
  );
  await db.query(
    `INSERT INTO "StaffAbsence" ("id","staffId","kind","startsAt","endsAt","notes")
     VALUES ($1,$2,'absence',$3,$4,$5)`,
    [absenceId, staffAId, absenceStart, absenceEnd, `Ausencia H5 ${suffix}`],
  );
  await db.query(
    `INSERT INTO "ManualBlock" ("id","staffId","startsAt","endsAt","reason")
     VALUES ($1,$2,$3,$4,$5)`,
    [blockId, staffAId, blockStart, blockEnd, `Bloqueo H5 ${suffix}`],
  );
  await db.query(
    `INSERT INTO "ResourceBlock" ("id","resourceId","kind","startsAt","endsAt","reason","updatedAt")
     VALUES ($1,$2,'block',$3,$4,$5,NOW())`,
    [
      resourceBlockId,
      resourceId,
      resourceBlockStart,
      resourceBlockEnd,
      `Bloqueo recurso H5 ${suffix}`,
    ],
  );
  await db.query(
    `INSERT INTO "GroupSession"
       ("id","name","serviceId","staffId","startsAt","endsAt","capacityMax","priceMode","priceCents","visibility","active","updatedAt")
     VALUES ($1,$2,$3,$4,$5,$6,8,'per_place',1500,'open',true,NOW())`,
    [
      groupSessionId,
      `H5 Sesión ${suffix}`,
      serviceId,
      staffAId,
      groupStart,
      groupEnd,
    ],
  );

  return {
    suffix,
    timezone,
    date,
    secondDate,
    categoryId,
    serviceId,
    serviceName,
    staffA: { id: staffAId, name: `${staffAName} Prueba` },
    staffB: { id: staffBId, name: `${staffBName} Prueba` },
    resourceId,
    resourceName,
    customerId,
    customerName: `${customerName} Prueba`,
    groupSessionId,
    tempBusinessHourId,
    slots: {
      slot1: minutesToTime(opensMinute + 30),
      slot2: minutesToTime(opensMinute + 60),
      slot3: minutesToTime(opensMinute + 90),
    },
  };
}

async function cleanupCalendarFixture(db: PgClient, fixture: CalendarFixture) {
  const bookingRows = await db.query(
    `SELECT b."id" FROM "Booking" b
      WHERE b."customerId" = $3
         OR EXISTS (
              SELECT 1 FROM "BookingItem" i
               WHERE i."bookingId" = b."id"
                 AND (i."serviceId" = $1 OR i."staffId" = ANY($2::text[]))
            )
         OR EXISTS (
              SELECT 1 FROM "BookingEnvelope" e
               WHERE e."bookingId" = b."id" AND e."staffId" = ANY($2::text[])
            )
         OR EXISTS (
              SELECT 1 FROM "StaffAllocation" a
               WHERE a."bookingId" = b."id" AND a."staffId" = ANY($2::text[])
            )`,
    [fixture.serviceId, [fixture.staffA.id, fixture.staffB.id], fixture.customerId],
  );
  const bookingIds = bookingRows.rows
    .map((row) => row.id)
    .filter((id): id is string => typeof id === "string");
  if (bookingIds.length > 0) {
    await db.query('DELETE FROM "Booking" WHERE "id" = ANY($1::text[])', [
      bookingIds,
    ]);
  }
  await db.query('DELETE FROM "GroupSession" WHERE "id" = $1', [
    fixture.groupSessionId,
  ]);
  await db.query('DELETE FROM "ServiceResourceRequirement" WHERE "serviceId" = $1', [
    fixture.serviceId,
  ]);
  await db.query('DELETE FROM "Service" WHERE "id" = $1', [fixture.serviceId]);
  await db.query('DELETE FROM "Resource" WHERE "id" = $1', [fixture.resourceId]);
  await db.query('DELETE FROM "Staff" WHERE "id" = ANY($1::text[])', [
    [fixture.staffA.id, fixture.staffB.id],
  ]);
  await db.query('DELETE FROM "Customer" WHERE "id" = $1', [fixture.customerId]);
  await db.query('DELETE FROM "ServiceCategory" WHERE "id" = $1', [
    fixture.categoryId,
  ]);
  if (fixture.tempBusinessHourId) {
    await db.query('DELETE FROM "BusinessHour" WHERE "id" = $1', [
      fixture.tempBusinessHourId,
    ]);
  }
}

async function createBookingFromCalendar(
  page: Page,
  fixture: CalendarFixture,
  slotTime: string,
  staffId: string,
): Promise<string> {
  await page.goto(
    `/dashboard/calendar?new=1&date=${fixture.date}&time=${encodeURIComponent(slotTime)}&staffId=${staffId}`,
  );
  const createForm = page.locator("form").filter({
    has: page.locator('select[name="customerId"]'),
  });
  await expect(createForm).toBeVisible();
  await expect(createForm.locator('input[name="date"]')).toHaveValue(
    fixture.date,
  );
  await expect(createForm.locator('input[name="time"]')).toHaveValue(slotTime);
  await createForm
    .locator('select[name="customerId"]')
    .selectOption(fixture.customerId);
  await createForm
    .locator('select[name="serviceId"]')
    .selectOption(fixture.serviceId);
  await createForm.locator('select[name="staffId"]').selectOption(staffId);
  await createForm
    .getByRole("button", { name: /^Crear (?!cliente)/i })
    .click();
  await expect(page).toHaveURL(/created=BK-/);
  const statusMessage = page
    .getByRole("status")
    .filter({ hasText: "Reserva creada" });
  await expect(statusMessage).toBeVisible();
  const reference = (await statusMessage.innerText()).match(/BK-[A-F0-9]+/)?.[0];
  expect(reference, "La reserva creada debe mostrar referencia BK-").toBeTruthy();
  return reference as string;
}

async function expectBookingLocal(
  db: PgClient,
  fixture: CalendarFixture,
  bookingId: string,
  expected: {
    date: string;
    time: string;
    durationMinutes?: number;
    staffId?: string;
  },
) {
  await expect
    .poll(async () => {
      const result = await db.query(
        `SELECT i."startsAt", i."endsAt", i."durationMinutes", i."staffId"
           FROM "BookingItem" i
           JOIN "Booking" b ON b."id" = i."bookingId"
          WHERE b."id" = $1
          ORDER BY i."order" ASC
          LIMIT 1`,
        [bookingId],
      );
      const row = result.rows[0];
      if (!row) return null;
      const local = localDateAndTime(asDate(row.startsAt), fixture.timezone);
      const endMinusStart = Math.round(
        (asDate(row.endsAt).getTime() - asDate(row.startsAt).getTime()) / 60_000,
      );
      return {
        date: local.date,
        time: local.time,
        durationMinutes: Number(row.durationMinutes),
        endMinusStart,
        staffId: typeof row.staffId === "string" ? row.staffId : null,
      };
    })
    .toMatchObject({
      date: expected.date,
      time: expected.time,
      ...(expected.durationMinutes !== undefined
        ? {
            durationMinutes: expected.durationMinutes,
            endMinusStart: expected.durationMinutes,
          }
        : {}),
      ...(expected.staffId ? { staffId: expected.staffId } : {}),
    });
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (inQuotes) {
      if (char === '"') {
        if (line[index + 1] === '"') {
          current += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      cells.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  cells.push(current);
  return cells;
}

function databaseUrlOrThrow(): string {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("Falta DATABASE_URL para el E2E de H5.");
  return databaseUrl;
}

test("H5 calendario: filtros GET/UI, timelines de staff y recursos, tipos no-reserva y creación con ?new=1&date&time", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await signIn(page);
  const db: PgClient = new Client({ connectionString: databaseUrlOrThrow() });
  await db.connect();
  let fixture: CalendarFixture | null = null;
  try {
    fixture = await setupCalendarFixture(db);
    const referenceA = await createBookingFromCalendar(
      page,
      fixture,
      fixture.slots.slot1,
      fixture.staffA.id,
    );
    const referenceB = await createBookingFromCalendar(
      page,
      fixture,
      fixture.slots.slot2,
      fixture.staffB.id,
    );
    const bookingA = await loadBooking(db, referenceA);
    const bookingB = await loadBooking(db, referenceB);
    expect(bookingA.id).toBeTruthy();
    expect(bookingB.id).toBeTruthy();

    const list = page.locator("[data-calendar-event-list]");
    const baseUrlPath = `/dashboard/calendar?view=day&date=${fixture.date}`;
    const filters = page.locator("[data-calendar-filters]");

    // Filtro GET por tipo: solo ausencias y select reflejando el valor.
    await page.goto(`${baseUrlPath}&type=absence`);
    await expect(page.locator("#calendar-filter-type")).toHaveValue("absence");
    await expect(
      list.locator('[data-calendar-event-type="absence"]').first(),
    ).toBeVisible();
    await expect(list.locator('[data-calendar-event-type="booking"]')).toHaveCount(0);
    await expect(list.locator('[data-calendar-event-type="block"]')).toHaveCount(0);

    // Día completo: eventos de reserva y no reserva visibles con data-calendar-*.
    await page.goto(baseUrlPath);
    await expect(filters).toBeVisible();
    await expect(
      filters.getByRole("button", { name: "Limpiar filtros", exact: true }),
    ).toBeVisible();
    await expect(
      list.locator('[data-calendar-event-type="absence"]').first(),
    ).toBeVisible();
    await expect(
      list.locator('[data-calendar-event-type="block"]').first(),
    ).toBeVisible();
    await expect(
      list.locator('[data-calendar-event-type="resource_block"]').first(),
    ).toBeVisible();
    await expect(
      list.locator('[data-calendar-event-type="group_session"]').first(),
    ).toBeVisible();
    const itemA = list.locator("li").filter({ hasText: bookingA.reference }).first();
    const itemB = list.locator("li").filter({ hasText: bookingB.reference }).first();
    await expect(itemA).toBeVisible();
    await expect(itemA).toHaveAttribute("data-calendar-event-type", "booking");
    await expect(itemA).toHaveAttribute(
      "data-calendar-event-id",
      `booking:${bookingA.id}`,
    );

    // Los eventos de CalendarKit son botones accesibles con aria-label.
    const kitEvent = page.locator("button[data-ck-event-id]").first();
    await expect(kitEvent).toBeVisible();
    const kitLabel = await kitEvent.getAttribute("aria-label");
    expect(kitLabel?.trim().length ?? 0).toBeGreaterThan(0);

    // Filtros UI: profesional, recurso, servicio, categoría, estado, tipo y sesiones.
    const staffFilter = filters.getByRole("combobox", {
      name: /^Filtrar por /,
    });
    await staffFilter.selectOption(fixture.staffA.id);
    await expect(page).toHaveURL(new RegExp(`staffId=${fixture.staffA.id}`));
    await expect(itemA).toBeVisible();
    await expect(itemB).toHaveCount(0);

    await page.goto(baseUrlPath);
    await page
      .locator("#calendar-filter-resource")
      .selectOption(fixture.resourceId);
    await expect(page).toHaveURL(new RegExp(`resourceId=${fixture.resourceId}`));
    await expect(itemA).toBeVisible();
    await expect(list.locator('[data-calendar-event-type="absence"]')).toHaveCount(0);

    await page.goto(baseUrlPath);
    await page.locator("#calendar-filter-service").selectOption(fixture.serviceId);
    await expect(page).toHaveURL(new RegExp(`serviceId=${fixture.serviceId}`));
    await expect(itemA).toBeVisible();
    await expect(list.locator('[data-calendar-event-type="absence"]')).toHaveCount(0);

    await page.goto(baseUrlPath);
    await page.locator("#calendar-filter-category").selectOption(fixture.categoryId);
    await expect(page).toHaveURL(new RegExp(`categoryId=${fixture.categoryId}`));
    await expect(itemA).toBeVisible();
    await expect(list.locator('[data-calendar-event-type="absence"]')).toHaveCount(0);

    await page.goto(baseUrlPath);
    await page.locator("#calendar-filter-status").selectOption(bookingA.status);
    await expect(page).toHaveURL(new RegExp(`status=${bookingA.status}`));
    await expect(itemA).toBeVisible();
    await expect(list.locator('[data-calendar-event-type="absence"]')).toHaveCount(0);

    await page.goto(baseUrlPath);
    await page.locator("#calendar-filter-type").selectOption("absence");
    await expect(page).toHaveURL(/type=absence/);
    await expect(
      list.locator('[data-calendar-event-type="absence"]').first(),
    ).toBeVisible();
    await expect(list.locator('[data-calendar-event-type="booking"]')).toHaveCount(0);

    await page.goto(baseUrlPath);
    await expect(
      list.locator('[data-calendar-event-type="group_session"]').first(),
    ).toBeVisible();
    await page.locator("#calendar-filter-sessions").selectOption("0");
    await expect(page).toHaveURL(/sessions=0/);
    await expect(list.locator('[data-calendar-event-type="group_session"]')).toHaveCount(0);

    // Vista/timeline resource: primero recursos y luego profesionales.
    await page.goto(baseUrlPath);
    const resourceView = page.locator('[data-calendar-view="resource"]');
    await expect(resourceView).toBeVisible();
    await resourceView.click();
    await expect(page).toHaveURL(/view=resource/);
    await expect(resourceView).toHaveAttribute("aria-pressed", "true");
    const timelineFilter = page.locator("#calendar-filter-timeline");
    await expect(timelineFilter).toBeVisible();
    await expect(timelineFilter).toHaveValue("resources");
    await expect(
      list.locator('[data-calendar-event-type="resource_block"]').first(),
    ).toBeVisible();
    await expect(list.locator('[data-calendar-event-type="absence"]')).toHaveCount(0);
    await expect(
      list.locator("li").filter({ hasText: fixture.resourceName }).first(),
    ).toBeVisible();

    await timelineFilter.selectOption("staff");
    await expect(page).toHaveURL(/timeline=staff/);
    await expect(
      list.locator('[data-calendar-event-type="absence"]').first(),
    ).toBeVisible();
    await expect(list.locator('[data-calendar-event-type="resource_block"]')).toHaveCount(0);
    await expect(
      list.locator("li").filter({ hasText: bookingA.reference }).first(),
    ).toBeVisible();
  } finally {
    if (fixture) await cleanupCalendarFixture(db, fixture);
    await db.end();
  }
});

/**
 * Limitación documentada de drag/resize real con CalendarKit:
 * el calendario usa @dnd-kit (PointerSensor con activationConstraint.distance=8),
 * DragOverlay y celdas droppables posicionadas en una rejilla temporal absoluta
 * dependiente de viewport, dayStartHour/dayEndHour y timezone. Automatizar el
 * arrastre con coordenadas de ratón es sensible al layout/scroll y no se puede
 * considerar fiable sin ejecución real; no se simula un éxito de drag. La
 * operación equivalente se cubre de forma accesible con el diálogo «Gestionar»
 * (reprogramar fecha/hora, duración y profesional) y su rollback ante conflicto.
 */
test("H5 calendario: Gestionar reprograma fecha/hora/duración/profesional y conflicto revierte con alert", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await signIn(page);
  const db: PgClient = new Client({ connectionString: databaseUrlOrThrow() });
  await db.connect();
  let fixture: CalendarFixture | null = null;
  try {
    fixture = await setupCalendarFixture(db);
    const referenceA = await createBookingFromCalendar(
      page,
      fixture,
      fixture.slots.slot1,
      fixture.staffA.id,
    );
    await createBookingFromCalendar(
      page,
      fixture,
      fixture.slots.slot2,
      fixture.staffA.id,
    );
    const bookingA = await loadBooking(db, referenceA);
    const baseUrlPath = `/dashboard/calendar?view=day&date=${fixture.date}`;
    const list = page.locator("[data-calendar-event-list]");
    const itemA = () =>
      list.locator("li").filter({ hasText: bookingA.reference }).first();

    await page.goto(baseUrlPath);
    await expect(itemA()).toBeVisible();
    await itemA().locator("[data-calendar-manage]").click();
    const dialog = page.locator("dialog[data-calendar-edit-dialog]");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel("Fecha", { exact: true })).toBeVisible();
    await expect(dialog.getByLabel("Hora", { exact: true })).toBeVisible();
    await expect(dialog.getByLabel("Duración (min)", { exact: true })).toBeVisible();
    await expect(dialog.getByLabel("Profesional", { exact: true })).toBeVisible();

    // Conflicto: mover la reserva A encima de la reserva B (mismo profesional).
    await dialog.getByLabel("Hora", { exact: true }).fill(fixture.slots.slot2);
    await dialog
      .getByRole("button", { name: "Guardar cambios", exact: true })
      .click();
    const editError = dialog.locator('[data-calendar-edit-error][role="alert"]');
    await expect(editError).toBeVisible();
    await expect(editError).toContainText(/solapa|conflicto|no está disponible/i);
    await expectBookingLocal(db, fixture, bookingA.id, {
      date: fixture.date,
      time: fixture.slots.slot1,
      durationMinutes: 15,
      staffId: fixture.staffA.id,
    });
    await dialog.getByRole("button", { name: "Cancelar", exact: true }).click();
    await expect(dialog).not.toBeVisible();

    // Rollback visible tras recarga: la reserva conserva su hora original.
    await page.reload();
    await expect(itemA()).toBeVisible();
    await expect(itemA()).toContainText(fixture.slots.slot1);
    await expect(itemA()).not.toContainText(fixture.slots.slot2);

    // Éxito: fecha (misma o +7 días), hora, duración y profesional.
    await itemA().locator("[data-calendar-manage]").click();
    await expect(dialog).toBeVisible();
    await dialog
      .getByLabel("Fecha", { exact: true })
      .fill(fixture.secondDate);
    await dialog.getByLabel("Hora", { exact: true }).fill(fixture.slots.slot3);
    await dialog
      .getByLabel("Duración (min)", { exact: true })
      .fill("30");
    await dialog
      .getByLabel("Profesional", { exact: true })
      .selectOption(fixture.staffB.id);
    await dialog
      .getByRole("button", { name: "Guardar cambios", exact: true })
      .click();
    await expect(dialog).not.toBeVisible();
    await expect(page.locator("[data-calendar-status]")).toContainText(
      "Cita actualizada.",
    );
    await expectBookingLocal(db, fixture, bookingA.id, {
      date: fixture.secondDate,
      time: fixture.slots.slot3,
      durationMinutes: 30,
      staffId: fixture.staffB.id,
    });

    await page.goto(
      `/dashboard/calendar?view=day&date=${fixture.secondDate}`,
    );
    await expect(
      list.locator("li").filter({ hasText: bookingA.reference }).first(),
    ).toContainText(fixture.slots.slot3);
    await expect(
      list.locator("li").filter({ hasText: bookingA.reference }).first(),
    ).toContainText(fixture.staffB.name);
  } finally {
    if (fixture) await cleanupCalendarFixture(db, fixture);
    await db.end();
  }
});

test("H5 informes: owner ve importes, filtros y tablas accesibles; CSV/PDF seguros, errores y móvil", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await signIn(page);
  const from = isoDay(-30);
  const to = isoDay(30);

  await page.goto("/dashboard/reports");
  await expect(
    page.getByRole("heading", { level: 1, name: "Informes" }),
  ).toBeVisible();
  const filterForm = page.locator("form").filter({
    has: page.locator('select[name="report"]'),
  });
  await expect(filterForm).toBeVisible();
  const reportOptions = await filterForm
    .locator('select[name="report"] option')
    .evaluateAll((options) =>
      options.map((option) => (option as HTMLOptionElement).value),
    );
  expect(reportOptions).toEqual(expect.arrayContaining([...REPORT_KEYS]));

  await filterForm.locator('input[name="from"]').fill(from);
  await filterForm.locator('input[name="to"]').fill(to);
  await filterForm.locator('input[name="compare"]').check();
  await filterForm
    .getByRole("button", { name: "Aplicar filtros", exact: true })
    .click();
  await expect(page).toHaveURL(/report=overview/);
  await expect(page).toHaveURL(/compare=1/);
  await expect(page.locator('input[name="from"]')).toHaveValue(from);
  await expect(page.locator('input[name="to"]')).toHaveValue(to);
  await expect(page.getByText(/Comparado con el periodo anterior:/)).toBeVisible();

  // Cambiar de informe desde la UI.
  await filterForm.locator('select[name="report"]').selectOption("staff");
  await filterForm
    .getByRole("button", { name: "Aplicar filtros", exact: true })
    .click();
  await expect(page).toHaveURL(/report=staff/);
  await expect(
    page.getByRole("heading", {
      level: 2,
      name: es.reports.definitions.staff.title,
    }),
  ).toBeVisible();

  // Todos los informes: título, tabla con caption/thead/th y filas (aunque vacías).
  for (const key of REPORT_KEYS) {
    await page.goto(
      `/dashboard/reports?report=${key}&from=${from}&to=${to}`,
    );
    await expect(
      page.getByRole("heading", { level: 1, name: "Informes" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", {
        level: 2,
        name: es.reports.definitions[key as ReportKey].title,
      }),
    ).toBeVisible();
    const table = page
      .locator('section[aria-labelledby^="report-table-"] table')
      .first();
    await expect(table).toBeVisible();
    await expect(table.locator("caption")).not.toBeEmpty();
    expect(await table.locator("thead th[scope='col']").count()).toBeGreaterThan(0);
    await expect(table.locator("tbody")).toBeVisible();
    expect(await table.locator("tbody tr").count()).toBeGreaterThan(0);
    if (key === "financial") {
      await expect(
        page.getByRole("cell", { name: "Importe previsto", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("cell", { name: "Importe realizado", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("cell", { name: "Cobros registrados", exact: true }),
      ).toBeVisible();
      await expect(table).toContainText("—");
    }
  }

  // CSV con cookies de sesión: BOM, CRLF, cabeceras/datos, sin fórmulas y no-store.
  const csvResponse = await page.request.get(
    absoluteUrl(
      `/api/reports/export?${new URLSearchParams({
        report: "overview",
        format: "csv",
        from,
        to,
        compare: "1",
      }).toString()}`,
    ),
  );
  expect(csvResponse.status()).toBe(200);
  expect(csvResponse.headers()["content-type"]).toContain("text/csv");
  expect(csvResponse.headers()["cache-control"]).toContain("no-store");
  expect(csvResponse.headers()["content-disposition"]).toContain("attachment");
  expect(csvResponse.headers()["content-disposition"]).toContain(".csv");
  expect(csvResponse.headers()["x-content-type-options"]).toBe("nosniff");
  const csvBuffer = await csvResponse.body();
  expect([csvBuffer[0], csvBuffer[1], csvBuffer[2]]).toEqual([0xef, 0xbb, 0xbf]);
  const csvText = csvBuffer.toString("utf8").replace(/^\uFEFF/, "");
  const csvLines = csvText.split(/\r\n/).filter((line) => line.length > 0);
  expect(csvLines.length).toBeGreaterThan(1);
  const csvHeaders = splitCsvLine(csvLines[0] ?? "");
  expect(csvHeaders.some((header) => header.includes("Indicador"))).toBe(true);
  expect(csvHeaders.some((header) => header.includes("Valor"))).toBe(true);
  expect(csvText).toContain("Reservas totales");
  expect(csvText).toContain("Ocupación");
  for (const line of csvLines) {
    for (const cell of splitCsvLine(line)) {
      expect(cell, `Celda CSV potencialmente peligrosa: ${cell}`).not.toMatch(
        /^[\t\r]|^[ \t\r\n]*[=+\-@]/,
      );
    }
  }

  // PDF: cabecera %PDF-, content-type, attachment y no-store.
  const pdfResponse = await page.request.get(
    absoluteUrl(
      `/api/reports/export?${new URLSearchParams({
        report: "overview",
        format: "pdf",
        from,
        to,
      }).toString()}`,
    ),
  );
  expect(pdfResponse.status()).toBe(200);
  expect(pdfResponse.headers()["content-type"]).toContain("application/pdf");
  expect(pdfResponse.headers()["content-disposition"]).toContain("attachment");
  expect(pdfResponse.headers()["content-disposition"]).toContain(".pdf");
  expect(pdfResponse.headers()["cache-control"]).toContain("no-store");
  expect(pdfResponse.headers()["x-content-type-options"]).toBe("nosniff");
  const pdfBuffer = await pdfResponse.body();
  expect(pdfBuffer.subarray(0, 5).toString("latin1")).toBe("%PDF-");
  expect(pdfBuffer.byteLength).toBeGreaterThan(1000);

  // El owner sí puede exportar el informe financiero.
  const financialExport = await page.request.get(
    absoluteUrl(
      `/api/reports/export?${new URLSearchParams({
        report: "financial",
        format: "csv",
        from,
        to,
      }).toString()}`,
    ),
  );
  expect(financialExport.status()).toBe(200);
  const financialText = await financialExport.text();
  expect(financialText).toContain("Importe previsto");
  expect(financialText).toContain("Cobros registrados");
  expect(financialText).toContain("—");

  // Filtro inválido: 400 JSON sanitizado y no-store.
  const invalidResponse = await page.request.get(
    absoluteUrl(
      `/api/reports/export?${new URLSearchParams({
        report: "overview",
        format: "csv",
        from: "2026-99-99",
        to,
      }).toString()}`,
    ),
  );
  expect(invalidResponse.status()).toBe(400);
  expect(invalidResponse.headers()["content-type"]).toContain("application/json");
  expect(invalidResponse.headers()["cache-control"]).toContain("no-store");
  const invalidBody = (await invalidResponse.json()) as Record<string, unknown>;
  expect(Object.keys(invalidBody).sort()).toEqual(["error", "ok"]);
  expect(invalidBody.ok).toBe(false);
  expect(typeof invalidBody.error).toBe("string");
  expect(JSON.stringify(invalidBody)).not.toContain("stack");
  expect(JSON.stringify(invalidBody)).not.toContain("node_modules");

  // Móvil: /dashboard/reports sin desbordamiento horizontal.
  for (const width of [320, 375, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/dashboard/reports");
    await expect(
      page.getByRole("heading", { level: 1, name: "Informes" }),
    ).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        ),
      )
      .toBeLessThanOrEqual(1);
  }
});

test("H5 informes: exportación sin sesión responde 401 JSON no-store", async ({
  request,
}) => {
  test.setTimeout(30_000);
  const response = await request.get(
    absoluteUrl("/api/reports/export?report=overview&format=csv"),
  );
  expect(response.status()).toBe(401);
  expect(response.headers()["content-type"]).toContain("application/json");
  expect(response.headers()["cache-control"]).toContain("no-store");
  const body = (await response.json()) as Record<string, unknown>;
  expect(Object.keys(body).sort()).toEqual(["error", "ok"]);
  expect(body.ok).toBe(false);
  expect(typeof body.error).toBe("string");
});

test("H5 informes: recepción y profesional no ven importes y respetan permisos de exportación", async ({
  browser,
}) => {
  test.setTimeout(150_000);
  const db: PgClient = new Client({ connectionString: databaseUrlOrThrow() });
  await db.connect();
  const suffix = randomUUID().slice(0, 8);
  const emailReception = `h5-reception-${suffix}@example.test`;
  const emailStaff = `h5-staff-${suffix}@example.test`;
  const password = `H5-Reportes-${suffix}-2026`;
  const userIdReception = newId();
  const userIdStaff = newId();
  const accountIdReception = newId();
  const accountIdStaff = newId();
  const staffRecordId = newId();
  const from = isoDay(-30);
  const to = isoDay(30);
  try {
    const passwordHash = await hashPassword(password);
    await db.query(
      `INSERT INTO "User" ("id","name","email","emailVerified","role","createdAt","updatedAt")
       VALUES ($1,$2,$3,true,$4,NOW(),NOW())`,
      [userIdReception, "Recepción H5", emailReception, "receptionist"],
    );
    await db.query(
      `INSERT INTO "User" ("id","name","email","emailVerified","role","createdAt","updatedAt")
       VALUES ($1,$2,$3,true,$4,NOW(),NOW())`,
      [userIdStaff, "Profesional H5", emailStaff, "staff"],
    );
    await db.query(
      `INSERT INTO "Account" ("id","accountId","providerId","userId","password","createdAt","updatedAt")
       VALUES ($1,$2,'credential',$3,$4,NOW(),NOW())`,
      [accountIdReception, userIdReception, userIdReception, passwordHash],
    );
    await db.query(
      `INSERT INTO "Account" ("id","accountId","providerId","userId","password","createdAt","updatedAt")
       VALUES ($1,$2,'credential',$3,$4,NOW(),NOW())`,
      [accountIdStaff, userIdStaff, userIdStaff, passwordHash],
    );
    await db.query(
      `INSERT INTO "Staff" ("id","firstName","lastName","userId","updatedAt")
       VALUES ($1,'Profesional','H5',$2,NOW())`,
      [staffRecordId, userIdStaff],
    );

    const receptionContext = await browser.newContext({
      baseURL: baseUrl,
      viewport: { width: 1280, height: 900 },
    });
    const receptionPage = await receptionContext.newPage();
    try {
      await signIn(receptionPage, emailReception, password);
      await receptionPage.goto("/dashboard/reports");
      await expect(
        receptionPage.getByRole("heading", { level: 1, name: "Informes" }),
      ).toBeVisible();
      const options = await receptionPage
        .locator('select[name="report"] option')
        .evaluateAll((nodes) =>
          nodes.map((node) => (node as HTMLOptionElement).value),
        );
      expect(options).not.toContain("financial");
      await expect(
        receptionPage.getByText("Importe previsto", { exact: true }),
      ).toHaveCount(0);
      await expect(
        receptionPage.getByText("Cobros registrados", { exact: true }),
      ).toHaveCount(0);
      await expect(
        receptionPage.getByText(/Tu ámbito de informe está limitado/),
      ).toHaveCount(0);

      const denied = await receptionPage.request.get(
        absoluteUrl(
          `/api/reports/export?${new URLSearchParams({
            report: "financial",
            format: "csv",
            from,
            to,
          }).toString()}`,
        ),
      );
      expect(denied.status()).toBe(403);
      expect(denied.headers()["content-type"]).toContain("application/json");
      expect(denied.headers()["cache-control"]).toContain("no-store");
      const deniedBody = (await denied.json()) as Record<string, unknown>;
      expect(deniedBody.ok).toBe(false);

      const overview = await receptionPage.request.get(
        absoluteUrl(
          `/api/reports/export?${new URLSearchParams({
            report: "overview",
            format: "csv",
            from,
            to,
          }).toString()}`,
        ),
      );
      expect(overview.status()).toBe(200);
      const overviewText = await overview.text();
      expect(overviewText).not.toContain("Importe previsto");
      expect(overviewText).not.toContain("Cobros registrados");
    } finally {
      await receptionContext.close();
    }

    const staffContext = await browser.newContext({
      baseURL: baseUrl,
      viewport: { width: 1280, height: 900 },
    });
    const staffPage = await staffContext.newPage();
    try {
      await signIn(staffPage, emailStaff, password);
      await staffPage.goto("/dashboard/reports");
      await expect(
        staffPage.getByRole("heading", { level: 1, name: "Informes" }),
      ).toBeVisible();
      await expect(
        staffPage.getByText(
          "Tu ámbito de informe está limitado a tus propios datos.",
          { exact: true },
        ),
      ).toBeVisible();
      const options = await staffPage
        .locator('select[name="report"] option')
        .evaluateAll((nodes) =>
          nodes.map((node) => (node as HTMLOptionElement).value),
        );
      expect(options).not.toContain("financial");
      await expect(
        staffPage.getByText("Importe previsto", { exact: true }),
      ).toHaveCount(0);
      await expect(
        staffPage.getByText("Cobros registrados", { exact: true }),
      ).toHaveCount(0);

      const denied = await staffPage.request.get(
        absoluteUrl(
          `/api/reports/export?${new URLSearchParams({
            report: "overview",
            format: "csv",
            from,
            to,
          }).toString()}`,
        ),
      );
      expect(denied.status()).toBe(403);
      expect(denied.headers()["content-type"]).toContain("application/json");
      expect(denied.headers()["cache-control"]).toContain("no-store");
      const deniedBody = (await denied.json()) as Record<string, unknown>;
      expect(deniedBody.ok).toBe(false);
    } finally {
      await staffContext.close();
    }
  } finally {
    await db.query('DELETE FROM "Session" WHERE "userId" = ANY($1::text[])', [
      [userIdReception, userIdStaff],
    ]);
    await db.query('DELETE FROM "Account" WHERE "userId" = ANY($1::text[])', [
      [userIdReception, userIdStaff],
    ]);
    await db.query('DELETE FROM "Staff" WHERE "id" = $1', [staffRecordId]);
    await db.query('DELETE FROM "User" WHERE "id" = ANY($1::text[])', [
      [userIdReception, userIdStaff],
    ]);
    await db.end();
  }
});
