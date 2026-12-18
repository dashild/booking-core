import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";

async function signIn(page: Page) {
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

test("Landing y reserva pública como invitado", async ({ browser, page }) => {
  test.setTimeout(180_000);
  await signIn(page);
  const suffix = randomUUID().slice(0, 8);
  const serviceName = `Publico ${suffix}`;
  const staffFirst = `Guia ${suffix}`;
  const staffLast = "Publico";
  const day = nextWeekday(2);

  await page.goto("/dashboard/services/create");
  await page.getByLabel("Nombre", { exact: true }).fill(serviceName);
  await page.getByLabel("Slug", { exact: true }).fill(serviceName.toLowerCase().replaceAll(" ", "-"));
  await page.getByLabel("Precio (céntimos)", { exact: true }).fill("1600");
  await page.getByLabel("Duración (min)", { exact: true }).fill("30");
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page).toHaveURL(/\/dashboard\/services\?flash=saved$/);

  await page.goto("/dashboard/staff/create");
  await page.getByLabel("Nombre", { exact: true }).fill(staffFirst);
  await page.getByLabel("Apellidos", { exact: true }).fill(staffLast);
  await page.getByRole("group", { name: "Selección múltiple" }).getByLabel(serviceName, { exact: true }).check();
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page).toHaveURL(/\/dashboard\/staff\?flash=saved$/);

  await page.goto("/dashboard/settings?tab=booking");
  await page.getByLabel("Permitir reservas online", { exact: true }).check();
  await page.getByLabel("Permitir reservas como invitado", { exact: true }).check();
  await page.getByRole("button", { name: "Guardar configuración de reservas" }).click();
  await expect(page).toHaveURL(/tab=booking&saved=1/);

  await page.goto("/dashboard/settings?tab=hours");
  await page.getByRole("combobox", { name: "Día", exact: true }).selectOption("2");
  await page.getByLabel("Apertura", { exact: true }).fill("03:00");
  await page.getByLabel("Cierre", { exact: true }).fill("05:00");
  await page.getByRole("button", { name: "Añadir franja" }).click();
  await expect(page).toHaveURL(/tab=hours&saved=1/);

  const guestContext = await browser.newContext({
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    viewport: { width: 390, height: 844 },
  });
  const guest = await guestContext.newPage();
  try {
    await guest.goto("/");
    await expect(guest.getByRole("heading", { name: "Servicios y precios" })).toBeVisible();
    await expect(guest.getByText(serviceName, { exact: true })).toBeVisible();
    await guest.getByRole("link", { name: "Reservar cita" }).first().click();
    await expect(guest).toHaveURL(/\/reservar$/);

    await guest.getByRole("link", { name: new RegExp(serviceName) }).click();
    await expect(guest).toHaveURL(/service=/);
    await guest.getByRole("link", { name: `${staffFirst} ${staffLast}` }).click();
    await expect(guest).toHaveURL(/staff=/);

    await guest.locator('input[type="date"][name="date"]').fill(day);
    await guest.getByRole("button", { name: "Ver horas" }).click();
    await guest.getByRole("link", { name: /04:00/ }).first().click();
    await expect(guest).toHaveURL(/time=04%3A00/);

    await guest.getByLabel("Nombre", { exact: true }).fill("Invitado");
    await guest.getByLabel("Apellidos", { exact: true }).fill(suffix);
    await guest.getByLabel("Teléfono", { exact: true }).fill(`+3462${Math.floor(1000000 + Math.random() * 8999999)}`);
    await guest.getByLabel("Correo electrónico (opcional)", { exact: true }).fill(`${suffix}@example.test`);
    await guest.getByRole("checkbox").check();
    await guest.getByRole("button", { name: "Confirmar reserva" }).click();
    await expect(guest).toHaveURL(/\/reservar\/confirmacion\?ref=BK-/);
    await expect(guest.getByRole("heading", { name: "Reserva registrada" })).toBeVisible();
    await expect(guest.getByText(serviceName)).toBeVisible();
    await expect(guest.getByText(/BK-[A-F0-9]+/)).toBeVisible();

    for (const width of [320, 375, 430]) {
      await guest.setViewportSize({ width, height: 844 });
      await expect.poll(() => guest.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
  } finally {
    await guestContext.close();
  }
});
