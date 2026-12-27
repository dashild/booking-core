/**
 * H6 — E2E de plantilla activa, i18n público, health operativo y modo demo.
 *
 * El servidor de E2E se arranca con `TEMPLATE_SLUG` configurable. Este spec
 * detecta la plantilla activa desde `html[data-template]` (con contraste por
 * JSON-LD `@type`) y adapta las expectativas entre Norte Barbería y Centro de
 * estética sin fijar textos de negocio frágiles (usa los manifests y catálogos
 * ES/EN del repositorio como fuente de verdad).
 *
 * Ejecución contra ambos servidores (sin servidor propio en el test):
 *
 *   # 1) Servidor con Norte Barbería (por defecto)
 *   TEMPLATE_SLUG=norte-barberia pnpm dev   # o pnpm build && pnpm start
 *   E2E_BASE_URL=http://localhost:3000 \
 *     npx playwright test tests/e2e/h6.spec.ts
 *
 *   # 2) Servidor con Centro de estética (en otro puerto o tras detener el anterior)
 *   TEMPLATE_SLUG=centro-estetica PORT=3001 pnpm start   # o pnpm dev -- -p 3001
 *   E2E_BASE_URL=http://localhost:3001 \
 *     npx playwright test tests/e2e/h6.spec.ts
 *
 * Variables opcionales:
 * - `OPS_HEALTH_TOKEN`: si está presente en el entorno del test se valida
 *   `GET /api/health` con Bearer; si falta, solo se omite esa prueba autenticada
 *   (el 404 sin token se comprueba siempre).
 * - `E2E_DEMO_MODE=true`: activa la prueba de banner demo/noindex/reset contra
 *   un servidor arrancado con `DEMO_MODE=true` (no ejecuta reset de datos).
 *
 * No modifica datos de la base de datos ni expone secretos.
 */
import AxeBuilder from "@axe-core/playwright";
import {
  devices,
  expect,
  type APIRequestContext,
  type Page,
  test,
} from "@playwright/test";

import es from "../../src/messages/es.json";
import en from "../../src/messages/en.json";
import { centroEsteticaTemplate } from "../../src/templates/centro-estetica/manifest";
import { norteBarberiaTemplate } from "../../src/templates/norte-barberia/manifest";
import type { TemplateDefinition } from "../../src/templates/types";

const baseUrl = process.env.E2E_BASE_URL ?? "http://localhost:3000";

type TemplateSlug = "norte-barberia" | "centro-estetica";
type AppLocale = "es" | "en";

const TEMPLATES = {
  "norte-barberia": norteBarberiaTemplate,
  "centro-estetica": centroEsteticaTemplate,
} as const satisfies Record<TemplateSlug, TemplateDefinition>;

const SEO_TYPE_TO_SLUG: Record<string, TemplateSlug> = {
  HairSalon: "norte-barberia",
  BeautySalon: "centro-estetica",
};

/** Directorios de assets de la otra plantilla que no deben aparecer en la activa. */
const FOREIGN_ASSET_DIRS: Record<TemplateSlug, readonly string[]> = {
  "norte-barberia": ["/images/estetica/"],
  "centro-estetica": ["/images/barber/"],
};

const LEGAL_PAGES = [
  { path: "/privacidad", key: "privacy" },
  { path: "/terminos", key: "terms" },
  { path: "/cookies", key: "cookies" },
  { path: "/aviso-legal", key: "legalNotice" },
  { path: "/creditos", key: "credits" },
] as const;

const HEADER_NAV = [
  { href: "#servicios", key: "services" },
  { href: "#equipo", key: "team" },
  { href: "#galeria", key: "gallery" },
  { href: "#ubicacion", key: "location" },
] as const;

const PUBLIC_ROUTES = [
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
] as const;

// Mismos tags WCAG que accessibility.spec.ts (wcag22aa soportado por axe-core 4.14.1).
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

interface TemplateProfile {
  slug: TemplateSlug;
  manifest: TemplateDefinition;
  assetDir: string;
  foreignAssetDirs: readonly string[];
}

function absoluteUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return `${baseUrl}${path.startsWith("/") ? path : `/${path}`}`;
}

