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

function nextMonday(): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + 1);
  while (date.getUTCDay() !== 1) date.setUTCDate(date.getUTCDate() + 1);
  // Spread test bookings across the next three Mondays (within the 30-day
  // booking horizon) so repeated local runs do not pile up on one day.
  date.setUTCDate(date.getUTCDate() + 7 * Math.floor(Math.random() * 3));
  return date.toISOString().slice(0, 10);
}

test("Calendario: alta manual desde móvil, disponibilidad y conflicto", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page);
  const suffix = randomUUID().slice(0, 8);
  const serviceName = `Calendario ${suffix}`;
  const customerName = `Cliente Cal ${suffix}`;
  const staffName = `Staff Cal ${suffix}`;
  const day = nextMonday();

  await page.goto("/dashboard/services/create");
  await page.getByLabel("Nombre", { exact: true }).fill(serviceName);
  await page.getByLabel("Slug", { exact: true }).fill(serviceName.toLowerCase().replaceAll(" ", "-"));
  await page.getByLabel("Precio (€)", { exact: true }).fill("18");
  await page.getByLabel("Duración (min)", { exact: true }).fill("30");
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page).toHaveURL(/\/dashboard\/services(?:\?flash=saved)?$/);

  await page.goto("/dashboard/staff/create");
  await page.getByLabel("Nombre", { exact: true }).fill(staffName);
  await page.getByLabel("Apellidos", { exact: true }).fill("Prueba");
  await page.getByRole("group", { name: "Selección múltiple" }).getByLabel(serviceName, { exact: true }).check();
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page).toHaveURL(/\/dashboard\/staff(?:\?flash=saved)?$/);

  await page.goto("/dashboard/settings?tab=hours");
  await page.getByRole("combobox", { name: "Día", exact: true }).selectOption("1");
  await page.getByLabel("Apertura", { exact: true }).fill("03:00");
  await page.getByLabel("Cierre", { exact: true }).fill("05:00");
  await page.getByRole("button", { name: "Añadir franja" }).click();
  await expect(page).toHaveURL(/tab=hours&saved=1/);

  await page.setViewportSize({ width: 375, height: 844 });
  await page.goto(`/dashboard/calendar?new=1&date=${day}`);
  await page.getByRole("button", { name: /Crear cliente/i }).click();
  const customerDialog = page.getByRole("dialog");
  await expect(customerDialog).toBeVisible();
  await customerDialog.getByLabel("Nombre", { exact: true }).fill(customerName);
  await customerDialog.getByLabel("Apellidos", { exact: true }).fill("Prueba");
  await customerDialog.getByLabel("Teléfono", { exact: true }).fill(`+3461${Math.floor(1000000 + Math.random() * 8999999)}`);
  await customerDialog.getByRole("button", { name: "Crear cliente", exact: true }).click();
  await expect(page.getByText("creado y seleccionado")).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Cliente", exact: true })).toHaveValue(/./);
  await page.getByRole("combobox", { name: "Servicio", exact: true }).selectOption({ label: `${serviceName} (30 min)` });
  await page.getByRole("combobox", { name: /^(Profesional|Barbero)$/ }).selectOption({ label: `${staffName} Prueba` });
  await page.getByLabel("Hora", { exact: true }).fill("04:00");
  await page
    .locator("form")
    .filter({ has: page.locator('select[name="customerId"]') })
    .getByRole("button", { name: /^Crear (?!cliente)/i })
    .click();
  await expect(page).toHaveURL(/created=BK-/);
  const createdMessage = page.getByRole("status").filter({ hasText: "Reserva creada" });
  await expect(createdMessage).toBeVisible();
  await expect(createdMessage).toContainText("Reserva creada: BK-");
  await page
    .getByRole("combobox", { name: /Filtrar por/ })
    .selectOption({ label: `${staffName} Prueba` });
  await expect(page.getByRole("button", { name: new RegExp(customerName) }).first()).toBeVisible();
  const reference = await createdMessage.innerText();

  await page.goto(`/dashboard/calendar?new=1&date=${day}`);
  await page.getByRole("combobox", { name: "Cliente", exact: true }).selectOption({ label: `${customerName} Prueba` });
  await page.getByRole("combobox", { name: "Servicio", exact: true }).selectOption({ label: `${serviceName} (30 min)` });
  await page.getByRole("combobox", { name: /^(Profesional|Barbero)$/ }).selectOption({ label: `${staffName} Prueba` });
  await page.getByLabel("Hora", { exact: true }).fill("04:00");
  await page
    .locator("form")
    .filter({ has: page.locator('select[name="customerId"]') })
    .getByRole("button", { name: /^Crear (?!cliente)/i })
    .click();
  await expect(page.getByRole("alert").filter({ hasText: "ya no está disponible" })).toBeVisible();

  for (const width of [320, 375, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  expect(reference).toContain("BK-");
});
