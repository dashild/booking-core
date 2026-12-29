import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";

import {
  addCustomerContact,
  createCustomerInPanel,
  createStaffInPanel,
  findResourceIdBySearch,
} from "./helpers/panel-actions";
import { waitForReactHydration } from "./helpers/hydration";

async function signIn(page: Page) {
  const email = process.env.E2E_OWNER_EMAIL;
  const password = process.env.E2E_OWNER_PASSWORD;
  if (!email || !password) throw new Error("Faltan las credenciales E2E.");
  await page.goto("/login");
  await waitForReactHydration(page, "#email");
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
  const email = `${suffix}@example.test`;

  const customerId = await createCustomerInPanel(page, {
    firstName,
    lastName: "Prueba",
    phone,
  });
  // Contacto secundario opcional: se añade y se elimina de verdad.
  await addCustomerContact(page, customerId, "email", email, {
    primary: false,
  });
  await page.goto(
    `/dashboard/clientes-extensiones?cliente=${encodeURIComponent(customerId)}`,
  );
  const contactCard = page
    .locator("article")
    .filter({ hasText: `Correo: ${email}` })
    .first();
  await expect(contactCard).toBeVisible();
  await contactCard
    .getByRole("button", { name: "Eliminar contacto", exact: true })
    .click();
  await expect(
    page.locator("article").filter({ hasText: `Correo: ${email}` }),
  ).toHaveCount(0);
  await page.reload();
  await expect(
    page.locator("article").filter({ hasText: `Correo: ${email}` }),
  ).toHaveCount(0);

  await page.goto(`/dashboard/customers?q=${encodeURIComponent(firstName)}`);
  const editHref = await page
    .getByRole("link", { name: firstName, exact: true })
    .getAttribute("href");
  expect(editHref).toBeTruthy();
  await page.goto(`${editHref}/edit`);
  await waitForReactHydration(page, "#internalNotes");
  await page.getByLabel("Notas internas", { exact: true }).fill("Nota que se eliminará");
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page).toHaveURL(/\/dashboard\/customers(?:\?flash=saved)?$/);
  await page.goto(`${editHref}/edit`);
  await waitForReactHydration(page, "#internalNotes");
  await expect(page.getByLabel("Notas internas", { exact: true })).toHaveValue(
    "Nota que se eliminará",
  );
  await page.getByLabel("Notas internas", { exact: true }).fill("");
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page).toHaveURL(/\/dashboard\/customers(?:\?flash=saved)?$/);
  await page.goto(`${editHref}/edit`);
  await expect(page.getByLabel("Notas internas", { exact: true })).toHaveValue("");
});

test("Personal: alta y servicio asignado mediante la acción del panel", async ({ page }) => {
  await signIn(page);
  const suffix = randomUUID().slice(0, 8);
  const serviceName = `Servicio staff ${suffix}`;
  const firstName = `Profesional ${suffix}`;

  await page.goto("/dashboard/services/create");
  // Validación nativa localizada y asociada al campo (Dashild beta.1 A3/A4).
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.locator("#name")).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#name")).toHaveAttribute(
    "aria-describedby",
    "name-error",
  );
  await expect(page.locator("#name-error")).toHaveText("Mínimo 1 caracteres.");
  await expect(page.locator("#durationMinutes")).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  await expect(page.locator("#durationMinutes")).toHaveAttribute(
    "aria-describedby",
    "durationMinutes-error",
  );
  await expect(page.locator("#durationMinutes-error")).toHaveText(
    "Este campo es obligatorio.",
  );
  await page.getByLabel("Nombre", { exact: true }).fill(serviceName);
  await page.getByLabel("Slug", { exact: true }).fill(serviceName.toLowerCase().replaceAll(" ", "-"));
  await page.getByLabel("Precio (€)", { exact: true }).fill("20");
  await page.getByLabel("Duración (min)", { exact: true }).fill("45");
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page).toHaveURL(/\/dashboard\/services(?:\?flash=saved)?$/);

  // Búsqueda de recurso PostgreSQL case-insensitive (sin regresión beta.1).
  const serviceId = await findResourceIdBySearch(
    page,
    "/dashboard/services",
    serviceName.toLowerCase(),
    serviceName,
  );
  await createStaffInPanel(page, {
    firstName,
    lastName: "Prueba",
    specialty: "Especialista",
    serviceId,
  });

  await page.setViewportSize({ width: 375, height: 844 });
  await page.goto(`/dashboard/staff?q=${encodeURIComponent(firstName)}`);
  const card = page.locator('[data-slot="resource-card"]').filter({ hasText: firstName });
  await expect(card).toBeVisible();
  await expect(card.getByRole("link", { name: firstName, exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
});
