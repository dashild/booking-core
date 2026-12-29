import { expect, type Page, test } from "@playwright/test";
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

function isoDay(offsetDays: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

interface WidgetPreferencesSnapshot {
  ids: string[];
  orders: Record<string, string>;
  widths: Record<string, string>;
  hidden: Record<string, boolean>;
}

function widgetPreferencesForm(page: Page) {
  return page.locator("form").filter({
    has: page.locator('input[name="widgetIds"]'),
  });
}

async function openWidgetCustomizer(page: Page) {
  await page
    .locator("details")
    .filter({ has: page.locator('input[name="widgetIds"]') })
    .evaluate((element) => {
      (element as HTMLDetailsElement).open = true;
    });
}

async function readWidgetPreferences(
  page: Page,
): Promise<WidgetPreferencesSnapshot> {
  await openWidgetCustomizer(page);
  const form = widgetPreferencesForm(page);
  const ids = JSON.parse(
    await form.locator('input[name="widgetIds"]').inputValue(),
  ) as string[];
  const orders: Record<string, string> = {};
  const widths: Record<string, string> = {};
  const hidden: Record<string, boolean> = {};
  for (const id of ids) {
    orders[id] = await form.locator(`input[name="order:${id}"]`).inputValue();
    widths[id] = await form.locator(`select[name="width:${id}"]`).inputValue();
    hidden[id] = await form.locator(`input[name="hidden:${id}"]`).isChecked();
  }
  return { ids, orders, widths, hidden };
}

async function saveWidgetPreferences(
  page: Page,
  snapshot: WidgetPreferencesSnapshot,
) {
  await openWidgetCustomizer(page);
  const form = widgetPreferencesForm(page);
  for (const id of snapshot.ids) {
    await form
      .locator(`input[name="order:${id}"]`)
      .fill(snapshot.orders[id] ?? "0");
    await form
      .locator(`select[name="width:${id}"]`)
      .selectOption(snapshot.widths[id] ?? "full");
    await form
      .locator(`input[name="hidden:${id}"]`)
      .setChecked(Boolean(snapshot.hidden[id]));
  }
  const responsePromise = page
    .waitForResponse(
      (response) => response.request().method() === "POST",
      { timeout: 15_000 },
    )
    .catch(() => null);
  await form.getByRole("button", { name: "Aplicar", exact: true }).click();
  await responsePromise;
  await page.waitForLoadState("networkidle").catch(() => {});
}

test("Dashboard y disponibilidad cargan en móvil sin desbordar", async ({
  page,
}) => {
  await signIn(page);

  // Widgets del dashboard H5: previsto/realizado separados y cobros siempre "—".
  await expect(
    page.getByRole("heading", { name: "Resumen del negocio", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Reservas del periodo", { exact: true })).toBeVisible();
  await expect(page.getByText("Importe previsto", { exact: true })).toBeVisible();
  await expect(page.getByText("Importe realizado", { exact: true })).toBeVisible();
  const collectedCard = page
    .locator('[data-slot="card"]')
    .filter({ hasText: "Cobros registrados" })
    .first();
  await expect(collectedCard).toBeVisible();
  await expect(collectedCard).toContainText("—");
  await expect(collectedCard).toContainText("Sin información de pagos disponible");
  await expect(page.getByText("Ingresos estimados del mes")).toHaveCount(0);
  await expect(
    page
      .locator('[data-slot="card-title"]')
      .filter({ hasText: "Próximas citas" })
      .first(),
  ).toBeVisible();

  // Filtros de período y comparación del formulario nativo de DashboardHome.
  await expect(page.locator('input[name="periodFrom"]')).toBeVisible();
  await expect(page.locator('input[name="periodTo"]')).toBeVisible();
  await expect(page.locator('select[name="compare"]')).toBeVisible();

  // Campana de notificaciones del panel enlaza al centro de notificaciones.
  const bell = page
    .locator("header")
    .getByRole("link", { name: /^Notificaciones/ })
    .first();
  await expect(bell).toBeVisible();
  await expect(bell).toHaveAttribute("href", "/dashboard/notificaciones");
  await bell.click();
  await expect(page).toHaveURL(/\/dashboard\/notificaciones$/);
  await page.goto("/dashboard");

  await page.goto("/dashboard/availability");
  await expect(page.getByRole("heading", { name: "Disponibilidad" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Horario de/ })).toBeVisible();

  for (const width of [320, 375, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/dashboard/availability");
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        ),
      )
      .toBeLessThanOrEqual(1);
    await page.goto("/dashboard");
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        ),
      )
      .toBeLessThanOrEqual(1);
  }
});

test("Dashboard: filtros de período/comparación y personalización de widgets persisten y se restauran", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await signIn(page);

  // 1) Filtros GET de período y comparación.
  const filterForm = page.locator("form").filter({
    has: page.locator('input[name="periodFrom"]'),
  });
  await expect(filterForm).toBeVisible();
  const from = isoDay(-7);
  const to = isoDay(7);
  await filterForm.locator('input[name="periodFrom"]').fill(from);
  await filterForm.locator('input[name="periodTo"]').fill(to);
  await filterForm.locator('select[name="compare"]').selectOption("true");
  await filterForm
    .getByRole("button", { name: "Aplicar", exact: true })
    .click();
  await expect(page).toHaveURL(/periodFrom=/);
  await expect(page).toHaveURL(/periodTo=/);
  await expect(page).toHaveURL(/compare=true/);
  await expect(page.locator('input[name="periodFrom"]')).toHaveValue(from);
  await expect(page.locator('input[name="periodTo"]')).toHaveValue(to);
  await expect(page.locator('select[name="compare"]')).toHaveValue("true");
  await expect(
    page.getByText(/vs periodo anterior|Sin periodo anterior comparable/).first(),
  ).toBeVisible();

  // 2) Personalización nativa: ocultar, reordenar, ancho y volver a mostrar.
  await page.goto("/dashboard");
  await expect(
    page.getByRole("heading", { name: "Resumen del negocio", exact: true }),
  ).toBeVisible();
  const original = await readWidgetPreferences(page);
  expect(original.ids).toEqual(
    expect.arrayContaining(["overview", "upcoming", "customers", "quick-actions"]),
  );
  const originalUpcomingVisible =
    (await page
      .locator('[data-slot="card-title"]')
      .filter({ hasText: "Próximas citas" })
      .count()) > 0;
  expect(originalUpcomingVisible).toBe(true);

  let restored = false;
  try {
    const mutatedOrders: Record<string, string> = {};
    original.ids.forEach((id, index) => {
      mutatedOrders[id] = String(10 + index);
    });
    mutatedOrders.customers = "0";
    mutatedOrders.overview = "99";
    const mutated: WidgetPreferencesSnapshot = {
      ids: original.ids,
      orders: mutatedOrders,
      widths: {
        ...original.widths,
        customers: "full",
      },
      hidden: {
        ...original.hidden,
        upcoming: true,
      },
    };
    await saveWidgetPreferences(page, mutated);
    await page.reload();
    await expect(
      page.locator('[data-slot="card-title"]').filter({ hasText: "Próximas citas" }),
    ).toHaveCount(0);

    const customersHeading = page.getByRole("heading", {
      name: "Clientes nuevos y recurrentes",
      exact: true,
    });
    const overviewHeading = page.getByRole("heading", {
      name: "Resumen del negocio",
      exact: true,
    });
    await expect(customersHeading).toBeVisible();
    await expect(overviewHeading).toBeVisible();
    const customersBox = await customersHeading.boundingBox();
    const overviewBox = await overviewHeading.boundingBox();
    expect(customersBox).not.toBeNull();
    expect(overviewBox).not.toBeNull();
    expect((customersBox?.y ?? Infinity) < (overviewBox?.y ?? -Infinity)).toBe(true);

    const persisted = await readWidgetPreferences(page);
    expect(persisted.orders.customers).toBe("0");
    expect(Number(persisted.orders.overview)).toBeGreaterThan(
      Number(persisted.orders.customers),
    );
    expect(persisted.widths.customers).toBe("full");
    expect(persisted.hidden.upcoming).toBe(true);

    // Volver a mostrar el widget oculto.
    const shownAgain: WidgetPreferencesSnapshot = {
      ...persisted,
      hidden: { ...persisted.hidden, upcoming: false },
    };
    await saveWidgetPreferences(page, shownAgain);
    await page.reload();
    await expect(
      page.locator('[data-slot="card-title"]').filter({ hasText: "Próximas citas" }),
    ).toHaveCount(1);

    // Restaurar exactamente la preferencia original.
    await saveWidgetPreferences(page, original);
    await page.reload();
    const finalPrefs = await readWidgetPreferences(page);
    expect(finalPrefs).toEqual(original);
    restored = true;
  } finally {
    if (!restored) {
      await page.goto("/dashboard").catch(() => {});
      await saveWidgetPreferences(page, original).catch(() => {});
    }
  }
});
