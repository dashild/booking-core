import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

import { expect, type Page, test } from "@playwright/test";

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

function nextWeekday(target: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + 1);
  while (date.getUTCDay() !== target) date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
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

async function resetPublicRegistration(page: Page) {
  try {
    await page.goto("/dashboard/settings?tab=booking");
    const toggle = page.getByLabel("Permitir registro público de clientes", {
      exact: true,
    });
    if (await toggle.isChecked()) {
      await toggle.uncheck();
      await page
        .getByRole("button", { name: "Guardar configuración de reservas" })
        .click();
      await expect(page).toHaveURL(/tab=booking&saved=1/);
    }
  } catch {
    // Best-effort cleanup so other specs see the default closed registration.
  }
}

test("Registro verificado, reserva, reprogramación, cancelación y perfil del cliente", async ({
  browser,
  page,
}) => {
  test.setTimeout(300_000);
  await signInOwner(page);

  const suffix = randomUUID().slice(0, 8);
  const serviceName = `Cuenta ${suffix}`;
  const staffFirst = `Estilista ${suffix}`;
  const staffLast = "Cliente";
  const firstName = "Cliente";
  const lastName = `Web ${suffix}`;
  const email = `cliente-${suffix}@example.test`;
  const password = `Clave-Segura-${suffix}-2026`;
  const phone = `+3465${Math.floor(1000000 + Math.random() * 8999999)}`;
  const day = nextWeekday(2);

  await page.goto("/dashboard/services/create");
  await page.getByLabel("Nombre", { exact: true }).fill(serviceName);
  await page.getByLabel("Slug", { exact: true }).fill(`cuenta-${suffix}`);
  await page.getByLabel("Precio (€)", { exact: true }).fill("21");
  await page.getByLabel("Duración (min)", { exact: true }).fill("30");
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page).toHaveURL(/\/dashboard\/services(?:\?flash=saved)?$/);

  await page.goto("/dashboard/staff/create");
  await page.getByLabel("Nombre", { exact: true }).fill(staffFirst);
  await page.getByLabel("Apellidos", { exact: true }).fill(staffLast);
  await page
    .getByRole("group", { name: "Selección múltiple" })
    .getByLabel(serviceName, { exact: true })
    .check();
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page).toHaveURL(/\/dashboard\/staff(?:\?flash=saved)?$/);

  await page.goto("/dashboard/settings?tab=booking");
  await page.getByLabel("Permitir reservas online", { exact: true }).check();
  await page.getByLabel("Permitir reservas como invitado", { exact: true }).check();
  await page.getByLabel("Permitir registro público de clientes", { exact: true }).check();
  await page.getByLabel("Permitir cancelaciones online", { exact: true }).check();
  await page.getByLabel("Permitir reprogramaciones online", { exact: true }).check();
  await page.getByLabel("Antelación para cancelar (minutos)").fill("60");
  await page.getByLabel("Antelación para reprogramar (minutos)").fill("60");
  await page.getByRole("button", { name: "Guardar configuración de reservas" }).click();
  await expect(page).toHaveURL(/tab=booking&saved=1/);

  await page.goto("/dashboard/settings?tab=hours");
  await page.getByRole("combobox", { name: "Día", exact: true }).selectOption("2");
  await page.getByLabel("Apertura", { exact: true }).fill("03:00");
  await page.getByLabel("Cierre", { exact: true }).fill("05:00");
  await page.getByRole("button", { name: "Añadir franja" }).click();
  await expect(page).toHaveURL(/tab=hours&saved=1/);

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
    // Public header exposes the account entry point again.
    await customer.goto("/");
    await customer.getByRole("button", { name: "Abrir menú" }).click();
    await expect(customer.getByRole("link", { name: "Mi cuenta" })).toBeVisible();

    await customer.goto("/cuenta/registro");
    await customer.getByLabel("Nombre", { exact: true }).fill(firstName);
    await customer.getByLabel("Apellidos", { exact: true }).fill(lastName);
    await customer.getByLabel("Teléfono", { exact: true }).fill(phone);
    await customer.getByLabel("Correo electrónico", { exact: true }).fill(email);
    await customer.getByLabel("Contraseña", { exact: true }).fill(password);
    await customer.getByLabel("Repetir contraseña", { exact: true }).fill(password);
    await customer.getByRole("checkbox").check();
    await customer.getByRole("button", { name: "Crear cuenta" }).click();
    await expect(
      customer.getByText(/Te hemos enviado un correo para verificar tu cuenta/),
    ).toBeVisible();

    const verificationEmail = await waitForEmail(email, "Verifica tu correo");
    const verificationUrl = verificationEmail.text.match(/https?:\/\/\S+/)?.[0];
    expect(verificationUrl).toBeTruthy();
    await customer.goto(appUrlFor(verificationUrl!));
    await expect(customer).toHaveURL(/\/cuenta\/verificar$/);
    await expect(customer.getByText("Tu correo está verificado")).toBeVisible();
    await customer.getByRole("link", { name: "Entrar en mi cuenta" }).click();
    await expect(customer).toHaveURL(/\/cuenta$/);
    await expect(
      customer.getByRole("heading", { name: `Hola, ${firstName}` }),
    ).toBeVisible();

    for (const width of [320, 375, 430]) {
      await customer.setViewportSize({ width, height: 844 });
      await expect
        .poll(() => customer.evaluate(() => document.documentElement.scrollWidth))
        .toBe(width);
    }
    await customer.setViewportSize({ width: 390, height: 844 });

    // Book as the authenticated customer.
    await customer.goto("/reservar");
    await customer.getByRole("link", { name: new RegExp(serviceName) }).click();
    await customer.getByRole("link", { name: `${staffFirst} ${staffLast}` }).click();
    await customer.locator('input[type="date"][name="date"]').fill(day);
    await customer.getByRole("button", { name: "Ver horas" }).click();
    await customer.getByRole("link", { name: /04:00/ }).first().click();
    await expect(customer.getByText(/Reservando como/)).toBeVisible();
    await customer.getByLabel("Notas para el negocio (opcional)").fill("Primera visita de prueba");
    await customer.getByRole("checkbox").check();
    await customer.getByRole("button", { name: "Confirmar reserva" }).click();
    await expect(customer).toHaveURL(/\/cuenta\/citas\/[^/?]+\?creada=1$/);
    await expect(customer.getByText("Reserva creada.")).toBeVisible();
    await expect(customer.getByRole("heading", { name: serviceName })).toBeVisible();
    await expect(customer.getByText("04:00–04:30")).toBeVisible();
    await expect(customer.getByText("Primera visita de prueba")).toBeVisible();
    const bookingPath = new URL(customer.url()).pathname;

    await customer.goto("/cuenta/citas");
    await expect(customer.getByRole("heading", { name: "Mis citas" })).toBeVisible();
    await expect(customer.getByText(serviceName)).toBeVisible();

    // Reschedule to another slot on the same day.
    await customer.goto(bookingPath);
    await customer.getByLabel("Fecha", { exact: true }).last().fill(day);
    await customer.getByRole("button", { name: "Ver horas" }).click();
    await expect(customer).toHaveURL(new RegExp(`date=${day}`));
    await customer.getByText("04:30", { exact: true }).click();
    await customer.getByRole("button", { name: "Confirmar nueva hora" }).click();
    await expect(customer).toHaveURL(/reprogramada=1$/);
    await expect(customer.getByText("La cita se ha reprogramado.")).toBeVisible();
    await expect(customer.getByText("04:30–05:00")).toBeVisible();
    await expect(customer.getByRole("heading", { name: "Cita reprogramada" })).toBeVisible();
    await waitForEmail(email, "Reserva modificada");

    // Cancel from the detail page with the native dialog.
    await customer.getByRole("button", { name: "Cancelar cita" }).click();
    const dialog = customer.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("Motivo (opcional)").fill("Me surgió un imprevisto");
    await dialog.getByRole("button", { name: "Confirmar cancelación" }).click();
    await expect(customer).toHaveURL(/cancelada=1$/);
    await expect(customer.getByText("La cita se ha cancelado correctamente.")).toBeVisible();
    await expect(customer.getByText("Cancelada", { exact: true }).first()).toBeVisible();
    await expect(customer.getByRole("heading", { name: "Cita cancelada" })).toBeVisible();
    await expect(customer.getByText("Motivo: Me surgió un imprevisto").first()).toBeVisible();
    await expect(customer.getByRole("heading", { name: "Actividad auditada" })).toBeVisible();
    await expect(customer.getByText("Reserva cancelada").first()).toBeVisible();
    await waitForEmail(email, "Reserva cancelada");

    // Profile update persists after reload.
    await customer.goto("/cuenta/perfil");
    const newPhone = `+3475${Math.floor(1000000 + Math.random() * 8999999)}`;
    await customer.getByLabel("Teléfono", { exact: true }).fill(newPhone);
    await customer.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(customer.getByText("Perfil actualizado.")).toBeVisible();
    await customer.reload();
    await expect(customer.getByLabel("Teléfono", { exact: true })).toHaveValue(newPhone);

    // Customers cannot enter the admin panel (expected 404 resource log).
    const dashboardResponse = await customer.goto("/dashboard");
    expect(dashboardResponse?.status()).toBe(404);

    // Logout and protected area redirect.
    await customer.goto("/cuenta");
    await customer.getByRole("button", { name: "Cerrar sesión" }).click();
    await expect(customer).toHaveURL(/\/cuenta\/login$/);
    await customer.goto("/cuenta");
    await expect(customer).toHaveURL(/\/cuenta\/login\?next=%2Fcuenta$/);
    const unexpectedErrors = consoleErrors.filter(
      (message) =>
        !message.includes("Failed to load resource: the server responded with a status of 404") &&
        !message.includes("Encountered a script tag while rendering React component"),
    );
    expect(unexpectedErrors).toEqual([]);
  } finally {
    await customerContext.close();
    await resetPublicRegistration(page);
  }
});

