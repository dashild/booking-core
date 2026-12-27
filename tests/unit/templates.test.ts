import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  DEFAULT_TEMPLATE_SLUG,
  getActiveTemplate,
  getTemplate,
  isValidTemplateSlug,
  listTemplates,
  resolveTemplateSlug,
  validateTemplateDefinition,
} from "../../src/templates/registry";
import {
  TEMPLATE_THEME_TOKEN_KEYS,
  type TemplateDefinition,
} from "../../src/templates/types";
import { centroEsteticaTemplate } from "../../src/templates/centro-estetica";
import { norteBarberiaTemplate } from "../../src/templates/norte-barberia";
import { contrastRatio, templateThemeStyle } from "../../src/lib/template";
import en from "../../src/messages/en.json";
import es from "../../src/messages/es.json";

type Catalog = Record<string, unknown>;

function isRecord(value: unknown): value is Catalog {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readCatalogPath(catalog: unknown, dotted: string): unknown {
  let current: unknown = catalog;
  for (const part of dotted.split(".")) {
    if (!isRecord(current)) return undefined;
    current = current[part];
  }
  return current;
}

function collectFiles(dir: string, extension: string): string[] {
  const result: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      result.push(...collectFiles(full, extension));
    } else if (entry.endsWith(extension)) {
      result.push(full);
    }
  }
  return result;
}

const requiredCopyKeys = [
  "meta.defaultDescription",
  "meta.titleWithCity",
  "meta.ogAlt",
  "meta.rootDescription",
  "meta.siteName",
  "footer.photos",
  "hero.eyebrow",
  "hero.titleLine1",
  "hero.titleAccent",
  "hero.book",
  "hero.bookingPaused",
  "hero.viewServices",
  "hero.values.tradition",
  "hero.values.precision",
  "hero.values.attitude",
  "description.short",
  "description.long",
  "services.eyebrow",
  "services.title",
  "services.description",
  "services.empty",
  "services.duration",
  "services.book",
  "services.bookAria",
  "philosophy.eyebrow",
  "philosophy.title",
  "philosophy.bullets.style",
  "philosophy.bullets.finish",
  "philosophy.bullets.booking",
  "team.eyebrow",
  "team.title",
  "team.fallbackRole",
  "gallery.eyebrow",
  "gallery.title",
  "gallery.description",
  "location.eyebrow",
  "location.titleLine1",
  "location.titleAccent",
  "location.description",
  "location.book",
  "location.call",
  "location.whatsapp",
  "location.hoursTitle",
  "location.closed",
  "location.whereTitle",
  "location.addressMissing",
  "location.openMaps",
  "days.sunday",
  "days.monday",
  "days.tuesday",
  "days.wednesday",
  "days.thursday",
  "days.friday",
  "days.saturday",
];

test("plantillas: registro con slugs únicos y por defecto Norte Barbería", () => {
  const templates = listTemplates();
  const slugs = templates.map((template) => template.slug);
  assert.equal(new Set(slugs).size, slugs.length, "Los slugs deben ser únicos");
  assert.ok(slugs.includes("norte-barberia"));
  assert.ok(slugs.includes("centro-estetica"));
  assert.equal(DEFAULT_TEMPLATE_SLUG, "norte-barberia");
  assert.equal(getTemplate("norte-barberia"), norteBarberiaTemplate);
  assert.equal(getTemplate("centro-estetica"), centroEsteticaTemplate);
  assert.equal(getTemplate("no-existe"), null);
  assert.equal(getTemplate(null), null);
  assert.equal(getActiveTemplate instanceof Function, true);
});

