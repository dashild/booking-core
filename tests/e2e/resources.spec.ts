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

test("Cliente: alta, búsqueda y borrado real de campos opcionales", async ({ page }) => {
  await signIn(page);
  const suffix = randomUUID().slice(0, 8);
  const firstName = `Cliente ${suffix}`;
  const phone = `+3460${Math.floor(1000000 + Math.random() * 8999999)}`;

  await page.goto("/dashboard/customers/create");
  await page.getByLabel("Nombre", { exact: true }).fill(firstName);
  await page.getByLabel("Apellidos", { exact: true }).fill("Prueba");
  await page.getByRole("textbox", { name: "Teléfono", exact: true }).fill(phone);
  await page.getByLabel("Correo electrónico", { exact: true }).fill(`${suffix}@example.test`);
  await page.getByLabel("Notas internas", { exact: true }).fill("Nota que se eliminará");
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page).toHaveURL(/\/dashboard\/customers(?:\?flash=saved)?$/);

  await page.goto(`/dashboard/customers?q=${encodeURIComponent(firstName)}`);
  const editHref = await page
    .getByRole("link", { name: firstName, exact: true })
    .getAttribute("href");
  expect(editHref).toBeTruthy();
  await page.goto(`${editHref}/edit`);
  await expect(page.getByLabel("Notas internas", { exact: true })).toHaveValue("Nota que se eliminará");
  await page.getByLabel("Correo electrónico", { exact: true }).fill("");
  await page.getByLabel("Notas internas", { exact: true }).fill("");
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page).toHaveURL(/\/dashboard\/customers(?:\?flash=saved)?$/);
  await page.goto(`${editHref}/edit`);
  await expect(page.getByLabel("Correo electrónico", { exact: true })).toHaveValue("");
  await expect(page.getByLabel("Notas internas", { exact: true })).toHaveValue("");
});

test("Personal: alta con servicio asignado desde el formulario nativo", async ({ page }) => {
  await signIn(page);
  const suffix = randomUUID().slice(0, 8);
  const serviceName = `Servicio staff ${suffix}`;
  const firstName = `Profesional ${suffix}`;

  await page.goto("/dashboard/services/create");
  await page.getByLabel("Nombre", { exact: true }).fill(serviceName);
  await page.getByLabel("Slug", { exact: true }).fill(serviceName.toLowerCase().replaceAll(" ", "-"));
  await page.getByLabel("Precio (€)", { exact: true }).fill("20");
  await page.getByLabel("Duración (min)", { exact: true }).fill("45");
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page).toHaveURL(/\/dashboard\/services(?:\?flash=saved)?$/);

  await page.goto("/dashboard/staff/create");
  await page.getByLabel("Nombre", { exact: true }).fill(firstName);
  await page.getByLabel("Apellidos", { exact: true }).fill("Prueba");
  await page.getByLabel("Cargo o especialidad", { exact: true }).fill("Especialista");
  await page.getByRole("group", { name: "Selección múltiple" }).getByLabel(serviceName, { exact: true }).check();
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page).toHaveURL(/\/dashboard\/staff(?:\?flash=saved)?$/);

  await page.setViewportSize({ width: 375, height: 844 });
  await page.goto(`/dashboard/staff?q=${encodeURIComponent(firstName)}`);
  const card = page.locator('[data-slot="resource-card"]').filter({ hasText: firstName });
  await expect(card).toBeVisible();
  await expect(card.getByRole("link", { name: firstName, exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
});
