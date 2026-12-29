import { randomUUID } from "node:crypto";

import { expect, type Page, test } from "@playwright/test";

import { waitForReactHydration } from "./helpers/hydration";

function nextOpenDate(): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + 1);
  // Norte abre de martes a sábado; evita domingo (0) y lunes (1).
  while (date.getUTCDay() === 0 || date.getUTCDay() === 1) {
    date.setUTCDate(date.getUTCDate() + 1);
  }
  return date.toISOString().slice(0, 10);
}

async function signInOwner(page: Page) {
  const email = process.env.E2E_OWNER_EMAIL;
  const password = process.env.E2E_OWNER_PASSWORD;
  if (!email || !password) throw new Error("Faltan las credenciales E2E.");
  await page.goto("/login");
  await waitForReactHydration(page, "#email");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Iniciar sesión", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

test("Catálogo: categoría, variante con override 0/hereda, StaffService y pack persisten", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const suffix = randomUUID().slice(0, 8);
  const categoryName = `Categoría E2E ${suffix}`;
  const categorySlug = `cat-e2e-${suffix}`;
  const variantName = `Variante E2E ${suffix}`;
  const variantSlug = `var-e2e-${suffix}`;
  const packName = `Pack E2E ${suffix}`;
  const packSlug = `pack-e2e-${suffix}`;
  await signInOwner(page);
  await page.goto("/dashboard/catalog");

  await expect(
    page.getByRole("heading", { name: "Catálogo", exact: true }),
  ).toBeVisible();
  const categoryForm = page.locator("#category-form");
  await categoryForm.locator('input[name="name"]').fill(categoryName);
  await categoryForm.locator('input[name="slug"]').fill(categorySlug);
  await categoryForm.locator('input[name="translationEnName"]').fill("E2E category");
  await waitForReactHydration(page, '#category-form input[name="slug"]');
  await categoryForm.getByRole("button", { name: "Crear categoría" }).click();
  await expect(page).toHaveURL(/\/dashboard\/catalog\?saved=1$/);
  await expect(page.getByText(categoryName)).toBeVisible();
  await page
    .locator("li")
    .filter({ hasText: categoryName })
    .first()
    .getByRole("link", { name: "Editar", exact: true })
    .click();
  await expect(page).toHaveURL(/editCategory=/);
  await expect(
    page.locator('#category-form input[name="translationEnName"]'),
  ).toHaveValue("E2E category");
  await page.goto("/dashboard/catalog");

  const variantForm = page.locator("#variant-form");
  const serviceSelect = variantForm.locator('select[name="serviceId"]');
  const serviceId = await serviceSelect.locator("option").nth(1).getAttribute("value");
  expect(serviceId).toBeTruthy();
  const variantServiceLabel = await serviceSelect
    .locator("option")
    .nth(1)
    .textContent();
  await serviceSelect.selectOption(serviceId!);
  await variantForm.locator('input[name="name"]').fill(variantName);
  await variantForm.locator('input[name="slug"]').fill(variantSlug);
  await variantForm.locator('input[name="priceCents"]').fill("0");
  await variantForm.locator('input[name="translationEnName"]').fill("E2E variant");
  await waitForReactHydration(page, '#variant-form input[name="priceCents"]');
  await variantForm.getByRole("button", { name: "Crear variante" }).click();
  await expect(page).toHaveURL(/\/dashboard\/catalog\?saved=1$/);
  const variantText = page
    .locator("li")
    .filter({ hasText: variantName })
    .first();
  await expect(variantText).toContainText("precio 0,00 €");
  await expect(variantText).toContainText("duración hereda");

  // Edición de la variante desde el formulario con valores precargados.
  await variantText.getByRole("link", { name: "Editar", exact: true }).click();
  await expect(page).toHaveURL(/editVariant=/);
  await expect(
    page.getByRole("heading", { name: `Editar variante ${variantName}` }),
  ).toBeVisible();
  await waitForReactHydration(page, '#variant-form input[name="priceCents"]');
  await expect(
    page.locator('#variant-form input[name="translationEnName"]'),
  ).toHaveValue("E2E variant");
  await page.locator("#variant-form").locator('input[name="slug"]').fill(variantSlug);
  await page
    .locator("#variant-form")
    .locator('input[name="priceCents"]')
    .fill("1234");
  await expect(
    page.locator("#variant-form").locator('input[name="priceCents"]'),
  ).toHaveValue("1234");
  await page
    .locator("#variant-form")
    .getByRole("button", { name: "Guardar variante" })
    .click();
  await expect(page).toHaveURL(/\/dashboard\/catalog\?saved=1$/);
  await expect(
    page.locator("li").filter({ hasText: variantName }).first(),
  ).toContainText("12,34 €");

  const staffForm = page.locator("#staff-service-form");
  const staffSelect = staffForm.locator('select[name="staffId"]');
  const staffId = await staffSelect.locator("option").nth(1).getAttribute("value");
  expect(staffId).toBeTruthy();
  await staffSelect.selectOption(staffId!);
  await staffForm.locator('select[name="serviceId"]').selectOption(serviceId!);
  await staffForm.locator('input[name="priceCents"]').fill("0");
  await staffForm.locator('select[name="bookableOnline"]').selectOption("false");
  await waitForReactHydration(page, '#staff-service-form input[name="priceCents"]');
  await staffForm
    .getByRole("button", { name: "Guardar servicio del profesional" })
    .click();
  await expect(page).toHaveURL(/\/dashboard\/catalog\?saved=1$/);
  await expect(
    page.locator("li").filter({ hasText: `· ${variantServiceLabel}` }).first(),
  ).toContainText("precio 0,00 €");

  const packForm = page.locator("#pack-form");
  await packForm.locator('input[name="name"]').fill(packName);
  await packForm.locator('input[name="slug"]').fill(packSlug);
  await packForm.locator('select[name="pricingMode"]').selectOption("fixed");
  await packForm.locator('input[name="fixedPriceCents"]').fill("5000");
  await packForm
    .locator('select[name="item-0-serviceId"]')
    .selectOption(serviceId!);
  await packForm.locator('select[name="item-0-variantId"]').selectOption(
    await packForm
      .locator('select[name="item-0-variantId"] option')
      .filter({ hasText: variantName })
      .first()
      .getAttribute("value") ?? "",
  );
  await packForm.locator('input[name="item-0-quantity"]').fill("2");
  const secondServiceId = await packForm
    .locator('select[name="item-1-serviceId"] option')
    .nth(2)
    .getAttribute("value");
  expect(secondServiceId).toBeTruthy();
  await packForm
    .locator('select[name="item-1-serviceId"]')
    .selectOption(secondServiceId!);
  await waitForReactHydration(page, '#pack-form input[name="fixedPriceCents"]');
  await packForm.getByRole("button", { name: "Crear pack" }).click();
  await expect(page).toHaveURL(/\/dashboard\/catalog\?saved=1$/);
  const packRow = page.locator("li").filter({ hasText: packName }).first();
  await expect(packRow).toContainText("fijo 50,00 €");
  await expect(packRow).toContainText(`${variantName} x2`);

  await page.reload();
  await expect(
    page.locator("li").filter({ hasText: categoryName }).first(),
  ).toBeVisible();
  await expect(page.locator("li").filter({ hasText: variantName }).first()).toBeVisible();
  await expect(page.locator("li").filter({ hasText: packName }).first()).toBeVisible();
});

