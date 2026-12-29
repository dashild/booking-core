import { randomUUID } from "node:crypto";

import { expect, type Page, test } from "@playwright/test";

import { waitForReactHydration } from "./helpers/hydration";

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
  await waitForReactHydration(page, '#category-form input[name="slug"]');
  await categoryForm.getByRole("button", { name: "Crear categoría" }).click();
  await expect(page).toHaveURL(/\/dashboard\/catalog\?saved=1$/);
  await expect(page.getByText(categoryName)).toBeVisible();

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
  await waitForReactHydration(page, '#resource-form input[name="capacity"]');
  await resourceForm.getByRole("button", { name: "Crear recurso" }).click();
  await expect(page).toHaveURL(/\/dashboard\/resources\?saved=1$/);
  const resourceRow = page.locator("li").filter({ hasText: resourceName }).first();
  await expect(resourceRow).toContainText("compartido (capacidad 3)");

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
  const serviceOption = serviceSelect.locator("option").nth(1);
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