function copyFor(locale: AppLocale): typeof es {
  return locale === "es" ? es : (en as typeof es);
}

function templateCopy(locale: AppLocale, slug: TemplateSlug) {
  return copyFor(locale).templates[slug];
}

function profileForSlug(slug: unknown): TemplateProfile | null {
  if (slug !== "norte-barberia" && slug !== "centro-estetica") return null;
  const manifest = TEMPLATES[slug];
  const assetDir = manifest.assets.logo.src.slice(
    0,
    manifest.assets.logo.src.lastIndexOf("/") + 1,
  );
  return {
    slug,
    manifest,
    assetDir,
    foreignAssetDirs: FOREIGN_ASSET_DIRS[slug],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseBusinessSchema(rawScripts: string[]): Record<string, unknown> | null {
  for (const raw of rawScripts) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!isRecord(parsed)) continue;
      const context = parsed["@context"];
      if (typeof context === "string" && context.includes("schema.org")) {
        return parsed;
      }
    } catch {
      // Script JSON-LD inválido o no relacionado: se ignora.
    }
  }
  return null;
}

interface DetectedPage {
  profile: TemplateProfile;
  lang: string | null;
  htmlTemplate: string | null;
  htmlLayout: string | null;
  wrapperTemplate: string | null;
  wrapperLayout: string | null;
  seoType: string | null;
  schema: Record<string, unknown> | null;
}

async function gotoHomeAndDetect(page: Page): Promise<DetectedPage> {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator("main h1").first()).toBeVisible();
  const raw = await page.evaluate(() => {
    const html = document.documentElement;
    const wrapper = document.querySelector("div[data-template]");
    return {
      lang: html.getAttribute("lang"),
      template: html.getAttribute("data-template"),
      layout: html.getAttribute("data-layout"),
      wrapperTemplate: wrapper?.getAttribute("data-template") ?? null,
      wrapperLayout: wrapper?.getAttribute("data-layout") ?? null,
      jsonLd: Array.from(
        document.querySelectorAll('script[type="application/ld+json"]'),
      ).map((script) => script.textContent ?? ""),
    };
  });
  const schema = parseBusinessSchema(raw.jsonLd);
  const seoType =
    schema && typeof schema["@type"] === "string" ? schema["@type"] : null;

  let candidateSlug: unknown = raw.template;
  if (candidateSlug === null) {
    candidateSlug = seoType ? SEO_TYPE_TO_SLUG[seoType] ?? null : null;
  }
  const profile = profileForSlug(candidateSlug);
  if (!profile) {
    throw new Error(
      `Plantilla activa no soportada por H6: data-template=${String(
        raw.template,
      )}, JSON-LD @type=${String(seoType)}. Plantillas soportadas: ${Object.keys(
        TEMPLATES,
      ).join(", ")}.`,
    );
  }
  return {
    profile,
    lang: raw.lang,
    htmlTemplate: raw.template,
    htmlLayout: raw.layout,
    wrapperTemplate: raw.wrapperTemplate,
    wrapperLayout: raw.wrapperLayout,
    seoType,
    schema,
  };
}

function manifestAssetPaths(manifest: TemplateDefinition): string[] {
  const paths = new Set<string>();
  const add = (src: string | undefined) => {
    if (src && src.startsWith("/")) paths.add(src);
  };
  add(manifest.assets.logo.src);
  add(manifest.assets.hero.src);
  if (manifest.assets.hero.srcSet) {
    for (const part of manifest.assets.hero.srcSet.split(",")) {
      const [url] = part.trim().split(/\s+/);
      add(url);
    }
  }
  add(manifest.assets.og.src);
  for (const image of [
    ...manifest.assets.gallery,
    ...manifest.assets.philosophy,
    ...manifest.assets.location,
  ]) {
    add(image.src);
  }
  return [...paths];
}

