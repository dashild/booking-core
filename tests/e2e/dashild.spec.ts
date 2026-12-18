import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

test("Dashild protege la ruta y persiste un servicio con una Server Action", async ({ page }) => {
  const email = process.env.E2E_OWNER_EMAIL;
  const password = process.env.E2E_OWNER_PASSWORD;
  if (!email || !password) throw new Error("Configura las credenciales del propietario de pruebas.");

  const slug = `servicio-${randomUUID()}`;
  await page.goto("/dashboard/services");
  await expect(page).toHaveURL(/\/login\?/);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.goto("/dashboard/services/create");
  await page.getByLabel("Nombre").fill(slug);
  await page.getByLabel("Slug").fill(slug);
  await page.getByLabel("Precio (céntimos)").fill("1500");
  await page.getByLabel("Duración (min)").fill("30.5");
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /integer|entero/i })).toBeVisible();
  await page.getByLabel("Duración (min)").fill("30");
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page).toHaveURL(/\/dashboard\/services\?flash=saved$/);

  await page.goto(`/dashboard/services?q=${encodeURIComponent(slug)}`);
  const card = page.locator('[data-slot="resource-card"]').filter({ hasText: slug });
  for (const width of [320, 375, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(card).toBeVisible();
    await expect(card.getByRole("link", { name: slug })).toBeVisible();
    await expect(card.getByText("1500", { exact: true })).toBeVisible();
    await expect(page.getByRole("table")).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }

  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(card).toBeHidden();
  await expect(page.getByRole("table").getByRole("row").filter({ hasText: slug })).toBeVisible();
});
