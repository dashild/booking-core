import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { waitForReactHydration } from "./helpers/hydration";

test("RBAC: acceso de propietario, controles accesibles y navegación móvil", async ({ page }) => {
  const email = process.env.E2E_OWNER_EMAIL;
  const password = process.env.E2E_OWNER_PASSWORD;
  if (!email || !password) throw new Error("Faltan las credenciales E2E.");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await waitForReactHydration(page, "#email");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Iniciar sesión", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/dashboard/rbac");
  await expect(page.getByRole("heading", { name: "Roles y permisos" })).toBeVisible();
  await expect(page.getByLabel("Nombre del rol")).toBeVisible();
  await expect(page.getByRole("link", { name: "Confirmar identidad en Seguridad" })).toBeVisible();
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(results.violations.filter((v) => v.impact === "critical" || v.impact === "serious")).toEqual([]);
});