test("plantillas: validación de slug coincidente con la restricción de BD", () => {
  assert.equal(isValidTemplateSlug("norte-barberia"), true);
  assert.equal(isValidTemplateSlug("centro-estetica"), true);
  assert.equal(isValidTemplateSlug("plantilla-2"), true);
  assert.equal(isValidTemplateSlug("Norte-Barberia"), false);
  assert.equal(isValidTemplateSlug("centro estetica"), false);
  assert.equal(isValidTemplateSlug("-centro"), false);
  assert.equal(isValidTemplateSlug("centro--estetica"), false);
  assert.equal(isValidTemplateSlug(""), false);
  assert.equal(isValidTemplateSlug(undefined), false);
});

test("plantillas: manifiestos completos, tema permitido y SEO por plantilla", () => {
  for (const template of listTemplates()) {
    assert.deepEqual(validateTemplateDefinition(template), [], template.slug);
    assert.deepEqual(Object.keys(template.theme).sort(), [...TEMPLATE_THEME_TOKEN_KEYS].sort());
    assert.deepEqual([...template.locales].sort(), ["en", "es"]);
    assert.equal(template.copyNamespace, `templates.${template.slug}`);
    assert.match(template.version, /^\d+\.\d+\.\d+$/);
    assert.ok(template.assets.gallery.length >= 6, `${template.slug} galería`);
    assert.ok(template.assets.philosophy.length >= 2);
    assert.ok(template.assets.location.length >= 1);
  }

  assert.equal(norteBarberiaTemplate.seoType, "HairSalon");
  assert.equal(norteBarberiaTemplate.seedKey, "norte-barberia");
  assert.equal(norteBarberiaTemplate.heroVariant, "full-bleed");
  assert.equal(norteBarberiaTemplate.galleryVariant, "grid");
  assert.deepEqual(norteBarberiaTemplate.features, []);

  assert.equal(centroEsteticaTemplate.seoType, "BeautySalon");
  assert.equal(centroEsteticaTemplate.seedKey, "centro-estetica");
  assert.equal(centroEsteticaTemplate.heroVariant, "split");
  assert.equal(centroEsteticaTemplate.galleryVariant, "collage");
  assert.ok(centroEsteticaTemplate.features.includes("sharedResources"));
  assert.ok(centroEsteticaTemplate.features.includes("groupSessions"));
  assert.notEqual(
    centroEsteticaTemplate.theme.primary,
    norteBarberiaTemplate.theme.primary,
  );
  assert.notEqual(
    centroEsteticaTemplate.theme.background,
    norteBarberiaTemplate.theme.background,
  );
});

