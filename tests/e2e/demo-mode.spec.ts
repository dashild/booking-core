import { expect, test } from "@playwright/test";

test.describe("modo demo pública", () => {
  test.skip(
    process.env.E2E_DEMO_MODE !== "true",
    "Requiere un servidor creado con DEMO_MODE=true.",
  );

  test("aviso persistente, noindex, contacto ficticio y próximo reinicio", async ({ page, request }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    const banner = page.locator('[data-slot="demo-banner"]');
    await expect(banner).toBeVisible();
    await expect(banner).toContainText("Demo pública");
    await expect(banner).toContainText("Datos ficticios");
    await expect(banner).toContainText("Reinicio automático cada 6 h");
    await expect(banner).toContainText(/Próximo reinicio: .+/);

    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    const html = await page.content();
    expect(html).not.toContain("tel:");
    expect(html).not.toContain("wa.me/");
    expect(html).not.toContain("instagram.com");
    expect(html).not.toContain("tiktok.com");
    expect(html).not.toContain("neon.tech");
    await expect(page.getByText("Calle de la Demostración 0")).toBeVisible();
    await expect(page.getByText("Ciudad Demo", { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: /hola@nortebarberia.test/ }).first()).toHaveAttribute(
      "href",
      "mailto:hola@nortebarberia.test",
    );

    const robots = await request.get("/robots.txt");
    expect(robots.status()).toBe(200);
    const robotsText = await robots.text();
    expect(robotsText).toContain("Disallow: /");
    expect(robotsText).not.toContain("Allow: /");

    const sitemap = await request.get("/sitemap.xml");
    expect(sitemap.status()).toBe(200);
    expect(await sitemap.text()).not.toContain("<url>");

    const demoReset = await request.get("/.netlify/functions/demo-reset");
    expect([403, 404]).toContain(demoReset.status());
    const fakeReset = await request.post("/api/demo/reset", { data: {} });
    expect([404, 405]).toContain(fakeReset.status());
  });

  test("acceso demo, calendario semanal, admin fuera de profesionales y protecciones", async ({ page }) => {
    await page.goto("/login", { waitUntil: "networkidle" });
    await expect(page.getByText("Acceso de demostración")).toBeVisible();
    await expect(page.getByText("demo@nortebarberia.test")).toBeVisible();
    await page.getByRole("button", { name: "Entrar en la demo" }).click();
    await page.waitForURL(/\/dashboard$/);
    await expect(page.locator('[data-slot="demo-banner"]')).toBeVisible();
    await page
      .getByRole("button", { name: /Toggle Sidebar|Mostrar u ocultar barra lateral/ })
      .click();
    await expect(page.locator('[data-slot="sidebar-footer"]')).toContainText("Administrador demo");

    const activeStaffCard = page.locator('[data-slot="card"]').filter({ hasText: "Personal activo" });
    await expect(activeStaffCard).toContainText("3");

    await page.goto("/dashboard/calendar", { waitUntil: "networkidle" });
    const viewSelect = page.getByRole("combobox", { name: "Vista" });
    await expect(viewSelect).toBeVisible();
    const selectedView = await viewSelect.evaluate((select) => {
      const element = select as HTMLSelectElement;
      return element.options[element.selectedIndex]?.textContent ?? "";
    });
    expect(selectedView).toMatch(/Semana/i);

    const staffFilter = page.getByRole("combobox", { name: /Filtrar por/ });
    const options = await staffFilter.locator("option").allInnerTexts();
    expect(options.join(" | ")).not.toContain("Administrador Demo");
    expect(options.length).toBeGreaterThanOrEqual(4);

    const changePassword = await page.request.post("/api/auth/change-password", {
      data: { currentPassword: "x", newPassword: "y", revokeOtherSessions: true },
    });
    expect(changePassword.status()).toBe(403);
    const resetPassword = await page.request.post("/api/auth/request-password-reset", {
      data: { email: "demo@nortebarberia.test", redirectTo: "/reset-password" },
    });
    expect(resetPassword.status()).toBe(403);

    await page.goto("/dashboard/staff/demo-admin-staff/edit", { waitUntil: "networkidle" });
    await page.getByLabel("Acceso al panel", { exact: true }).selectOption("staff");
    await page.getByRole("button", { name: "Guardar" }).click();
    await expect(
      page.getByText("La cuenta de administrador de la demo no se puede modificar."),
    ).toBeVisible();

    await page.goto("/dashboard/staff/create", { waitUntil: "networkidle" });
    await page.getByLabel("Nombre", { exact: true }).fill("Owner");
    await page.getByLabel("Apellidos", { exact: true }).fill("Intruso");
    await page.getByLabel("Correo electrónico", { exact: true }).fill(`owner-${Date.now()}@example.test`);
    await page.getByLabel("Acceso al panel", { exact: true }).selectOption("owner");
    await page.getByRole("button", { name: "Guardar" }).click();
    await expect(
      page.getByText("En la demo pública no se pueden crear ni ascender administradores."),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/dashboard\/staff\/create$/);
  });
});