test("Recursos: recurso compartido, grupo, requisito, bloqueo y persistencia", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const suffix = randomUUID().slice(0, 8);
  const resourceName = `Recurso E2E ${suffix}`;
  const resourceSlug = `res-e2e-${suffix}`;
  const groupName = `Grupo E2E ${suffix}`;
  const groupSlug = `grp-e2e-${suffix}`;
  await signInOwner(page);
  await page.goto("/dashboard/resources");

  await expect(
    page.getByRole("heading", { name: "Recursos", exact: true }),
  ).toBeVisible();
  const resourceForm = page.locator("#resource-form");
  await resourceForm.locator('input[name="name"]').fill(resourceName);
  await resourceForm.locator('input[name="slug"]').fill(resourceSlug);
  await resourceForm.locator('select[name="kind"]').selectOption("shared");
  await resourceForm.locator('input[name="capacity"]').fill("3");
  await resourceForm.locator('input[name="visibleToCustomer"]').check();
  await waitForReactHydration(page, '#resource-form input[name="capacity"]');
  await resourceForm.getByRole("button", { name: "Crear recurso" }).click();
  await expect(page).toHaveURL(/\/dashboard\/resources\?saved=1$/);
  const resourceRow = page.locator("li").filter({ hasText: resourceName }).first();
  await expect(resourceRow).toContainText("compartido (capacidad 3)");
  await expect(resourceRow).toContainText("visible al cliente sí");

  const groupForm = page.locator("#group-form");
  await groupForm.locator('input[name="name"]').fill(groupName);
  await groupForm.locator('input[name="slug"]').fill(groupSlug);
  await groupForm
    .getByRole("checkbox", { name: new RegExp(resourceName) })
    .check();
  await waitForReactHydration(page, '#group-form input[name="slug"]');
  await groupForm.getByRole("button", { name: "Crear grupo" }).click();
  await expect(page).toHaveURL(/\/dashboard\/resources\?saved=1$/);
  await expect(
    page.locator("li").filter({ hasText: groupName }).first(),
  ).toContainText(resourceName);

  const requirements = page.locator('section[aria-labelledby="requirements-heading"]');
  const requirementForm = requirements.locator("form").last();
  const serviceSelect = requirementForm.locator('select[name="serviceId"]');
  const serviceOption = serviceSelect.locator("option").nth(2);
  const serviceId = await serviceOption.getAttribute("value");
  expect(serviceId).toBeTruthy();
  const serviceLabel = (await serviceOption.textContent())?.trim() ?? "";
  await serviceSelect.selectOption(serviceId!);
  await requirementForm
    .locator('select[name="resourceId"]')
    .selectOption({ label: resourceName });
  await requirementForm.locator('input[name="quantity"]').fill("2");
  await waitForReactHydration(page, 'section[aria-labelledby="requirements-heading"] input[name="quantity"]');
  await requirementForm.getByRole("button", { name: "Añadir requisito" }).click();
  await expect(page).toHaveURL(/\/dashboard\/resources\?saved=1$/);
  await expect(
    requirements.locator("li").filter({ hasText: serviceLabel }).filter({ hasText: resourceName }).first(),
  ).toContainText(`recurso ${resourceName} × 2`);

  const blocks = page.locator('section[aria-labelledby="blocks-heading"]');
  const blockForm = blocks.locator("form").last();
  await blockForm
    .locator('select[name="resourceId"]')
    .selectOption({ label: resourceName });
  await blockForm.locator('select[name="kind"]').selectOption("maintenance");
  const reason = `Mantenimiento E2E ${suffix}`;
  await blockForm.locator('input[name="reason"]').fill(reason);
  await waitForReactHydration(page, 'section[aria-labelledby="blocks-heading"] input[name="reason"]');
  await blockForm.getByRole("button", { name: "Crear bloqueo" }).click();
  await expect(page).toHaveURL(/\/dashboard\/resources\?saved=1$/);
  const blockRow = blocks.locator("li").filter({ hasText: reason }).first();
  await expect(blockRow).toContainText(resourceName);
  await expect(blockRow).toContainText("mantenimiento");

  const date = nextOpenDate();
  await page.goto("/dashboard/calendar");
  await page.locator("#resource-booking-create summary").click();
  const resourceBookingForm = page.locator("#resource-booking-create form");
  const customerSelect = resourceBookingForm.locator('select[name="resourceCustomerId"]');
  const customerId = await customerSelect.locator("option").nth(1).getAttribute("value");
  expect(customerId).toBeTruthy();
  await customerSelect.selectOption(customerId!);
  await resourceBookingForm.locator('select[name="resourceServiceId"]').selectOption({
    label: serviceLabel,
  });
  await resourceBookingForm.locator('input[name="resourceDate"]').fill(date);
  await resourceBookingForm.locator('input[name="resourceTime"]').fill("10:00");
  await resourceBookingForm
    .getByRole("button", { name: "Crear reserva de recurso" })
    .click();
  await expect(page).toHaveURL(/created=BK-/);

  await page.goto("/dashboard/settings?tab=booking");
  const bookingSettingsForm = page
    .locator("form")
    .filter({
      has: page.getByRole("button", {
        name: "Guardar configuración de reservas",
        exact: true,
      }),
    })
    .first();
  const resourceOnlyToggle = bookingSettingsForm.locator(
    'input[name="allowResourceOnlyPublicBooking"]',
  );
  if (!(await resourceOnlyToggle.isChecked())) await resourceOnlyToggle.check();
  await bookingSettingsForm
    .getByRole("button", { name: "Guardar configuración de reservas", exact: true })
    .click();
  await expect(page).toHaveURL(/tab=booking&saved=1$/);

  await page.goto("/reservar");
  await page
    .getByRole("link", { name: new RegExp(serviceLabel) })
    .first()
    .click();
  await expect(
    page.getByRole("link", { name: "Sin profesional (solo recurso)" }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: "Sin profesional (solo recurso)" })
    .click();
  await expect(page).toHaveURL(/staff=resource/);
  const dateForm = page.locator('section[aria-labelledby="date-heading"] form');
  await dateForm.locator('input[name="date"]').fill(date);
  await dateForm.getByRole("button", { name: "Ver horas", exact: true }).click();
  const firstSlot = page
    .locator('section[aria-labelledby="date-heading"] a[href*="time="]')
    .first();
  await expect(firstSlot).toBeVisible();
  await firstSlot.click();
  await expect(
    page.locator('section[aria-labelledby="confirm-heading"]'),
  ).toBeVisible();
  const confirmForm = page.locator('form:has(input[name="serviceId"])').last();
  const phoneInput = confirmForm.locator('input[name="phone"]');
  if (await phoneInput.count()) await phoneInput.fill("+34600111222");
  const emailInput = confirmForm.locator('input[name="email"]');
  if (await emailInput.count()) await emailInput.fill("recurso-e2e@example.test");
  await confirmForm.locator('input[name="privacyAccepted"]').check();
  await confirmForm.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/\/(reservar\/confirmacion|cuenta\/citas\/)/);

  await page.goto("/dashboard/resources");
  await page.reload();
  await expect(
    page.locator("li").filter({ hasText: resourceName }).first(),
  ).toBeVisible();
  await expect(page.locator("li").filter({ hasText: groupName }).first()).toBeVisible();
  await expect(
    blocks.locator("li").filter({ hasText: reason }).first(),
  ).toBeVisible();
});