test("Recuperación de contraseña del área de cliente", async ({ browser, page }) => {
  test.setTimeout(240_000);
  await signInOwner(page);

  await page.goto("/dashboard/settings?tab=booking");
  await page.getByLabel("Permitir reservas online", { exact: true }).check();
  await page.getByLabel("Permitir reservas como invitado", { exact: true }).check();
  await page.getByLabel("Permitir registro público de clientes", { exact: true }).check();
  await page.getByRole("button", { name: "Guardar configuración de reservas" }).click();
  await expect(page).toHaveURL(/tab=booking&saved=1/);

  const suffix = randomUUID().slice(0, 8);
  const email = `reset-${suffix}@example.test`;
  const password = `Clave-Inicial-${suffix}-2026`;
  const newPassword = `Clave-Nueva-${suffix}-2026`;
  const context = await browser.newContext({
    baseURL: baseUrl,
    viewport: { width: 390, height: 844 },
  });
  const customer = await context.newPage();
  const consoleErrors: string[] = [];
  customer.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text().slice(0, 200));
  });
  customer.on("pageerror", (error) => consoleErrors.push(error.message.slice(0, 200)));

  try {
    await customer.goto("/cuenta/registro");
    await customer.getByLabel("Nombre", { exact: true }).fill("Reset");
    await customer.getByLabel("Apellidos", { exact: true }).fill(`Cliente ${suffix}`);
    await customer.getByLabel("Teléfono", { exact: true }).fill(`+3466${Math.floor(1000000 + Math.random() * 8999999)}`);
    await customer.getByLabel("Correo electrónico", { exact: true }).fill(email);
    await customer.getByLabel("Contraseña", { exact: true }).fill(password);
    await customer.getByLabel("Repetir contraseña", { exact: true }).fill(password);
    await customer.getByRole("checkbox").check();
    await customer.getByRole("button", { name: "Crear cuenta" }).click();
    await expect(
      customer.getByText(/Te hemos enviado un correo para verificar tu cuenta/),
    ).toBeVisible();

    const verificationEmail = await waitForEmail(email, "Verifica tu correo");
    const verificationUrl = verificationEmail.text.match(/https?:\/\/\S+/)?.[0];
    expect(verificationUrl).toBeTruthy();
    await customer.goto(appUrlFor(verificationUrl!));
    await expect(customer.getByText("Tu correo está verificado")).toBeVisible();
    await customer.getByRole("link", { name: "Entrar en mi cuenta" }).click();
    await expect(customer).toHaveURL(/\/cuenta$/);

    await customer.getByRole("button", { name: "Cerrar sesión" }).click();
    await expect(customer).toHaveURL(/\/cuenta\/login$/);
    await customer.getByRole("link", { name: "¿Olvidaste tu contraseña?" }).click();
    await expect(customer).toHaveURL(/\/cuenta\/recuperar$/);
    await customer.getByLabel("Correo electrónico", { exact: true }).fill(email);
    await customer.getByRole("button", { name: "Enviar enlace de recuperación" }).click();
    await expect(
      customer.getByText(/Si ese correo está registrado, recibirás un enlace/),
    ).toBeVisible();

    const resetEmail = await waitForEmail(email, "Restablece tu contraseña");
    const resetUrl = resetEmail.text.match(/https?:\/\/\S+/)?.[0];
    expect(resetUrl).toBeTruthy();
    await customer.goto(appUrlFor(resetUrl!));
    await expect(customer).toHaveURL(/\/cuenta\/restablecer\?token=/);
    await expect(customer.getByRole("heading", { name: "Nueva contraseña" })).toBeVisible();
    await customer.locator('input[name="password"]').fill(newPassword);
    await customer.locator('input[name="confirmPassword"]').fill(newPassword);
    await customer.getByRole("button", { name: "Guardar contraseña" }).click();
    await expect(customer).toHaveURL(/\/cuenta\/login\?restablecida=1$/);
    await expect(customer.getByText("Contraseña actualizada.")).toBeVisible();

    await customer.getByLabel("Correo electrónico", { exact: true }).fill(email);
    await customer.getByLabel("Contraseña", { exact: true }).fill(password);
    await customer.getByRole("button", { name: "Iniciar sesión" }).click();
    await expect(customer.getByText(/No se pudo iniciar sesión/)).toBeVisible();

    await customer.getByLabel("Contraseña", { exact: true }).fill(newPassword);
    await customer.getByRole("button", { name: "Iniciar sesión" }).click();
    await expect(customer).toHaveURL(/\/cuenta$/);
    await expect(customer.getByRole("heading", { name: "Hola, Reset" })).toBeVisible();
    expect(consoleErrors.filter((message) => !message.includes("status of 401"))).toEqual([]);
  } finally {
    await context.close();
    await resetPublicRegistration(page);
  }
});
