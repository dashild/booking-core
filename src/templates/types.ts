/**
 * Contrato de plantilla de BookingCore (ADR-003, BC-TPL-01).
 *
 * Una plantilla describe composición pública, tema permitido, assets base,
 * tipo SEO y copy por defecto. Nunca contiene reglas de negocio, validaciones
 * críticas, precios, ocupación ni Server Actions.
 */

export const TEMPLATE_LOCALES = ["es", "en"] as const;
export type TemplateLocale = (typeof TEMPLATE_LOCALES)[number];

/** Únicos tokens de tema editables/permitidos en el manifest de plantilla. */
export const TEMPLATE_THEME_TOKEN_KEYS = [
  "primary",
  "accent",
  "background",
  "surface",
  "text",
  "muted",
  "font",
  "danger",
  "success",
  "warning",
  "info",
] as const;
export type TemplateThemeTokenKey = (typeof TEMPLATE_THEME_TOKEN_KEYS)[number];

export interface TemplateTheme {
  primary: string;
  accent: string;
  background: string;
  surface: string;
  text: string;
  muted: string;
  /** Familia tipográfica base (debe ser una fuente local ya servida por el tema). */
  font: string;
  /**
   * Colores semánticos de estado (hex `#rrggbb`). Se usan como texto/borde
   * sobre `background`, `surface`, `card` y fondos derivados; los tokens
   * `--tpl-*-bg` / `--tpl-*-border` se derivan en `globals.css`.
   */
  danger: string;
  success: string;
  warning: string;
  info: string;
}

export const TEMPLATE_PUBLIC_LAYOUTS = ["classic", "editorial"] as const;
export type TemplatePublicLayout = (typeof TEMPLATE_PUBLIC_LAYOUTS)[number];

export const TEMPLATE_HERO_VARIANTS = ["full-bleed", "split"] as const;
export type TemplateHeroVariant = (typeof TEMPLATE_HERO_VARIANTS)[number];

export const TEMPLATE_GALLERY_VARIANTS = ["grid", "collage"] as const;
export type TemplateGalleryVariant = (typeof TEMPLATE_GALLERY_VARIANTS)[number];

export const TEMPLATE_SEO_TYPES = ["HairSalon", "BeautySalon"] as const;
export type TemplateSeoType = (typeof TEMPLATE_SEO_TYPES)[number];

export const TEMPLATE_FEATURES = [
  "sharedResources",
  "groupSessions",
] as const;
export type TemplateFeature = (typeof TEMPLATE_FEATURES)[number];

/** Recurso visual propio o licenciado incluido en la plantilla. */
export interface TemplateImageAsset {
  src: string;
  width: number;
  height: number;
}

/** Imagen con texto alternativo localizado (`copyNamespace` + `altKey`). */
export interface TemplateAltImageAsset extends TemplateImageAsset {
  altKey: string;
}

export interface TemplateHeroAsset extends TemplateImageAsset {
  srcSet?: string;
  sizes?: string;
  type?: string;
}

export interface TemplateAssetCredit {
  href: string;
  /** Clave relativa al `copyNamespace` de la plantilla. */
  labelKey: string;
}

export interface TemplateAssets {
  logo: TemplateImageAsset;
  hero: TemplateHeroAsset;
  gallery: TemplateAltImageAsset[];
  og: TemplateImageAsset;
  philosophy: TemplateAltImageAsset[];
  location: TemplateAltImageAsset[];
  credit?: TemplateAssetCredit;
}

export type TemplateDefinition = {
  slug: string;
  version: string;
  locales: readonly TemplateLocale[];
  theme: TemplateTheme;
  publicLayout: TemplatePublicLayout;
  heroVariant: TemplateHeroVariant;
  galleryVariant: TemplateGalleryVariant;
  assets: TemplateAssets;
  seoType: TemplateSeoType;
  /** Clave del seed demo asociado (sin acoplar la plantilla al dominio). */
  seedKey: string;
  features: readonly TemplateFeature[];
  /** Namespace `next-intl` con el copy por defecto de la plantilla. */
  copyNamespace: string;
};