test("Variante de servicio: alta en catálogo y selector en la reserva pública", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const suffix = randomUUID().slice(0, 8);
  const serviceName = `Servicio variante E2E ${suffix}`;
  const serviceSlug = `servicio-variante-e2e-${suffix}`;
  const variantName = `Opción E2E ${suffix}`;
  const variantSlug = `opcion-e2e-${suffix}`;
  await signInOwner(page);

  await page.goto("/dashboard/services/create");
  await page.getByLabel("Nombre", { exact: true }).fill(serviceName);
  await page.getByLabel("Slug", { exact: true }).fill(serviceSlug);
  await page.getByLabel("Precio (€)", { exact: true }).fill("15");
  await page.getByLabel("Duración (min)", { exact: true }).fill("30");
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\/services(?:\?flash=saved)?$/);

  await page.goto("/dashboard/catalog");
  const serviceRow = page.locator("li").filter({ hasText: serviceName }).first();
  await serviceRow.getByRole("link", { name: "Editar", exact: true }).click();
  await expect(page).toHaveURL(/editService=/);
  await waitForReactHydration(page, '#service-form input[name="priceCents"]');
  await page.locator("#service-form input[name=\"translationEnName\"]").fill("E2E service EN");
  await page
    .locator('#service-form select[name="policyAllowCancellation"]')
    .selectOption("false");
  await page
    .locator('#service-form input[name="policyCancellationMinutes"]')
    .fill("120");
  await page
    .locator("#service-form")
    .getByRole("button", { name: "Guardar servicio", exact: true })
    .click();
  await expect(page).toHaveURL(/\/dashboard\/catalog\?saved=1$/);
  await page.goto("/dashboard/catalog");
  const variantForm = page.locator("#variant-form");
  await variantForm
    .locator('select[name="serviceId"]')
    .selectOption({ label: serviceName });
  await variantForm.locator('input[name="name"]').fill(variantName);
  await variantForm.locator('input[name="slug"]').fill(variantSlug);
  await variantForm.locator('input[name="priceCents"]').fill("0");
  await waitForReactHydration(page, '#variant-form input[name="priceCents"]');
  await variantForm.getByRole("button", { name: "Crear variante" }).click();
  await expect(page).toHaveURL(/\/dashboard\/catalog\?saved=1$/);

  const staffForm = page.locator("#staff-service-form");
  const staffSelect = staffForm.locator('select[name="staffId"]');
  const staffId = await staffSelect.locator("option").nth(1).getAttribute("value");
  expect(staffId).toBeTruthy();
  await staffSelect.selectOption(staffId!);
  await staffForm
    .locator('select[name="serviceId"]')
    .selectOption({ label: serviceName });
  await waitForReactHydration(page, '#staff-service-form input[name="priceCents"]');
  await staffForm
    .getByRole("button", { name: "Guardar servicio del profesional" })
    .click();
  await expect(page).toHaveURL(/\/dashboard\/catalog\?saved=1$/);

  await page.goto("/reservar");
  await page
    .getByRole("link", { name: new RegExp(serviceName) })
    .first()
    .click();
  await expect(page).toHaveURL(/service=/);
  await expect(
    page.getByRole("heading", { name: "Variante", exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: new RegExp(variantName) }).click();
  await expect(page).toHaveURL(/variant=/);
  await expect(
    page.locator('a[aria-current="step"]').filter({ hasText: variantName }),
  ).toBeVisible();
  await expect(
    page.locator('section[aria-labelledby="staff-heading"]'),
  ).toBeVisible();
});
