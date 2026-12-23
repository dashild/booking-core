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

test("Configuración: guarda datos, etiquetas, valida reservas y gestiona franjas", async ({ page }) => {
  await signIn(page);
  const businessName = `Negocio ${randomUUID().slice(0, 8)}`;

  await page.goto("/dashboard/settings?tab=general");
  await expect(page.getByRole("combobox", { name: "País", exact: true })).toContainText("España");
  await expect(page.getByRole("combobox", { name: "Zona horaria", exact: true })).toContainText(/Europe\/Madrid/);
  await expect(page.getByRole("combobox", { name: "Idioma", exact: true })).toContainText(/español/i);
  await expect(page.getByRole("combobox", { name: "Prefijo telefónico", exact: true })).toHaveCount(2);
  await page.getByLabel("Nombre comercial", { exact: true }).fill(businessName);
  await page.getByRole("button", { name: "Guardar información general" }).click();
  await expect(page).toHaveURL(/tab=general&saved=1/);
  await expect(page.getByRole("status").filter({ hasText: "Cambios guardados" })).toBeVisible();

  await page.goto("/dashboard/settings?tab=labels");
  await page.getByLabel("Reserva", { exact: true }).fill("Cita");
  await page.getByRole("button", { name: "Guardar terminología" }).click();
  await expect(page).toHaveURL(/tab=labels&saved=1/);
  await page.reload();
  await expect(page.getByLabel("Reserva", { exact: true })).toHaveValue("Cita");

  await page.goto("/dashboard/settings?tab=booking");
  await page.getByLabel("Permitir reservas online", { exact: true }).check();
  await page.getByLabel("Permitir registro público de clientes", { exact: true }).uncheck();
  await page.getByLabel("Permitir reservas como invitado", { exact: true }).uncheck();
  await page.getByRole("button", { name: "Guardar configuración de reservas" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "activa el registro público" })).toBeVisible();

  await page.getByLabel("Permitir reservas como invitado", { exact: true }).check();
  await page.getByRole("button", { name: "Guardar configuración de reservas" }).click();
  await expect(page).toHaveURL(/tab=booking&saved=1/);

  await page.goto("/dashboard/settings?tab=hours");
  await page.getByRole("combobox", { name: "Día", exact: true }).selectOption("6");
  await page.getByLabel("Apertura", { exact: true }).fill("10:00");
  await page.getByLabel("Cierre", { exact: true }).fill("14:00");
  await page.getByRole("button", { name: "Añadir franja" }).click();
  await expect(page).toHaveURL(/tab=hours&saved=1/);
  await expect(page.getByText(/Sábado · 10:00–14:00/).first()).toBeVisible();

  for (const width of [320, 375, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
});
