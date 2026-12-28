import { expect, type Page } from "@playwright/test";

/**
 * Helpers E2E para flujos de panel cuyo modelo cambió al modelo único:
 * - Customer no tiene columnas phone/email: los contactos viven en
 *   CustomerContact y se gestionan desde «Clientes: extensiones».
 * - Staff ya no tiene relación services: el servicio del profesional se
 *   guarda con la acción `saveStaffService` (StaffService).
 */

export async function findResourceIdBySearch(
  page: Page,
  listPath: string,
  query: string,
  rowText: string,
): Promise<string> {
  await page.goto(`${listPath}?q=${encodeURIComponent(query)}`);
  const card = page
    .locator('[data-slot="resource-card"]')
    .filter({ hasText: rowText })
    .first();
  await expect(card).toBeVisible();
  const id = await card.getAttribute("data-record-id");
  if (!id) {
    throw new Error(`No se encontró data-record-id para «${rowText}».`);
  }
  return id;
}

export async function addCustomerContact(
  page: Page,
  customerId: string,
  type: "phone" | "email",
  value: string,
  options: { primary?: boolean } = {},
): Promise<void> {
  await page.goto(
    `/dashboard/clientes-extensiones?cliente=${encodeURIComponent(customerId)}`,
  );
  const section = page
    .locator("section")
    .filter({
      has: page.getByRole("heading", {
        name: "Contactos y verificación",
        exact: true,
      }),
    })
    .first();
  await expect(section).toBeVisible();
  const form = section
    .locator("form")
    .filter({
      has: page.getByRole("button", { name: "Añadir contacto", exact: true }),
    });
  await form
    .getByRole("combobox", { name: "Tipo", exact: true })
    .selectOption(type);
  await form.getByLabel("Valor", { exact: true }).fill(value);
  const primary = form.getByRole("checkbox", {
    name: "Marcar como primario",
  });
  if (options.primary === false) {
    if (await primary.isChecked()) await primary.uncheck();
  } else {
    await primary.check();
  }
  await form
    .getByRole("button", { name: "Añadir contacto", exact: true })
    .click();
  await expect(
    section.getByRole("status").filter({ hasText: "Contacto añadido." }),
  ).toBeVisible();
}

export async function createCustomerInPanel(
  page: Page,
  input: {
    firstName: string;
    lastName: string;
    phone?: string;
    email?: string;
  },
): Promise<string> {
  await page.goto("/dashboard/customers/create");
  await page.getByLabel("Nombre", { exact: true }).fill(input.firstName);
  await page.getByLabel("Apellidos", { exact: true }).fill(input.lastName);
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page).toHaveURL(/\/dashboard\/customers(?:\?flash=saved)?$/);

  const customerId = await findResourceIdBySearch(
    page,
    "/dashboard/customers",
    input.firstName,
    input.firstName,
  );
  if (input.phone) {
    await addCustomerContact(page, customerId, "phone", input.phone, {
      primary: true,
    });
  }
  if (input.email) {
    await addCustomerContact(page, customerId, "email", input.email, {
      primary: true,
    });
  }
  return customerId;
}

export async function assignStaffService(
  page: Page,
  staffName: string,
  serviceId: string,
): Promise<void> {
  await page.goto(`/dashboard/staff?q=${encodeURIComponent(staffName)}`);
  const card = page
    .locator('[data-slot="resource-card"]')
    .filter({ hasText: staffName })
    .first();
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Acciones" }).click();
  await page
    .getByRole("menuitem", { name: "Servicio del profesional", exact: true })
    .click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Id servicio", { exact: true }).fill(serviceId);
  await dialog.getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 15_000 });
  await expect(
    page
      .locator("[data-sonner-toast]")
      .filter({ hasText: "Servicio del profesional guardado." })
      .first(),
  ).toBeVisible();
}

export async function createStaffInPanel(
  page: Page,
  input: {
    firstName: string;
    lastName: string;
    specialty?: string;
    email?: string;
    serviceId?: string;
  },
): Promise<string> {
  await page.goto("/dashboard/staff/create");
  await page.getByLabel("Nombre", { exact: true }).fill(input.firstName);
  await page.getByLabel("Apellidos", { exact: true }).fill(input.lastName);
  if (input.specialty) {
    await page
      .getByLabel("Cargo o especialidad", { exact: true })
      .fill(input.specialty);
  }
  if (input.email) {
    await page
      .getByLabel("Correo electrónico", { exact: true })
      .fill(input.email);
  }
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page).toHaveURL(/\/dashboard\/staff(?:\?flash=saved)?$/);

  const staffId = await findResourceIdBySearch(
    page,
    "/dashboard/staff",
    input.firstName,
    input.firstName,
  );
  if (input.serviceId) {
    await assignStaffService(page, input.firstName, input.serviceId);
  }
  return staffId;
}
