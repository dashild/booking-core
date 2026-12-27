import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

import { expect, type Page, test } from "@playwright/test";
// @ts-expect-error pg no incluye declaraciones de tipos en este proyecto.
import { Client } from "pg";

const baseUrl = process.env.E2E_BASE_URL ?? "http://localhost:3000";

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

function outboxDirectory(): string {
  const configured = process.env.EMAIL_OUTBOX ?? ".local-mail";
  return resolve(process.cwd(), configured);
}

async function waitForEmail(
  to: string,
  subjectPart: string,
  options?: { excludeUrl?: string },
  timeoutMs = 20_000,
): Promise<{ subject: string; text: string; url: string }> {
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
          const url = message.text.match(/https?:\/\/\S+/)?.[0] ?? "";
          if (options?.excludeUrl && url === options.excludeUrl) continue;
          return { subject: message.subject, text: message.text, url };
        }
      } catch {
        // Ignore a message being written concurrently.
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

function nextWeekday(target: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + 1);
  while (date.getUTCDay() !== target) date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

async function openRowAction(page: Page, rowText: string, actionLabel: string) {
  const card = page.locator('[data-slot="resource-card"]').filter({ hasText: rowText }).first();
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Acciones" }).click();
  await page.getByRole("menuitem", { name: actionLabel, exact: true }).click();
}

async function confirmDialog(page: Page) {
  await page.getByRole("button", { name: "Confirmar", exact: true }).click();
}

test("Panel: invitar cliente, activar cuenta, reenviar, desvincular y vincular por email", async ({
  browser,
  page,
}) => {
  test.setTimeout(300_000);
  await signInOwner(page);

  const suffix = randomUUID().slice(0, 8);
  const firstName = `CuentaAdmin ${suffix}`;
  const lastName = "Panel";
  const email = `panel-${suffix}@example.test`;
  const password = `Invitacion-Segura-${suffix}-2026`;
  const phone = `+3470${Math.floor(1000000 + Math.random() * 8999999)}`;

  await page.goto("/dashboard/customers/create");
  await page.getByLabel("Nombre", { exact: true }).fill(firstName);
  await page.getByLabel("Apellidos", { exact: true }).fill(lastName);
  await page.getByRole("textbox", { name: "Teléfono", exact: true }).fill(phone);
  await page.getByLabel("Correo electrónico", { exact: true }).fill(email);
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page).toHaveURL(/\/dashboard\/customers(?:\?flash=saved)?$/);

  const listPath = `/dashboard/customers?q=${encodeURIComponent(firstName)}`;
  await page.goto(listPath);
  let card = page.locator('[data-slot="resource-card"]').filter({ hasText: firstName }).first();
  await expect(card).toBeVisible();
  await expect(card.getByText("Sin cuenta")).toBeVisible();

  await openRowAction(page, firstName, "Crear acceso / Invitar");
  await expect(page.getByText(/Se creará una cuenta web/)).toBeVisible();
  await confirmDialog(page);
  const firstEmail = await waitForEmail(email, "Activa tu cuenta");
  expect(firstEmail.url).toContain("/cuenta/aceptar?token=");

  // Resend generates a fresh invitation token.
  await page.goto(listPath);
  await openRowAction(page, firstName, "Reenviar invitación");
  const resentEmail = await waitForEmail(email, "Activa tu cuenta", {
    excludeUrl: firstEmail.url,
  });
  expect(resentEmail.url).toContain("/cuenta/aceptar?token=");
  expect(resentEmail.url).not.toBe(firstEmail.url);

  await page.goto(listPath);
  card = page.locator('[data-slot="resource-card"]').filter({ hasText: firstName }).first();
  await expect(card.getByText("Cuenta sin verificar")).toBeVisible();

  // The invited customer activates the account with the resent link.
  const customerContext = await browser.newContext({
    baseURL: baseUrl,
    viewport: { width: 390, height: 844 },
  });
  const customer = await customerContext.newPage();
  const consoleErrors: string[] = [];
  customer.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text().slice(0, 200));
  });
  customer.on("pageerror", (error) => consoleErrors.push(error.message.slice(0, 200)));
  try {
    await customer.goto(appUrlFor(resentEmail.url));
    await expect(customer.getByRole("heading", { name: "Activa tu cuenta" })).toBeVisible();
    await expect(customer.locator('input[value="' + email + '"]')).toBeVisible();
    await customer.locator('input[name="password"]').fill(password);
    await customer.locator('input[name="confirmPassword"]').fill(password);
    await customer.getByRole("button", { name: "Activar mi cuenta" }).click();
    await expect(customer).toHaveURL(/\/cuenta\/login\?activada=1$/);
    await expect(customer.getByText("Cuenta activada.")).toBeVisible();
    await customer.getByLabel("Correo electrónico", { exact: true }).fill(email);
    await customer.getByLabel("Contraseña", { exact: true }).fill(password);
    await customer.getByRole("button", { name: "Iniciar sesión" }).click();
    await expect(customer).toHaveURL(/\/cuenta$/);
    await expect(customer.getByRole("heading", { name: `Hola, ${firstName}` })).toBeVisible();
    expect(consoleErrors).toEqual([]);
  } finally {
    await customerContext.close();
  }

  await page.goto(listPath);
  card = page.locator('[data-slot="resource-card"]').filter({ hasText: firstName }).first();
  await expect(card.getByText("Cuenta verificada")).toBeVisible();

  await openRowAction(page, firstName, "Desvincular cuenta");
  await expect(page.getByText(/Se desvinculará la cuenta web/)).toBeVisible();
  await confirmDialog(page);
  await expect.poll(async () => {
    await page.goto(listPath);
    return page.locator('[data-slot="resource-card"]').filter({ hasText: firstName }).first().innerText();
  }).toContain("Sin cuenta");

  await openRowAction(page, firstName, "Vincular cuenta");
  await page.getByLabel("Correo de la cuenta", { exact: true }).fill(email);
  await confirmDialog(page);
  await expect.poll(async () => {
    await page.goto(listPath);
    return page.locator('[data-slot="resource-card"]').filter({ hasText: firstName }).first().innerText();
  }).toContain("Cuenta verificada");
});

