import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";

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

async function createCustomer(page: Page, input: { firstName: string; phone: string }) {
  await page.goto("/dashboard/customers/create");
  await page.getByLabel("Nombre", { exact: true }).fill(input.firstName);
  await page.getByLabel("Apellidos", { exact: true }).fill("Compartido");
  await page.getByRole("textbox", { name: "Teléfono", exact: true }).fill(input.phone);
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page).toHaveURL(/\/dashboard\/customers(?:\?flash=saved)?$/);
}

async function openRowAction(page: Page, rowText: string, actionLabel: string) {
  const card = page.locator('[data-slot="resource-card"]').filter({ hasText: rowText }).first();
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Acciones" }).click();
  await page.getByRole("menuitem", { name: actionLabel, exact: true }).click();
}

test("Clientes: dos fichas comparten teléfono y el bloqueo online se audita en el panel", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await signInOwner(page);

  const suffix = randomUUID().slice(0, 8);
  const phone = `+3463${Math.floor(1000000 + Math.random() * 8999999)}`;
  const first = `Familia A ${suffix}`;
  const second = `Familia B ${suffix}`;
  await createCustomer(page, { firstName: first, phone });
  await expect(page.locator("main").getByRole("alert")).toHaveCount(0);
  await createCustomer(page, { firstName: second, phone });
  await expect(page.locator("main").getByRole("alert")).toHaveCount(0);

  const listPath = `/dashboard/customers?q=${encodeURIComponent(first)}`;
  await page.goto(listPath);
  let card = page.locator('[data-slot="resource-card"]').filter({ hasText: first }).first();
  await expect(card).toContainText("Permitidas");

  await openRowAction(page, first, "Bloquear reservas online");
  await page.getByLabel("Motivo del bloqueo", { exact: true }).fill("Uso indebido");
  await page.getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.waitForLoadState("networkidle");

  await page.goto(listPath);
  card = page.locator('[data-slot="resource-card"]').filter({ hasText: first }).first();
  await expect(card).toContainText("Bloqueadas");

  await openRowAction(page, first, "Reactivar reservas online");
  await page.getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.waitForLoadState("networkidle");

  await page.goto(listPath);
  card = page.locator('[data-slot="resource-card"]').filter({ hasText: first }).first();
  await expect(card).toContainText("Permitidas");
});