test("plantillas: assets propios existen en public y sin Unsplash en Centro de estética", () => {
  for (const template of [norteBarberiaTemplate, centroEsteticaTemplate]) {
    const allAssets = [
      template.assets.logo,
      template.assets.hero,
      template.assets.og,
      ...template.assets.gallery,
      ...template.assets.philosophy,
      ...template.assets.location,
    ];
    for (const asset of allAssets) {
      assert.ok(asset.src.startsWith("/images/"), `${template.slug}: ${asset.src}`);
      assert.equal(/^https?:\/\//i.test(asset.src), false, asset.src);
      const filePath = path.join(process.cwd(), "public", asset.src);
      assert.ok(existsSync(filePath), `Falta asset ${asset.src}`);
      assert.ok(asset.width > 0 && asset.height > 0);
    }
  }

  const centroAssets = JSON.stringify(centroEsteticaTemplate.assets);
  assert.equal(/unsplash/i.test(centroAssets), false);
  for (const asset of [
    centroEsteticaTemplate.assets.logo,
    centroEsteticaTemplate.assets.hero,
    centroEsteticaTemplate.assets.og,
    ...centroEsteticaTemplate.assets.gallery,
    ...centroEsteticaTemplate.assets.philosophy,
    ...centroEsteticaTemplate.assets.location,
  ]) {
    assert.ok(asset.src.startsWith("/images/estetica/"), asset.src);
  }
  const centroDir = path.join(process.cwd(), "public", "images", "estetica");
  const centroFiles = readdirSync(centroDir);
  assert.ok(centroFiles.some((file) => file.endsWith(".svg")), "faltan SVG propios");
  assert.ok(centroFiles.some((file) => file.endsWith(".webp")), "faltan WebP propios");
  const centroCopy = JSON.stringify({
    es: readCatalogPath(es, "templates.centro-estetica"),
    en: readCatalogPath(en, "templates.centro-estetica"),
  });
  assert.equal(/unsplash/i.test(centroCopy), false);
});

test("plantillas: copy ES/EN completa y coherente con los alt de cada manifest", () => {
  for (const template of listTemplates()) {
    for (const [locale, catalog] of [
      ["es", es],
      ["en", en],
    ] as const) {
      const namespaceRoot = `templates.${template.slug}`;
      const copy = readCatalogPath(catalog, namespaceRoot);
      assert.ok(isRecord(copy), `Falta ${namespaceRoot} en ${locale}`);
      for (const key of requiredCopyKeys) {
        const value = readCatalogPath(copy, key);
        assert.equal(
          typeof value,
          "string",
          `Falta ${namespaceRoot}.${key} en ${locale}`,
        );
        assert.ok((value as string).trim().length > 0);
      }
      for (const image of template.assets.gallery) {
        const alt = readCatalogPath(copy, `gallery.images.${image.altKey}`);
        assert.equal(typeof alt, "string", `${template.slug} gallery alt ${image.altKey} (${locale})`);
      }
      for (const image of template.assets.philosophy) {
        const alt = readCatalogPath(copy, `philosophy.images.${image.altKey}`);
        assert.equal(typeof alt, "string", `${template.slug} philosophy alt ${image.altKey} (${locale})`);
      }
      for (const image of template.assets.location) {
        const alt = readCatalogPath(copy, `location.images.${image.altKey}`);
        assert.equal(typeof alt, "string", `${template.slug} location alt ${image.altKey} (${locale})`);
      }
      if (template.assets.credit) {
        const credit = readCatalogPath(copy, template.assets.credit.labelKey);
        assert.equal(typeof credit, "string");
      }
      const metaTitle = readCatalogPath(copy, "meta.titleWithCity");
      assert.match(metaTitle as string, /\{name\}/);
      assert.match(metaTitle as string, /\{city\}/);
    }
  }
});

test("plantillas: los textos ES de Norte se preservan para E2E/SEO", () => {
  const norteEs = readCatalogPath(es, "templates.norte-barberia");
  assert.equal(readCatalogPath(norteEs, "hero.titleLine1"), "Corte clásico.");
  assert.equal(readCatalogPath(norteEs, "hero.titleAccent"), "Actitud urbana.");
  assert.equal(readCatalogPath(norteEs, "services.title"), "Servicios y precios");
  assert.equal(readCatalogPath(norteEs, "section"), undefined);
  assert.equal(readCatalogPath(norteEs, "location.openMaps"), "Ver en Google Maps →");
  const centroEs = readCatalogPath(es, "templates.centro-estetica");
  assert.equal(readCatalogPath(centroEs, "hero.eyebrow"), "Centro de estética");
  assert.equal(readCatalogPath(centroEs, "services.title"), "Servicios y precios");
});

test("plantillas: validación rechaza manifests inválidos sin tocar dominio", () => {
  const clone = (): TemplateDefinition => structuredClone(centroEsteticaTemplate);

  const badSlug = clone();
  badSlug.slug = "Centro Estética";
  assert.ok(validateTemplateDefinition(badSlug).some((error) => error.includes("slug")));

  const extraToken = clone();
  (extraToken.theme as unknown as Record<string, string>).onPrimary = "#ffffff";
  assert.ok(validateTemplateDefinition(extraToken).some((error) => error.includes("no permitido")));

  const badColor = clone();
  badColor.theme.primary = "teal";
  assert.ok(validateTemplateDefinition(badColor).some((error) => error.includes("hexadecimal")));

  const missingLocale = clone();
  missingLocale.locales = ["es"];
  assert.ok(validateTemplateDefinition(missingLocale).some((error) => error.includes("en")));

  const badSeo = clone();
  (badSeo as unknown as { seoType: string }).seoType = "Dentist";
  assert.ok(validateTemplateDefinition(badSeo).some((error) => error.includes("seoType")));

  const badFeature = clone();
  (badFeature as unknown as { features: string[] }).features = ["payments"];
  assert.ok(validateTemplateDefinition(badFeature).some((error) => error.includes("feature")));

  const remoteAsset = clone();
  remoteAsset.assets.hero = {
    ...remoteAsset.assets.hero,
    src: "https://images.unsplash.com/photo.jpg",
  };
  assert.ok(validateTemplateDefinition(remoteAsset).some((error) => error.includes("assets.hero.src")));

  const emptyGallery = clone();
  emptyGallery.assets.gallery = [];
  assert.ok(validateTemplateDefinition(emptyGallery).some((error) => error.includes("assets.gallery")));

  const badAlt = clone();
  badAlt.assets.gallery[0].altKey = "";
  assert.ok(validateTemplateDefinition(badAlt).some((error) => error.includes("altKey")));
});

test("plantillas: resolución env → BusinessSettings.templateSlug → fallback con log", () => {
  const noop = () => {};

  const fromEnv = resolveTemplateSlug({
    envSlug: "centro-estetica",
    settingSlug: "norte-barberia",
    warn: noop,
  });
  assert.equal(fromEnv.slug, "centro-estetica");
  assert.equal(fromEnv.source, "env");
  assert.equal(fromEnv.template, centroEsteticaTemplate);
  assert.deepEqual(fromEnv.warnings, []);

  const trimmedEnv = resolveTemplateSlug({
    envSlug: "  centro-estetica  ",
    settingSlug: "norte-barberia",
    warn: noop,
  });
  assert.equal(trimmedEnv.slug, "centro-estetica");
  assert.equal(trimmedEnv.source, "env");

  const fromSettings = resolveTemplateSlug({
    envSlug: "",
    settingSlug: "centro-estetica",
    warn: noop,
  });
  assert.equal(fromSettings.slug, "centro-estetica");
  assert.equal(fromSettings.source, "settings");
  assert.deepEqual(fromSettings.warnings, []);

  const envUnknownWarnings: string[] = [];
  const envUnknown = resolveTemplateSlug({
    envSlug: "plantilla-inexistente",
    settingSlug: "centro-estetica",
    warn: (message) => envUnknownWarnings.push(message),
  });
  assert.equal(envUnknown.slug, "centro-estetica");
  assert.equal(envUnknown.source, "settings");
  assert.equal(envUnknownWarnings.length, 1);
  assert.match(envUnknownWarnings[0], /TEMPLATE_SLUG/);
  assert.match(envUnknownWarnings[0], /no registrada/);

  const envInvalidWarnings: string[] = [];
  const envInvalid = resolveTemplateSlug({
    envSlug: "Centro Estética",
    settingSlug: null,
    warn: (message) => envInvalidWarnings.push(message),
  });
  assert.equal(envInvalid.slug, "norte-barberia");
  assert.equal(envInvalid.source, "default");
  assert.equal(envInvalidWarnings.length, 1);
  assert.match(envInvalidWarnings[0], /formato no válido/);

  const settingsUnknownWarnings: string[] = [];
  const settingsUnknown = resolveTemplateSlug({
    envSlug: null,
    settingSlug: "otra-plantilla",
    warn: (message) => settingsUnknownWarnings.push(message),
  });
  assert.equal(settingsUnknown.slug, "norte-barberia");
  assert.equal(settingsUnknown.source, "default");
  assert.equal(settingsUnknownWarnings.length, 1);
  assert.match(settingsUnknownWarnings[0], /BusinessSettings\.templateSlug/);

  const fallback = resolveTemplateSlug({ warn: noop });
  assert.equal(fallback.slug, "norte-barberia");
  assert.equal(fallback.source, "default");
  assert.equal(fallback.template, norteBarberiaTemplate);
  assert.deepEqual(fallback.warnings, []);
});

test("plantillas: getActiveTemplate selecciona TEMPLATE_SLUG en servidor aunque no haya BD", async () => {
  const previousSlug = process.env.TEMPLATE_SLUG;
  const previousDb = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  process.env.TEMPLATE_SLUG = "centro-estetica";
  try {
    const template = await getActiveTemplate();
    assert.equal(template.slug, "centro-estetica");
  } finally {
    if (previousSlug === undefined) delete process.env.TEMPLATE_SLUG;
    else process.env.TEMPLATE_SLUG = previousSlug;
    if (previousDb === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousDb;
  }
});

test("plantillas: sin acoplamiento al dominio ni a acciones de negocio", () => {
  const templateFiles = collectFiles(path.join(process.cwd(), "src", "templates"), ".ts");
  assert.ok(templateFiles.length >= 5);
  for (const file of templateFiles) {
    const source = readFileSync(file, "utf8");
    assert.equal(
      /from\s+["'][^"']*domain[^"']*["']/.test(source),
      false,
      `Dependencia de dominio en ${path.relative(process.cwd(), file)}`,
    );
    assert.equal(
      /from\s+["'][^"']*prisma[^"']*["']/.test(source),
      false,
      `Dependencia directa de Prisma en ${path.relative(process.cwd(), file)}`,
    );
    assert.equal(
      /["']use server["']|from\s+["'][^"']*\.actions["']/.test(source),
      false,
      `Acción de servidor en ${path.relative(process.cwd(), file)}`,
    );
  }
  for (const template of listTemplates()) {
    const manifestSource = readFileSync(
      path.join(process.cwd(), "src", "templates", template.slug, "manifest.ts"),
      "utf8",
    );
    assert.equal(/priceCents|occupancy|availability/i.test(manifestSource), false);
  }
});

test("plantillas: tokens de tema generan variables CSS con contraste legible", () => {
  for (const template of listTemplates()) {
    const style = templateThemeStyle(template);
    assert.equal(style["--tpl-primary"], template.theme.primary);
    assert.equal(style["--tpl-background"], template.theme.background);
    assert.equal(style["--tpl-font"], template.theme.font);
    assert.equal(
      ["#0b0b0c", "#ffffff"].includes(style["--tpl-on-primary"]),
      true,
    );
    assert.ok(
      contrastRatio(template.theme.primary, style["--tpl-on-primary"]) >= 4.5,
      `${template.slug}: contraste sobre primary`,
    );
    assert.ok(
      contrastRatio(template.theme.accent, style["--tpl-on-accent"]) >= 4.5,
      `${template.slug}: contraste sobre accent`,
    );
    assert.ok(
      contrastRatio(template.theme.text, template.theme.background) >= 4.5,
      `${template.slug}: contraste texto/fondo`,
    );
    assert.ok(
      contrastRatio(template.theme.muted, template.theme.background) >= 4.5,
      `${template.slug}: contraste muted/fondo`,
    );
  }
});

test("plantillas: CSS global define tokens de plantilla y fuentes locales", () => {
  const css = readFileSync(
    path.join(process.cwd(), "src", "app", "globals.css"),
    "utf8",
  );
  for (const token of TEMPLATE_THEME_TOKEN_KEYS) {
    if (token === "font") continue;
    assert.ok(css.includes(`--tpl-${token}`), `Falta --tpl-${token} en globals.css`);
  }
  assert.ok(css.includes(".tpl-page"));
  assert.ok(css.includes('[data-layout="editorial"] .tpl-display'));
  assert.ok(existsSync(path.join(process.cwd(), "public", "fonts", "manrope-latin.woff2")));
  assert.ok(existsSync(path.join(process.cwd(), "public", "fonts", "bebas-neue-latin.woff2")));
});
