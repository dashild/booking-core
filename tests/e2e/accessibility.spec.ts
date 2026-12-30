import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

import en from "../../src/messages/en.json";
import es from "../../src/messages/es.json";
import { centroEsteticaTemplate } from "../../src/templates/centro-estetica/manifest";
import { norteBarberiaTemplate } from "../../src/templates/norte-barberia/manifest";
import type { TemplateDefinition } from "../../src/templates/types";
import { waitForReactHydration } from "./helpers/hydration";

// wcag22aa está soportado por axe-core 4.14.1 (incluido en @axe-core/playwright 4.14.1).
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

type TemplateSlug = "norte-barberia" | "centro-estetica";

const TEMPLATES = {
  "norte-barberia": norteBarberiaTemplate,
  "centro-estetica": centroEsteticaTemplate,
} as const satisfies Record<TemplateSlug, TemplateDefinition>;

const SEO_TYPE_TO_SLUG: Record<string, TemplateSlug> = {
  HairSalon: "norte-barberia",
  BeautySalon: "centro-estetica",
};

function detectTemplateFromHtml(html: string): TemplateDefinition {
  const attribute = /<html[^>]*\bdata-template="([^"]+)"/i.exec(html)?.[1];
  let slug: TemplateSlug | null =
    attribute === "norte-barberia" || attribute === "centro-estetica"
      ? attribute
      : null;
  if (!slug) {
    const seoType = /"@type"\s*:\s*"(HairSalon|BeautySalon)"/.exec(html)?.[1];
    slug = seoType ? SEO_TYPE_TO_SLUG[seoType] ?? null : null;
  }
  if (!slug) {
    throw new Error(
      `No se pudo detectar la plantilla activa en el HTML (data-template=${String(attribute)}).`,
    );
  }
  return TEMPLATES[slug];
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function signInOwner(page: Page) {
  const email = process.env.E2E_OWNER_EMAIL;
  const password = process.env.E2E_OWNER_PASSWORD;
  if (!email || !password) throw new Error("Faltan las credenciales E2E.");
  await page.goto("/login", { waitUntil: "domcontentloaded" });
  await waitForReactHydration(page, "#email");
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
    "/reservar/avanzada",
    "/reservar/series",
    "/sesiones",
    "/lista-espera",
    "/privacidad",
    "/terminos",
    "/cookies",
    "/aviso-legal",
    "/creditos",
    "/login",
    "/forgot-password",
    "/reset-password",
    "/cuenta/login",
    "/cuenta/registro",
    "/cuenta/recuperar",
    "/cuenta/restablecer",
  ]) {
    await page.goto(path, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle").catch(() => {});
    const results = await new AxeBuilder({ page })
      .withTags([...AXE_TAGS])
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
    .withTags([...AXE_TAGS])
    .analyze();
  expect(loginResults.violations).toEqual([]);

  await signInOwner(page);
  // Dashild RC.1 A10: the admin shell exposes the resolved locale and syncs
  // documentElement.lang.
  await expect(page.locator('[data-slot="admin-shell"]')).toHaveAttribute("lang", /^es\b|^es-/);
  await expect.poll(() => page.evaluate(() => document.documentElement.lang)).toMatch(/^es\b|^es-/);
  for (const path of [
    "/dashboard",
    "/dashboard/customers",
    "/dashboard/services",
    "/dashboard/catalog",
    "/dashboard/resources",
    "/dashboard/advanced-bookings",
    "/dashboard/availability",
    "/dashboard/notifications",
    "/dashboard/bookings",
    "/dashboard/calendar",
    "/dashboard/reports",
    "/dashboard/settings",
    "/dashboard/settings?tab=notifications",
    "/dashboard/audit",
  ]) {
    await page.goto(path, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(500);
    const results = await new AxeBuilder({ page })
      .withTags([...AXE_TAGS])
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
  const lang = await page.locator("html").getAttribute("lang");
  const skipText =
    lang === "en" ? en.public.header.skipToContent : es.public.header.skipToContent;
  await page.keyboard.press("Tab");
  const focusedText = await page.evaluate(() => document.activeElement?.textContent?.trim());
  expect(focusedText).toBe(skipText);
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
  const template = detectTemplateFromHtml(html);
  expect(html).toContain("application/ld+json");
  expect(html).toContain(`data-template="${template.slug}"`);
  expect(html).toMatch(
    new RegExp(`"@type"\\s*:\\s*"${escapeRegExp(template.seoType)}"`),
  );
  for (const manifest of Object.values(TEMPLATES)) {
    if (manifest.seoType === template.seoType) continue;
    expect(html).not.toMatch(
      new RegExp(`"@type"\\s*:\\s*"${escapeRegExp(manifest.seoType)}"`),
    );
  }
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

  const requiredAssets = [
    "/icon.svg",
    "/icon-192.png",
    "/icon-512.png",
    "/favicon.ico",
    template.assets.og.src,
  ];
  if (template.slug === "centro-estetica") {
    expect(
      requiredAssets.some((asset) => asset.includes("/images/barber/")),
      "Centro de estética no debe exigir assets de /images/barber/",
    ).toBe(false);
  }
  for (const asset of requiredAssets) {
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