async function expectImageOk(request: APIRequestContext, pathOrUrl: string) {
  const response = await request.get(absoluteUrl(pathOrUrl));
  expect(response.status(), `GET ${pathOrUrl} debe responder 200`).toBe(200);
  const contentType = (response.headers()["content-type"] ?? "").toLowerCase();
  expect(
    contentType.startsWith("image/"),
    `GET ${pathOrUrl} debe servir una imagen (content-type recibido: ${contentType || "ninguno"})`,
  ).toBe(true);
}

function toPathname(value: string): string {
  try {
    return new URL(value, baseUrl).pathname;
  } catch {
    return value;
  }
}

async function expectLandingNavigation(
  page: Page,
  profile: TemplateProfile,
  locale: AppLocale,
) {
  const copy = copyFor(locale);
  const header = page.locator("header");
  const footer = page.locator("footer");
  const headerNav = header.locator("nav");
  await expect(headerNav).toBeVisible();
  await expect(headerNav).toHaveAttribute("aria-label", copy.public.header.navLabel);
  for (const link of HEADER_NAV) {
    const anchor = headerNav.getByRole("link", {
      name: copy.public.header.nav[link.key],
      exact: true,
    });
    await expect(anchor).toBeVisible();
    await expect(anchor).toHaveAttribute("href", link.href);
  }

  const legalNav = footer.getByRole("navigation", {
    name: copy.public.footer.legalNav,
    exact: true,
  });
  await expect(legalNav).toBeVisible();
  for (const legal of LEGAL_PAGES) {
    const anchor = legalNav.getByRole("link", {
      name: copy.public.footer.legal[legal.key],
      exact: true,
    });
    await expect(anchor).toBeVisible();
    await expect(anchor).toHaveAttribute("href", legal.path);
  }

  // La plantilla activa debe conservarse en la página legal.
  const footerCredit = footer.getByText(
    templateCopy(locale, profile.slug).footer.photos,
    { exact: true },
  );
  await expect(footerCredit).toBeVisible();
}

async function expectLegalPagesLocalized(
  page: Page,
  profile: TemplateProfile,
  locale: AppLocale,
) {
  const copy = copyFor(locale);
  for (const legal of LEGAL_PAGES) {
    await page.goto(legal.path, { waitUntil: "domcontentloaded" });
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    await expect(page.locator("html")).toHaveAttribute(
      "data-template",
      profile.slug,
    );
    await expect(
      page.getByRole("heading", { level: 1, name: copy.public.legal.pages[legal.key].title }),
    ).toBeVisible();
    await expect(page.locator("footer")).toBeVisible();
  }
}

