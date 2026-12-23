import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

async function signInOwner(page: Page) {
  const email = process.env.E2E_OWNER_EMAIL;
  const password = process.env.E2E_OWNER_PASSWORD;
  if (!email || !password) throw new Error("Faltan las credenciales E2E.");
  await page.goto("/login", { waitUntil: "domcontentloaded" });
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: 60_000 });
}

test("páginas públicas, legales y de acceso sin violaciones axe", async ({ page }) => {
  test.setTimeout(180_000);
  for (const path of [
    "/",
    "/reservar",
    "/privacidad",
    "/terminos",
    "/cookies",
    "/aviso-legal",
    "/creditos",
    "/cuenta/login",
    "/cuenta/registro",
    "/cuenta/recuperar",
  ]) {
    await page.goto(path, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle").catch(() => {});
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(
      results.violations.map((violation) => ({
        id: violation.id,
        impact: violation.impact,
        targets: violation.nodes.map((node) => node.target.join(" ")),
      })),
      `Violaciones de accesibilidad en ${path}`,
    ).toEqual([]);
  }
});

test("login y panel administrativo sin violaciones graves de axe", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/login", { waitUntil: "networkidle" });
  const loginResults = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(loginResults.violations).toEqual([]);

  await signInOwner(page);
  for (const path of [
    "/dashboard",
    "/dashboard/customers",
    "/dashboard/notifications",
    "/dashboard/bookings",
    "/dashboard/settings",
  ]) {
    await page.goto(path, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(500);
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    const serious = results.violations.filter(
      (violation) => violation.impact === "serious" || violation.impact === "critical",
    );
    expect(
      serious.map((violation) => ({
        id: violation.id,
        targets: violation.nodes.map((node) => node.target.join(" ")),
      })),
      `Violaciones graves de accesibilidad en ${path}`,
    ).toEqual([]);
  }
});

test("enlace de salto al contenido con teclado", async ({ page }) => {
  await page.goto("/", { waitUntil: "networkidle" });
  await page.keyboard.press("Tab");
  const focusedText = await page.evaluate(() => document.activeElement?.textContent?.trim());
  expect(focusedText).toBe("Saltar al contenido");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#contenido$/);
});

test("cabeceras de seguridad y archivos SEO/PWA", async ({ request }) => {
  const home = await request.get("/");
  expect(home.status()).toBe(200);
  const headers = home.headers();
  expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(headers["permissions-policy"]).toContain("camera=()");
  expect(headers["strict-transport-security"]).toContain("max-age=");

  const html = await home.text();
  expect(html).toContain('application/ld+json');
  expect(html).toContain('"@type":"HairSalon"');
  expect(html).toContain('property="og:title"');
  expect(html).toContain('name="twitter:card"');

  const robots = await request.get("/robots.txt");
  expect(robots.status()).toBe(200);
  const robotsText = await robots.text();
  expect(robotsText).toContain("Sitemap:");
  expect(robotsText).toContain("Disallow: /dashboard");

  const sitemap = await request.get("/sitemap.xml");
  expect(sitemap.status()).toBe(200);
  const sitemapText = await sitemap.text();
  expect(sitemapText).toContain("/reservar");
  expect(sitemapText).toContain("/creditos");

  const manifest = await request.get("/manifest.webmanifest");
  expect(manifest.status()).toBe(200);
  const manifestJson = await manifest.json();
  expect(manifestJson.start_url).toBe("/");
  expect(manifestJson.icons.length).toBeGreaterThanOrEqual(2);

  for (const asset of [
    "/icon.svg",
    "/icon-192.png",
    "/icon-512.png",
    "/favicon.ico",
    "/images/barber/og.jpg",
  ]) {
    const response = await request.get(asset);
    expect(response.status(), asset).toBe(200);
  }
});

test("no expone secretos ni configuración de infraestructura en respuestas públicas", async ({ request }) => {
  const secretKeys = [
    "DATABASE_URL",
    "DIRECT_URL",
    "BETTER_AUTH_SECRET",
    "RESEND_API_KEY",
    "OWNER_PASSWORD",
    "NEON_DATABASE_URL",
    "DEMO_ALLOWED_DB_HOSTS",
  ];
  const secretValues = secretKeys
    .map((key) => process.env[key])
    .filter((value): value is string => typeof value === "string" && value.length >= 8);
  expect(secretValues.length).toBeGreaterThan(0);

  for (const path of ["/", "/login", "/reservar", "/robots.txt", "/sitemap.xml", "/manifest.webmanifest"]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    const body = await response.text();
    for (const key of secretKeys) {
      expect(body, `${path} no debe mencionar ${key}`).not.toContain(`${key}=`);
    }
    for (const secret of secretValues) {
      expect(body, `${path} no debe filtrar secretos`).not.toContain(secret);
    }
  }
});
