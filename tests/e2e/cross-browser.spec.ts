import { expect, type Page, test } from "@playwright/test";

import { waitForReactHydration } from "./helpers/hydration";

async function signInOwner(page: Page) {
  const email = process.env.E2E_OWNER_EMAIL;
  const password = process.env.E2E_OWNER_PASSWORD;
  if (!email || !password) throw new Error("Faltan las credenciales E2E.");
  await page.goto("/login", { waitUntil: "domcontentloaded" });
  await waitForReactHydration(page, "#email");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: 60_000 });
}

test("humo público y panel en navegador real", async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text().slice(0, 200));
  });
  page.on("pageerror", (error) => errors.push(error.message.slice(0, 200)));

  await page.goto("/", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { level: 1, name: /Corte clásico/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Reservar cita/ }).first()).toBeVisible();

  for (const width of [320, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBe(width);
  }
  await page.setViewportSize({ width: 390, height: 844 });

  await page.goto("/reservar", { waitUntil: "networkidle" });
  await expect(page.locator("main")).toBeVisible();

  await page.goto("/privacidad", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { name: "Política de privacidad" })).toBeVisible();

  await page.goto("/cuenta/login", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { name: "Iniciar sesión" })).toBeVisible();

  await signInOwner(page);
  await expect(
    page.getByRole("heading", { name: "Resumen del negocio", exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
