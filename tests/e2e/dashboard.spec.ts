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

test("Dashboard y disponibilidad cargan en móvil sin desbordar", async ({ page }) => {
  await signIn(page);
  await expect(page.getByText("Resumen del negocio")).toBeVisible();
  await expect(page.getByText("Reservas de hoy")).toBeVisible();
  await expect(page.getByText("Ingresos estimados del mes")).toBeVisible();
  await expect(page.getByText("Próximas citas")).toBeVisible();

  await page.goto("/dashboard/availability");
  await expect(page.getByRole("heading", { name: "Disponibilidad" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Horario de/ })).toBeVisible();

  for (const width of [320, 375, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.goto("/dashboard");
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
});