test.describe("H6 — plantilla activa, i18n, health y demo", () => {
  test("H6 plantilla: detección, html lang, JSON-LD, hero, servicios y CTA /reservar", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const detected = await gotoHomeAndDetect(page);
    const { profile } = detected;
    const copy = copyFor("es");
    const tpl = templateCopy("es", profile.slug);

    // Consistencia de detección: html, wrapper, layout y JSON-LD.
    expect(detected.lang).toBe("es");
    expect(detected.htmlTemplate).toBe(profile.slug);
    expect(detected.htmlLayout).toBe(profile.manifest.publicLayout);
    expect(detected.wrapperTemplate).toBe(profile.slug);
    expect(detected.wrapperLayout).toBe(profile.manifest.publicLayout);
    expect(detected.seoType).toBe(profile.manifest.seoType);

    const schema = detected.schema;
    expect(schema, "La landing debe incluir JSON-LD de negocio").not.toBeNull();
    expect(schema?.["@context"]).toBe("https://schema.org");
    expect(schema?.["@type"]).toBe(profile.manifest.seoType);
    expect(typeof schema?.name).toBe("string");
    expect((schema?.name as string).trim().length).toBeGreaterThan(0);
    expect(typeof schema?.url).toBe("string");

    // Hero y servicios visibles con el copy de la plantilla activa.
    const heroHeading = page.locator("main h1").first();
    await expect(heroHeading).toBeVisible();
    await expect(heroHeading).toContainText(tpl.hero.titleLine1);
    await expect(heroHeading).toContainText(tpl.hero.titleAccent);
    await expect(page.getByText(tpl.hero.eyebrow, { exact: true }).first()).toBeVisible();

    const servicesSection = page.locator("#servicios");
    await expect(servicesSection).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 2, name: tpl.services.title, exact: true }),
    ).toBeVisible();
    const serviceCards = servicesSection.locator("ul > li");
    if ((await serviceCards.count()) > 0) {
      await expect(serviceCards.first()).toBeVisible();
    } else {
      await expect(servicesSection).toContainText(tpl.services.empty);
    }

    // CTA /reservar funcional (primer enlace visible, cabecera o hero).
    const cta = page.locator('a[href="/reservar"]:visible').first();
    await expect(cta).toBeVisible();
    await cta.click();
    await expect(page).toHaveURL(/\/reservar(?:\?|$)/);
    await expect(page.locator("html")).toHaveAttribute(
      "data-template",
      profile.slug,
    );
    await expect(
      page.getByRole("heading", { level: 1, name: copy.public.booking.title }),
    ).toBeVisible();
  });

  test("H6 plantilla: assets del manifest (logo/OG/galería/hero) responden 200 y sin assets de otra plantilla", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const detected = await gotoHomeAndDetect(page);
    const { profile } = detected;
    const manifest = profile.manifest;

    // Logo del header: asset del manifest activo.
    const headerLogo = page.locator("header img").first();
    await expect(headerLogo).toBeVisible();
    await expect(headerLogo).toHaveAttribute("src", manifest.assets.logo.src);

    // Hero renderizado con asset de la plantilla activa.
    const heroImage = page.locator("main section picture img").first();
    await expect(heroImage).toBeVisible();
    await expect(heroImage).toHaveAttribute("src", manifest.assets.hero.src);

    // Galería completa y ordenada según el manifest.
    const gallerySrcs = await page
      .locator("#galeria img")
      .evaluateAll((images) =>
        images.map((image) => image.getAttribute("src") ?? ""),
      );
    expect(gallerySrcs).toEqual(manifest.assets.gallery.map((image) => image.src));

    // OG/Twitter apuntan a la imagen social de la plantilla.
    const ogContent = await page
      .locator('meta[property="og:image"]')
      .getAttribute("content");
    const twitterContent = await page
      .locator('meta[name="twitter:image"]')
      .getAttribute("content");
    expect(ogContent, "meta og:image presente").toBeTruthy();
    expect(twitterContent, "meta twitter:image presente").toBeTruthy();
    expect(toPathname(ogContent as string)).toBe(manifest.assets.og.src);
    expect(toPathname(twitterContent as string)).toBe(manifest.assets.og.src);

    // Todas las URLs de assets del manifest responden 200 como imagen.
    for (const assetPath of manifestAssetPaths(manifest)) {
      await expectImageOk(page.request, assetPath);
    }

    // Referencias renderizadas: todas del directorio de la plantilla activa y
    // ninguna de la otra plantilla.
    const rendered = await page.evaluate(() => {
      const images = Array.from(document.querySelectorAll("img[src]")).map(
        (img) => img.getAttribute("src") ?? "",
      );
      const sources = Array.from(
        document.querySelectorAll("source[srcset]"),
      ).flatMap((source) =>
        (source.getAttribute("srcset") ?? "")
          .split(",")
          .map((part) => part.trim().split(/\s+/)[0] ?? ""),
      );
      const preloads = Array.from(
        document.querySelectorAll('link[rel="preload"][as="image"][href]'),
      ).map((link) => link.getAttribute("href") ?? "");
      const metas = Array.from(
        document.querySelectorAll('meta[property="og:image"], meta[name="twitter:image"]'),
      ).map((meta) => meta.getAttribute("content") ?? "");
      return { images, sources, preloads, metas };
    });

    const localPaths = [
      ...rendered.images,
      ...rendered.sources,
      ...rendered.preloads,
    ].filter(Boolean);
    const metaPaths = rendered.metas.filter(Boolean).map(toPathname);
    const allPaths = [...localPaths, ...metaPaths];

    for (const reference of allPaths) {
      for (const forbidden of profile.foreignAssetDirs) {
        expect(
          reference,
          `La plantilla ${profile.slug} no debe referenciar assets de otra plantilla (${forbidden})`,
        ).not.toContain(forbidden);
      }
    }
    for (const reference of localPaths) {
      if (reference.startsWith("/images/")) {
        expect(
          reference.startsWith(profile.assetDir),
          `${reference} debe pertenecer al directorio ${profile.assetDir} de la plantilla activa`,
        ).toBe(true);
      }
    }
  });

  test("H6 i18n: ES/EN con cookie NEXT_LOCALE, html lang, navegación, footer y páginas legales", async ({
    browser,
  }) => {
    test.setTimeout(60_000);
    const origin = new URL(baseUrl).origin;
    const context = await browser.newContext({
      baseURL: baseUrl,
      viewport: { width: 1280, height: 900 },
    });
    const page = await context.newPage();
    try {
      // ES por defecto (cookie limpia en contexto nuevo).
      const detected = await gotoHomeAndDetect(page);
      const { profile } = detected;
      expect(detected.lang).toBe("es");
      const esTpl = templateCopy("es", profile.slug);
      const esHeading = page.locator("main h1").first();
      await expect(esHeading).toBeVisible();
      await expect(esHeading).toContainText(esTpl.hero.titleLine1);
      await expect(esHeading).toContainText(esTpl.hero.titleAccent);
      await expectLandingNavigation(page, profile, "es");

      // Navegación desde footer a una página legal en ES.
      await page
        .locator("footer")
        .getByRole("link", {
          name: copyFor("es").public.footer.legal.privacy,
          exact: true,
        })
        .click();
      await expect(page).toHaveURL(/\/privacidad$/);
      await expect(page.locator("html")).toHaveAttribute("lang", "es");
      await expect(
        page.getByRole("heading", {
          level: 1,
          name: copyFor("es").public.legal.pages.privacy.title,
        }),
      ).toBeVisible();
      await expectLegalPagesLocalized(page, profile, "es");

      // Cambiar cookie NEXT_LOCALE=en → toda la superficie pública en inglés.
      await context.addCookies([
        { name: "NEXT_LOCALE", value: "en", url: `${origin}/` },
      ]);
      const detectedEn = await gotoHomeAndDetect(page);
      expect(detectedEn.lang).toBe("en");
      expect(detectedEn.htmlTemplate).toBe(profile.slug);
      const enTpl = templateCopy("en", profile.slug);
      const enHeading = page.locator("main h1").first();
      await expect(enHeading).toBeVisible();
      await expect(enHeading).toContainText(enTpl.hero.titleLine1);
      await expect(enHeading).toContainText(enTpl.hero.titleAccent);
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await expect(
        page.getByRole("heading", { level: 2, name: enTpl.services.title, exact: true }),
      ).toBeVisible();
      await expectLandingNavigation(page, profile, "en");
      await expectLegalPagesLocalized(page, profile, "en");

      // Restaurar ES explícitamente en la cookie y comprobar de nuevo.
      await context.addCookies([
        { name: "NEXT_LOCALE", value: "es", url: `${origin}/` },
      ]);
      const restored = await gotoHomeAndDetect(page);
      expect(restored.lang).toBe("es");
      await expect(page.locator("main h1").first()).toContainText(esTpl.hero.titleLine1);
      await expectLandingNavigation(page, profile, "es");
    } finally {
      await context.clearCookies();
      await context.close();
    }
  });

  test("H6 accesibilidad: axe sin violaciones y estructura en rutas públicas con plantilla activa", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    let activeProfile: TemplateProfile | null = null;

    for (const path of PUBLIC_ROUTES) {
      const response = await page.goto(path, { waitUntil: "domcontentloaded" });
      expect(
        response?.ok(),
        `GET ${path} debe cargar (status ${response?.status()})`,
      ).toBe(true);
      await page.waitForLoadState("networkidle").catch(() => {});

      const html = page.locator("html");
      const lang = await html.getAttribute("lang");
      expect(lang, `html[lang] en ${path}`).toBe("es");
      const slug = await html.getAttribute("data-template");
      if (path === "/") {
        activeProfile = profileForSlug(slug);
        expect(
          activeProfile,
          `Plantilla activa no soportada: ${String(slug)}`,
        ).not.toBeNull();
        if (activeProfile) {
          expect(slug).toBe(activeProfile.slug);
          const scripts = await page
            .locator('script[type="application/ld+json"]')
            .allTextContents();
          const schema = parseBusinessSchema(scripts);
          expect(
            schema?.["@type"],
            "JSON-LD coherente con el manifest de la plantilla activa",
          ).toBe(activeProfile.manifest.seoType);
        }
      } else {
        expect(activeProfile, "La plantilla debe detectarse en /").not.toBeNull();
        expect(slug, `data-template en ${path}`).toBe(activeProfile?.slug);
      }

      // Exactamente un h1 visible por página.
      await expect(
        page.locator("h1:visible"),
        `Debe haber exactamente un h1 visible en ${path}`,
      ).toHaveCount(1);

      // Landmarks presentes y visibles.
      await expect(page.locator("header").first(), `header en ${path}`).toBeVisible();
      await expect(page.locator("main").first(), `main en ${path}`).toBeVisible();
      await expect(page.locator("footer").first(), `footer en ${path}`).toBeVisible();
      await expect(
        page.locator("nav:visible").first(),
        `nav visible en ${path}`,
      ).toBeVisible();

      // Toda imagen debe tener atributo alt; alt="" se permite como decorativa.
      const images = await page.locator("img").evaluateAll((nodes) =>
        nodes.map((node) => ({
          alt: node.getAttribute("alt"),
          src: node.getAttribute("src") ?? "",
        })),
      );
      for (const image of images) {
        expect(
          image.alt,
          `Imagen sin atributo alt en ${path}: ${image.src}`,
        ).not.toBeNull();
      }
      if (path === "/") {
        expect(
          images.some((image) => (image.alt ?? "").trim().length > 0),
          "La landing debe incluir imágenes de contenido con alt no vacío",
        ).toBe(true);
      }

      const results = await new AxeBuilder({ page })
        .withTags([...AXE_TAGS])
        .analyze();
      expect(
        results.violations.map((violation) => ({
          id: violation.id,
          impact: violation.impact,
          targets: violation.nodes.map((node) => node.target.join(" ")),
        })),
        `Violaciones de accesibilidad axe en ${path}`,
      ).toEqual([]);
    }
  });

  test("H6 accesibilidad: skip link, foco visible, overflow móvil y prefers-reduced-motion", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.setViewportSize(devices["iPhone 13"].viewport);
    const detected = await gotoHomeAndDetect(page);
    expect(detected.lang).toBe("es");
    const skipText = copyFor("es").public.header.skipToContent;

    // Primer Tab: skip link accesible y con indicador de foco visible.
    await page.keyboard.press("Tab");
    const firstFocus = await page.evaluate(() => {
      const element = document.activeElement as HTMLElement | null;
      if (!element) return null;
      const style = getComputedStyle(element);
      return {
        text: element.textContent?.trim() ?? "",
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
        boxShadow: style.boxShadow,
      };
    });
    expect(firstFocus).not.toBeNull();
    expect(firstFocus?.text).toBe(skipText);
    const outlineVisible =
      firstFocus !== null &&
      firstFocus.outlineStyle !== "none" &&
      parseFloat(firstFocus.outlineWidth) > 0;
    const boxShadowVisible =
      firstFocus !== null &&
      firstFocus.boxShadow !== "none" &&
      firstFocus.boxShadow !== "";
    expect(
      outlineVisible || boxShadowVisible,
      "El foco por teclado debe ser visible (outline o box-shadow)",
    ).toBe(true);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#contenido$/);

    // Sin desbordamiento horizontal en viewport iPhone 13 en / y /reservar.
    for (const path of ["/", "/reservar"] as const) {
      await page.goto(path, { waitUntil: "domcontentloaded" });
      await page.waitForLoadState("networkidle").catch(() => {});
      const metrics = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(
        metrics.scrollWidth,
        `Sin desbordamiento horizontal en ${path} (${metrics.scrollWidth} > ${metrics.clientWidth})`,
      ).toBeLessThanOrEqual(metrics.clientWidth + 1);
    }

    // prefers-reduced-motion: transiciones/animaciones y scroll suave desactivados.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const motion = await page.evaluate(() => {
      const candidates = Array.from(
        document.querySelectorAll("main *, header *"),
      ).filter(
        (element): element is HTMLElement =>
          element instanceof HTMLElement &&
          typeof element.className === "string" &&
          /(^|\s)transition/.test(element.className),
      );
      const element =
        candidates[0] ?? document.querySelector<HTMLElement>("main a, header a");
      if (!element) return null;
      const style = getComputedStyle(element);
      return {
        transitionCandidates: candidates.length,
        transitionDuration: style.transitionDuration,
        animationDuration: style.animationDuration,
        scrollBehavior: getComputedStyle(document.documentElement).scrollBehavior,
      };
    });
    expect(motion).not.toBeNull();
    if (!motion) return;
    expect(
      motion.transitionCandidates,
      "Debe existir algún elemento representativo con clase transition",
    ).toBeGreaterThan(0);
    const maxSeconds = (value: string) =>
      Math.max(
        ...value.split(",").map((part) => {
          const trimmed = part.trim();
          if (trimmed.endsWith("ms")) return parseFloat(trimmed) / 1000;
          return parseFloat(trimmed);
        }),
      );
    expect(
      maxSeconds(motion.transitionDuration),
      `transitionDuration=${motion.transitionDuration}`,
    ).toBeLessThanOrEqual(0.001);
    expect(
      maxSeconds(motion.animationDuration),
      `animationDuration=${motion.animationDuration}`,
    ).toBeLessThanOrEqual(0.001);
    expect(motion.scrollBehavior).toBe("auto");
  });

  test("H6 health: GET /api/health sin token o con token inválido responde 404", async ({
    request,
  }) => {
    test.setTimeout(60_000);
    const anonymous = await request.get(absoluteUrl("/api/health"));
    expect(anonymous.status()).toBe(404);
    expect(anonymous.headers()["cache-control"]).toContain("no-store");
    const anonymousBody: unknown = await anonymous.json();
    expect(anonymousBody).toEqual({ ok: false });

    const wrongToken = await request.get(absoluteUrl("/api/health"), {
      headers: { Authorization: "Bearer h6-token-invalido-sin-acceso" },
    });
    expect(wrongToken.status()).toBe(404);
    const wrongBody: unknown = await wrongToken.json();
    expect(wrongBody).toEqual({ ok: false });
  });

  test("H6 health: GET /api/health con Bearer válido responde 200 JSON sin PII ni secretos", async ({
    request,
  }) => {
    test.setTimeout(60_000);
    const token = process.env.OPS_HEALTH_TOKEN?.trim();
    test.skip(
      !token,
      "Requiere OPS_HEALTH_TOKEN definido en el entorno de ejecución E2E (servidor y test). El 404 sin token se comprueba siempre en la prueba anterior.",
    );
    if (!token) return;

    const response = await request.get(absoluteUrl("/api/health"), {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(
      response.status(),
      "GET /api/health con Bearer debe responder 200 (revisa que el servidor use el mismo OPS_HEALTH_TOKEN)",
    ).toBe(200);
    expect(response.headers()["cache-control"]).toContain("no-store");

    const payload = (await response.json()) as {
      ok?: unknown;
      status?: unknown;
      checkedAt?: unknown;
      version?: Record<string, unknown>;
      checks?: Record<string, unknown>;
      degradedReasons?: unknown;
    };
    expect(payload.ok).toBe(true);
    expect(["ok", "degraded"]).toContain(payload.status);
    expect(typeof payload.checkedAt).toBe("string");
    expect(Number.isNaN(Date.parse(payload.checkedAt as string))).toBe(false);
    expect(Array.isArray(payload.degradedReasons)).toBe(true);

    expect(typeof payload.version?.app).toBe("string");
    expect(
      payload.version?.dashild === null ||
        typeof payload.version?.dashild === "string",
    ).toBe(true);

    const checks = payload.checks;
    expect(isRecord(checks)).toBe(true);
    if (!isRecord(checks)) return;
    expect(Object.keys(checks)).toEqual(
      expect.arrayContaining(["database", "migrations", "outbox", "scheduler"]),
    );

    const database = checks.database;
    expect(isRecord(database)).toBe(true);
    if (isRecord(database)) {
      expect(database.ok).toBe(true);
      expect(
        database.serverVersion === null ||
          typeof database.serverVersion === "string",
      ).toBe(true);
      expect(typeof database.latencyMs).toBe("number");
    }

    const migrations = checks.migrations;
    expect(isRecord(migrations)).toBe(true);
    if (isRecord(migrations)) {
      expect(migrations.ok).toBe(true);
      expect(typeof migrations.appliedCount).toBe("number");
      expect(Number(migrations.appliedCount)).toBeGreaterThanOrEqual(1);
      expect(
        migrations.latestApplied === null ||
          typeof migrations.latestApplied === "string",
      ).toBe(true);
      expect(
        migrations.latestAppliedAt === null ||
          typeof migrations.latestAppliedAt === "string",
      ).toBe(true);
    }

    const outbox = checks.outbox;
    expect(isRecord(outbox)).toBe(true);
    if (isRecord(outbox)) {
      for (const key of ["pending", "failed", "deadLetter"] as const) {
        expect(typeof outbox[key]).toBe("number");
        expect(Number(outbox[key])).toBeGreaterThanOrEqual(0);
      }
    }

    const scheduler = checks.scheduler;
    expect(isRecord(scheduler)).toBe(true);
    if (isRecord(scheduler)) {
      expect(["netlify", "external", "none"]).toContain(scheduler.mode);
      expect(
        scheduler.lastRunAt === null ||
          typeof scheduler.lastRunAt === "string",
      ).toBe(true);
      expect(
        scheduler.lastOutboxAttemptAt === null ||
          typeof scheduler.lastOutboxAttemptAt === "string",
      ).toBe(true);
    }

    // Sin secretos, credenciales, URLs de conexión ni PII en la respuesta.
    const serialized = JSON.stringify(payload);
    expect(serialized).not.toContain(token);
    expect(serialized).not.toMatch(/Bearer\s+/i);
    expect(serialized).not.toMatch(/postgres(?:ql)?:\/\//i);
    expect(serialized).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  });

  test("H6 demo: banner visible, noindex/robots y reset programado no público", async ({
    page,
    request,
  }) => {
    test.setTimeout(60_000);
    test.skip(
      process.env.E2E_DEMO_MODE !== "true",
      "Requiere servidor arrancado con DEMO_MODE=true y E2E_DEMO_MODE=true en el entorno del test (no se ejecuta reset).",
    );

    await page.goto("/", { waitUntil: "domcontentloaded" });
    const copy = copyFor("es");
    const banner = page.locator('[data-slot="demo-banner"]');
    await expect(banner).toBeVisible();
    await expect(banner).toContainText(copy.public.demoBanner.title);
    await expect(banner).toContainText(/Datos ficticios/);
    await expect(banner).toContainText(/Reinicio automático cada 6 h/);
    const demoLink = banner.getByRole("link", { name: copy.public.demoBanner.enter });
    await expect(demoLink).toBeVisible();
    await expect(demoLink).toHaveAttribute("href", "/login");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      "content",
      /noindex/,
    );

    const robots = await request.get(absoluteUrl("/robots.txt"));
    expect(robots.status()).toBe(200);
    const robotsText = await robots.text();
    expect(robotsText).toContain("Disallow: /");
    expect(robotsText).not.toContain("Allow: /");

    // El reset programado no debe ser una ruta pública invocable sin secreto.
    // GET a la Scheduled Function de Netlify y GET/POST a la ruta API inexistente.
    const scheduled = await request.get(absoluteUrl("/.netlify/functions/demo-reset"));
    expect([403, 404, 405]).toContain(scheduled.status());
    const fakeResetGet = await request.get(absoluteUrl("/api/demo/reset"));
    expect([404, 405]).toContain(fakeResetGet.status());
    const fakeResetPost = await request.post(absoluteUrl("/api/demo/reset"), {
      data: {},
    });
    expect([404, 405]).toContain(fakeResetPost.status());
  });
});
