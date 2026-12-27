import { cache } from "react";

import { contrastRatio, readableOnColor } from "../lib/template";
import {
  TEMPLATE_FEATURES,
  TEMPLATE_GALLERY_VARIANTS,
  TEMPLATE_HERO_VARIANTS,
  TEMPLATE_LOCALES,
  TEMPLATE_PUBLIC_LAYOUTS,
  TEMPLATE_SEO_TYPES,
  TEMPLATE_THEME_TOKEN_KEYS,
  type TemplateDefinition,
} from "./types";
import { norteBarberiaTemplate } from "./norte-barberia";
import { centroEsteticaTemplate } from "./centro-estetica";

export const DEFAULT_TEMPLATE_SLUG = "norte-barberia";
export const TEMPLATE_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const TEMPLATE_VERSION_PATTERN = /^\d+\.\d+\.\d+$/;
const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const FONT_PATTERN = /^[A-Za-z0-9 ,"'-]+$/;
const LOCAL_ASSET_PATTERN = /^\/(?!\/)[^\s"']+$/;

const REGISTERED_TEMPLATES: readonly TemplateDefinition[] = [
  norteBarberiaTemplate,
  centroEsteticaTemplate,
];

export function isValidTemplateSlug(value: unknown): value is string {
  return typeof value === "string" && TEMPLATE_SLUG_PATTERN.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

function validateImage(
  image: unknown,
  label: string,
  errors: string[],
  options: { requireAltKey: boolean; requireLocal: boolean },
) {
  if (!isRecord(image)) {
    errors.push(`${label} debe ser un objeto de imagen`);
    return;
  }
  if (!isNonEmptyString(image.src)) {
    errors.push(`${label}.src es obligatorio`);
  } else if (options.requireLocal && !LOCAL_ASSET_PATTERN.test(image.src)) {
    errors.push(`${label}.src debe ser una ruta local que empiece por /`);
  }
  if (!isPositiveInteger(image.width)) {
    errors.push(`${label}.width debe ser un entero positivo`);
  }
  if (!isPositiveInteger(image.height)) {
    errors.push(`${label}.height debe ser un entero positivo`);
  }
  if (options.requireAltKey && !isNonEmptyString(image.altKey)) {
    errors.push(`${label}.altKey es obligatorio`);
  }
}

function validateTheme(theme: unknown, errors: string[]) {
  if (!isRecord(theme)) {
    errors.push("theme debe ser un objeto");
    return;
  }
  const allowed = new Set<string>(TEMPLATE_THEME_TOKEN_KEYS);
  for (const key of Object.keys(theme)) {
    if (!allowed.has(key)) {
      errors.push(`theme contiene un token no permitido: ${key}`);
    }
  }
  for (const key of TEMPLATE_THEME_TOKEN_KEYS) {
    const value = theme[key];
    if (!isNonEmptyString(value)) {
      errors.push(`theme.${key} es obligatorio`);
      continue;
    }
    if (key !== "font" && !COLOR_PATTERN.test(value)) {
      errors.push(`theme.${key} debe ser un color hexadecimal #rrggbb`);
    }
  }
  if (isNonEmptyString(theme.font) && !FONT_PATTERN.test(theme.font)) {
    errors.push("theme.font contiene caracteres no permitidos");
  }
  validateThemeContrast(theme, errors);
}

function validateThemeContrast(
  theme: Record<string, unknown>,
  errors: string[],
) {
  const colorKeys = TEMPLATE_THEME_TOKEN_KEYS.filter((key) => key !== "font");
  if (
    !colorKeys.every(
      (key) => typeof theme[key] === "string" && COLOR_PATTERN.test(theme[key]),
    )
  ) {
    return;
  }
  const color = (key: string) => theme[key] as string;
  const checks: Array<[string, string, number]> = [
    ["text", "background", 4.5],
    ["text", "surface", 4.5],
    ["muted", "background", 4.5],
    ["muted", "surface", 4.5],
    ["primary", "background", 4.5],
    ["primary", "surface", 4.5],
    ["accent", "background", 4.5],
    ["accent", "surface", 4.5],
    ["danger", "background", 4.5],
    ["danger", "surface", 4.5],
    ["success", "background", 4.5],
    ["success", "surface", 4.5],
    ["warning", "background", 4.5],
    ["warning", "surface", 4.5],
    ["info", "background", 4.5],
    ["info", "surface", 4.5],
  ];
  for (const [foreground, background, minimum] of checks) {
    if (contrastRatio(color(foreground), color(background)) < minimum) {
      errors.push(
        `theme.${foreground} sobre theme.${background} no alcanza contraste AA ${minimum}:1`,
      );
    }
  }
  for (const key of ["primary", "accent"] as const) {
    if (contrastRatio(color(key), readableOnColor(color(key))) < 4.5) {
      errors.push(`theme.on-${key} no alcanza contraste AA 4.5:1 sobre theme.${key}`);
    }
  }
}

/**
 * Valida un manifest de plantilla sin tocar dominio, BD ni filesystem.
 * Devuelve la lista de errores (vacía si es válido).
 */
export function validateTemplateDefinition(input: unknown): string[] {
  const errors: string[] = [];
  if (!isRecord(input)) return ["La definición de plantilla debe ser un objeto"];

  if (!isValidTemplateSlug(input.slug)) {
    errors.push("slug debe cumplir ^[a-z0-9]+(?:-[a-z0-9]+)*$");
  }
  if (typeof input.version !== "string" || !TEMPLATE_VERSION_PATTERN.test(input.version)) {
    errors.push("version debe ser semver (x.y.z)");
  }

  if (!Array.isArray(input.locales) || input.locales.length === 0) {
    errors.push("locales debe ser una lista no vacía");
  } else {
    const seen = new Set<string>();
    for (const locale of input.locales) {
      if (!(TEMPLATE_LOCALES as readonly unknown[]).includes(locale)) {
        errors.push(`locale no soportado: ${String(locale)}`);
      }
      if (seen.has(String(locale))) {
        errors.push(`locale duplicado: ${String(locale)}`);
      }
      seen.add(String(locale));
    }
    for (const locale of TEMPLATE_LOCALES) {
      if (!seen.has(locale)) errors.push(`falta el locale obligatorio: ${locale}`);
    }
  }

  validateTheme(input.theme, errors);

  if (!(TEMPLATE_PUBLIC_LAYOUTS as readonly unknown[]).includes(input.publicLayout)) {
    errors.push("publicLayout no permitido");
  }
  if (!(TEMPLATE_HERO_VARIANTS as readonly unknown[]).includes(input.heroVariant)) {
    errors.push("heroVariant no permitido");
  }
  if (!(TEMPLATE_GALLERY_VARIANTS as readonly unknown[]).includes(input.galleryVariant)) {
    errors.push("galleryVariant no permitido");
  }
  if (!(TEMPLATE_SEO_TYPES as readonly unknown[]).includes(input.seoType)) {
    errors.push("seoType no permitido");
  }
  if (!isValidTemplateSlug(input.seedKey)) {
    errors.push("seedKey debe cumplir el formato de slug");
  }
  if (!Array.isArray(input.features)) {
    errors.push("features debe ser una lista");
  } else {
    for (const feature of input.features) {
      if (!(TEMPLATE_FEATURES as readonly unknown[]).includes(feature)) {
        errors.push(`feature no permitida: ${String(feature)}`);
      }
    }
  }
  if (
    typeof input.copyNamespace !== "string" ||
    (isValidTemplateSlug(input.slug) &&
      input.copyNamespace !== `templates.${input.slug}`)
  ) {
    errors.push("copyNamespace debe ser templates.<slug>");
  }

  if (!isRecord(input.assets)) {
    errors.push("assets debe ser un objeto");
  } else {
    const assets = input.assets;
    validateImage(assets.logo, "assets.logo", errors, {
      requireAltKey: false,
      requireLocal: true,
    });
    validateImage(assets.hero, "assets.hero", errors, {
      requireAltKey: false,
      requireLocal: true,
    });
    validateImage(assets.og, "assets.og", errors, {
      requireAltKey: false,
      requireLocal: true,
    });
    if (!Array.isArray(assets.gallery) || assets.gallery.length === 0) {
      errors.push("assets.gallery debe ser una lista no vacía");
    } else {
      assets.gallery.forEach((image, index) =>
        validateImage(image, `assets.gallery[${index}]`, errors, {
          requireAltKey: true,
          requireLocal: true,
        }),
      );
    }
    for (const group of ["philosophy", "location"] as const) {
      const list = assets[group];
      if (!Array.isArray(list) || list.length === 0) {
        errors.push(`assets.${group} debe ser una lista no vacía`);
      } else {
        list.forEach((image, index) =>
          validateImage(image, `assets.${group}[${index}]`, errors, {
            requireAltKey: true,
            requireLocal: true,
          }),
        );
      }
    }
    if (assets.credit !== undefined) {
      if (!isRecord(assets.credit)) {
        errors.push("assets.credit debe ser un objeto");
      } else {
        if (
          !isNonEmptyString(assets.credit.href) ||
          !(LOCAL_ASSET_PATTERN.test(assets.credit.href) ||
            /^https?:\/\/[^\s]+$/i.test(assets.credit.href))
        ) {
          errors.push("assets.credit.href debe ser una ruta local o URL http(s)");
        }
        if (!isNonEmptyString(assets.credit.labelKey)) {
          errors.push("assets.credit.labelKey es obligatorio");
        }
      }
    }
  }

  return errors;
}

function assertRegistryIsValid(templates: readonly TemplateDefinition[]) {
  const issues: string[] = [];
  const seen = new Set<string>();
  for (const template of templates) {
    for (const error of validateTemplateDefinition(template)) {
      issues.push(`${template.slug}: ${error}`);
    }
    if (seen.has(template.slug)) {
      issues.push(`slug de plantilla duplicado: ${template.slug}`);
    }
    seen.add(template.slug);
  }
  if (!seen.has(DEFAULT_TEMPLATE_SLUG)) {
    issues.push(`falta la plantilla por defecto ${DEFAULT_TEMPLATE_SLUG}`);
  }
  if (issues.length > 0) {
    throw new Error(`Registro de plantillas inválido:\n${issues.join("\n")}`);
  }
}

assertRegistryIsValid(REGISTERED_TEMPLATES);

/** Lista de plantillas registradas (solo lectura), en orden estable. */
export function listTemplates(): readonly TemplateDefinition[] {
  return REGISTERED_TEMPLATES;
}

/** Devuelve la plantilla registrada para `slug` o `null` si no existe. */
export function getTemplate(slug: unknown): TemplateDefinition | null {
  if (typeof slug !== "string") return null;
  return REGISTERED_TEMPLATES.find((template) => template.slug === slug) ?? null;
}

export function getDefaultTemplate(): TemplateDefinition {
  const template = getTemplate(DEFAULT_TEMPLATE_SLUG);
  if (!template) {
    throw new Error(`Plantilla por defecto no registrada: ${DEFAULT_TEMPLATE_SLUG}`);
  }
  return template;
}

export type TemplateSlugSource = "env" | "settings" | "default";

export interface TemplateResolution {
  slug: string;
  template: TemplateDefinition;
  source: TemplateSlugSource;
  warnings: string[];
}

export interface ResolveTemplateSlugInput {
  envSlug?: string | null;
  settingSlug?: string | null;
  /** Canal de aviso; por defecto `console.warn`. */
  warn?: (message: string) => void;
}

/**
 * Selección pura (sin BD): prioridad `TEMPLATE_SLUG` validado contra el
 * registro → `BusinessSettings.templateSlug` → plantilla por defecto.
 * Un valor desconocido se ignora, se avisa y se continúa con el siguiente.
 */
export function resolveTemplateSlug(
  input: ResolveTemplateSlugInput = {},
): TemplateResolution {
  const warnings: string[] = [];
  const warn = input.warn ?? ((message: string) => console.warn(message));
  const emit = (message: string) => {
    warnings.push(message);
    warn(message);
  };

  const tryCandidate = (
    raw: unknown,
    origin: string,
  ): TemplateDefinition | null => {
    if (raw === undefined || raw === null) return null;
    if (typeof raw !== "string") {
      emit(`[templates] ${origin} ignorado: no es texto`);
      return null;
    }
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (!isValidTemplateSlug(trimmed)) {
      emit(
        `[templates] ${origin} ignorado (formato no válido): "${trimmed}". Se usa la siguiente prioridad.`,
      );
      return null;
    }
    const template = getTemplate(trimmed);
    if (!template) {
      emit(
        `[templates] ${origin} ignorado (plantilla no registrada): "${trimmed}". Se usa la siguiente prioridad.`,
      );
      return null;
    }
    return template;
  };

  const fromEnv = tryCandidate(input.envSlug, "TEMPLATE_SLUG");
  if (fromEnv) {
    return { slug: fromEnv.slug, template: fromEnv, source: "env", warnings };
  }

  const fromSettings = tryCandidate(
    input.settingSlug,
    "BusinessSettings.templateSlug",
  );
  if (fromSettings) {
    return {
      slug: fromSettings.slug,
      template: fromSettings,
      source: "settings",
      warnings,
    };
  }

  const fallback = getDefaultTemplate();
  return {
    slug: fallback.slug,
    template: fallback,
    source: "default",
    warnings,
  };
}

async function readSettingsTemplateSlug(): Promise<string | null> {
  try {
    const { prisma } = await import("../lib/prisma");
    const settings = await prisma.businessSettings.findUnique({
      where: { id: 1 },
      select: { templateSlug: true },
    });
    return settings?.templateSlug ?? null;
  } catch {
    // Sin BD disponible la selección por entorno/fallback sigue funcionando.
    return null;
  }
}

const getActiveTemplateCached = cache(async (): Promise<TemplateDefinition> => {
  const settingSlug = await readSettingsTemplateSlug();
  return resolveTemplateSlug({
    envSlug: process.env.TEMPLATE_SLUG,
    settingSlug,
  }).template;
});

/**
 * Plantilla activa en servidor (Server Components / metadata):
 * `TEMPLATE_SLUG` → `BusinessSettings.templateSlug` → `norte-barberia`.
 */
export function getActiveTemplate(): Promise<TemplateDefinition> {
  return getActiveTemplateCached();
}