test("Panel: reprogramar reserva y reenviar notificación fallida", async ({ page }) => {
  test.setTimeout(300_000);
  await signInOwner(page);

  const suffix = randomUUID().slice(0, 8);
  const serviceName = `Reprog ${suffix}`;
  const customerName = `Cliente Repro ${suffix}`;
  const customerEmail = `repro-${suffix}@example.test`;
  const staffName = `Staff Repro ${suffix}`;
  const day = nextWeekday(2);

  await page.goto("/dashboard/services/create");
  await page.getByLabel("Nombre", { exact: true }).fill(serviceName);
  await page.getByLabel("Slug", { exact: true }).fill(`reprog-${suffix}`);
  await page.getByLabel("Precio (€)", { exact: true }).fill("19");
  await page.getByLabel("Duración (min)", { exact: true }).fill("30");
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page).toHaveURL(/\/dashboard\/services(?:\?flash=saved)?$/);

  await page.goto("/dashboard/customers/create");
  await page.getByLabel("Nombre", { exact: true }).fill(customerName);
  await page.getByLabel("Apellidos", { exact: true }).fill("Prueba");
  await page.getByRole("textbox", { name: "Teléfono", exact: true }).fill(`+3471${Math.floor(1000000 + Math.random() * 8999999)}`);
  await page.getByLabel("Correo electrónico", { exact: true }).fill(customerEmail);
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page).toHaveURL(/\/dashboard\/customers(?:\?flash=saved)?$/);

  await page.goto("/dashboard/staff/create");
  await page.getByLabel("Nombre", { exact: true }).fill(staffName);
  await page.getByLabel("Apellidos", { exact: true }).fill("Prueba");
  await page
    .getByRole("group", { name: "Selección múltiple" })
    .getByLabel(serviceName, { exact: true })
    .check();
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page).toHaveURL(/\/dashboard\/staff(?:\?flash=saved)?$/);

  await page.goto("/dashboard/settings?tab=hours");
  await page.getByRole("combobox", { name: "Día", exact: true }).selectOption("2");
  await page.getByLabel("Apertura", { exact: true }).fill("03:00");
  await page.getByLabel("Cierre", { exact: true }).fill("05:00");
  await page.getByRole("button", { name: "Añadir franja" }).click();
  await expect(page).toHaveURL(/tab=hours&saved=1/);

  await page.goto(`/dashboard/calendar?new=1&date=${day}`);
  await page.getByRole("combobox", { name: "Cliente", exact: true }).selectOption({
    label: `${customerName} Prueba`,
  });
  await page.getByRole("combobox", { name: "Servicio", exact: true }).selectOption({
    label: `${serviceName} (30 min)`,
  });
  await page.getByRole("combobox", { name: /^(Profesional|Barbero)$/ }).selectOption({
    label: `${staffName} Prueba`,
  });
  await page.getByLabel("Hora", { exact: true }).fill("03:00");
  await page
    .locator("form")
    .filter({ has: page.locator('select[name="customerId"]') })
    .getByRole("button", { name: /^Crear (?!cliente)/i })
    .click();
  await expect(page).toHaveURL(/created=BK-/);
  const statusMessage = await page
    .getByRole("status")
    .filter({ hasText: "Reserva creada" })
    .innerText();
  const reference = statusMessage.match(/BK-[A-F0-9]+/)?.[0];
  expect(reference).toBeTruthy();

  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    const bookingRow = await db.query(
      'SELECT id, "startsAt" FROM "Booking" WHERE reference = $1',
      [reference],
    );
    const bookingId = bookingRow.rows[0].id as string;

    await page.goto(`/dashboard/bookings?q=${encodeURIComponent(reference!)}`);
    await openRowAction(page, reference!, "Reprogramar");
    await page.getByLabel("Nueva fecha", { exact: true }).fill(day);
    await page.getByLabel("Nueva hora", { exact: true }).fill("03:30");
    await confirmDialog(page);
    await expect
      .poll(
        async () => {
          const result = await db.query(
            'SELECT "startsAt" FROM "Booking" WHERE id = $1',
            [bookingId],
          );
          return new Intl.DateTimeFormat("es-ES", {
            timeZone: "Europe/Madrid",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          }).format(new Date(result.rows[0]?.startsAt));
        },
        { timeout: 20_000 },
      )
      .toBe("03:30");
    const moved = await db.query(
      'SELECT "startsAt", "endsAt" FROM "Booking" WHERE id = $1',
      [bookingId],
    );
    const movedStart = new Date(moved.rows[0].startsAt);
    expect(movedStart).toBeTruthy();
    const events = await db.query(
      'SELECT type::text AS type, actor::text AS actor, reason FROM "BookingEvent" WHERE "bookingId" = $1 ORDER BY "createdAt" DESC',
      [bookingId],
    );
    expect(
      events.rows.some(
        (row: { type: string; actor: string }) =>
          row.type === "modified" && row.actor === "admin",
      ),
    ).toBe(true);
    const modifiedNotification = await db.query(
      'SELECT kind::text AS kind, status::text AS status FROM "NotificationMessage" WHERE "bookingId" = $1 AND kind = \'booking_modified\'::"BookingNotificationKind"',
      [bookingId],
    );
    expect(modifiedNotification.rows.length).toBeGreaterThan(0);
    await page.goto(`/dashboard/audit?bookingId=${bookingId}`);
    await expect(page.getByRole("heading", { name: "Auditoría" })).toBeVisible();
    await expect(page.getByText("Reserva reprogramada").first()).toBeVisible();
    await expect(page.getByText("Valores anteriores y nuevos").first()).toBeVisible();
    await waitForEmail(customerEmail, "Reserva modificada");

    // A failed notification is visible in the panel and can be resent manually.
    const failedId = `test-failed-${suffix}`;
    const subject = `Fallo manual ${suffix}`;
    await db.query(
      `INSERT INTO "NotificationMessage"
        (id, "bookingId", kind, "dedupeKey", recipient, subject, text, status, attempts, "lastError", "scheduledFor", "createdAt", "updatedAt")
       VALUES
        ($1, $2, 'booking_created'::"BookingNotificationKind", $3, $4, $5, $6, 'failed'::"BookingNotificationStatus", 5, $7, NOW(), NOW(), NOW())`,
      [
        failedId,
        bookingId,
        `${bookingId}:manual-failure-${suffix}`,
        customerEmail,
        subject,
        "Contenido de notificación fallida para reenvío manual.",
        "Error simulado de prueba",
      ],
    );

    await page.goto(
      `/dashboard/notifications?q=${encodeURIComponent(subject)}&status=failed`,
    );
    await expect(page.getByText(subject).first()).toBeVisible();
    await openRowAction(page, subject, "Reenviar");
    await confirmDialog(page);
    await waitForEmail(customerEmail, subject);
    await expect
      .poll(async () => {
        const result = await db.query(
          'SELECT status::text AS status, attempts, "lastError" FROM "NotificationMessage" WHERE id = $1',
          [failedId],
        );
        return result.rows[0];
      }, { timeout: 20_000 })
      .toMatchObject({ status: "sent", attempts: 1, lastError: null });

    await page.goto(`/dashboard/notifications?q=${encodeURIComponent(subject)}`);
    await expect(page.locator('[data-slot="resource-card"]').filter({ hasText: subject }).first()).toBeVisible();
    await expect(
      page.locator('[data-slot="resource-card"]').filter({ hasText: subject }).first(),
    ).toContainText("Enviado");
  } finally {
    await db.end();
  }
});
