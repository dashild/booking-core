import { randomUUID } from "node:crypto";

import { expect, type Page, test } from "@playwright/test";

import { waitForReactHydration } from "./helpers/hydration";

const CHUNK_DELAY_MS = 2_500;

async function delayJsChunks(page: Page) {
  await page.route("**/_next/static/chunks/**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, CHUNK_DELAY_MS));
    await route.continue();
  });
}

function ownerCredentials() {
  const email = process.env.E2E_OWNER_EMAIL;
  const password = process.env.E2E_OWNER_PASSWORD;
  if (!email || !password) throw new Error("Faltan las credenciales E2E.");
  return { email, password };
}

async function signInOwner(page: Page) {
  const { email, password } = ownerCredentials();
  await page.goto("/login");
  await waitForReactHydration(page, "#email");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Iniciar sesión", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

test("Login propio: la puerta de hidratación bloquea el formulario hasta que React hidrata", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { email, password } = ownerCredentials();
  await delayJsChunks(page);
  await page.goto("/login", { waitUntil: "commit" });

  const gate = page.locator('form fieldset[data-slot="form-gate"]').first();
  await expect(gate).toBeVisible();
  await expect(gate).toHaveAttribute("data-hydrated", "false");
  await expect(gate).toHaveJSProperty("disabled", true);
  await expect(page.locator("#email")).toBeDisabled();
  await expect(page.locator("#password")).toBeDisabled();
  await expect(
    gate.getByRole("button", { name: "Iniciar sesión", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByText("Preparando el formulario…", { exact: true }),
  ).toBeVisible();

  await expect(gate).toHaveAttribute("data-hydrated", "true", {
    timeout: 30_000,
  });
  await expect(gate).toHaveJSProperty("disabled", false);
  await expect(page.locator("#email")).toBeEnabled();
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Iniciar sesión", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(
    page.getByRole("heading", { name: "Resumen del negocio", exact: true }),
  ).toBeVisible();
});

test("Formulario Dashild: la puerta de hidratación protege el alta y persiste el servicio", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await signInOwner(page);

  const gatedPage = await context.newPage();
  await delayJsChunks(gatedPage);
  const slug = `hidratacion-${randomUUID()}`;
  await gatedPage.goto("/dashboard/services/create", { waitUntil: "commit" });

  const gate = gatedPage.locator('form fieldset[data-slot="form-gate"]').first();
  await expect(gate).toBeVisible();
  await expect(gate).toHaveAttribute("data-hydrated", "false");
  await expect(gate).toHaveJSProperty("disabled", true);
  await expect(gatedPage.getByLabel("Nombre")).toBeDisabled();
  await expect(gatedPage.getByRole("button", { name: "Guardar" })).toBeDisabled();
  await expect(
    gatedPage.getByText("Preparando el formulario…", { exact: true }),
  ).toBeVisible();

  await expect(gate).toHaveAttribute("data-hydrated", "true", {
    timeout: 30_000,
  });
  await expect(gatedPage.getByLabel("Nombre")).toBeEnabled();
  await gatedPage.getByLabel("Nombre").fill(slug);
  await gatedPage.getByLabel("Slug").fill(slug);
  await gatedPage.getByLabel("Precio (€)").fill("15");
  await gatedPage.getByLabel("Duración (min)").fill("30");
  await gatedPage.getByRole("button", { name: "Guardar" }).click();
  await expect(gatedPage).toHaveURL(
    /\/dashboard\/services(?:\?flash=saved)?$/,
  );

  await gatedPage.goto(`/dashboard/services?q=${encodeURIComponent(slug)}`);
  const card = gatedPage
    .locator('[data-slot="resource-card"]')
    .filter({ hasText: slug });
  await expect(card).toBeVisible();
  await expect(card.getByRole("link", { name: slug })).toBeVisible();
});
