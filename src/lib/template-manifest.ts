import type { MetadataRoute } from "next";

import { matchLocale } from "../i18n/config";
import type { TemplateDefinition } from "../templates/types";

export interface TemplateManifestCopy {
  siteName?: string | null;
  defaultDescription?: string | null;
}

export interface TemplateManifestInput {
  template: TemplateDefinition;
  copy?: TemplateManifestCopy | null;
  businessName?: string | null;
  businessDescription?: string | null;
  locale?: string | null;
}

/** Nombre corto PWA: primera palabra significativa del nombre visible. */
export function manifestShortName(name: string, fallback = "Booking Core"): string {
  const trimmed = name.trim();
  if (!trimmed) return fallback;
  const [first] = trimmed.split(/\s+/);
  return first || fallback;
}

/**
 * Construye el manifest PWA a partir de la plantilla activa y, si existe, de
 * la identidad del negocio. Los colores y el fallback de marca salen siempre
 * del manifest de la plantilla para no acoplar el manifest a Norte Barbería.
 */
export function buildTemplateManifest(
  input: TemplateManifestInput,
): MetadataRoute.Manifest {
  const { template } = input;
  const fallbackName =
    input.copy?.siteName?.trim() || template.slug;
  const name = input.businessName?.trim() || fallbackName;
  const description =
    input.businessDescription?.trim() ||
    input.copy?.defaultDescription?.trim() ||
    "";
  const shortName = manifestShortName(name, fallbackName);
  const lang = matchLocale(input.locale) ?? matchLocale(template.locales[0]) ?? "es";

  return {
    name,
    short_name: shortName,
    description,
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: template.theme.background,
    theme_color: template.theme.background,
    lang,
    icons: [
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
