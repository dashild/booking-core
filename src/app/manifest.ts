import type { MetadataRoute } from "next";

import { buildTemplateManifest } from "../lib/template-manifest";
import { matchLocale } from "../i18n/config";
import { getActiveTemplate } from "../templates/registry";
import en from "../messages/en.json";
import es from "../messages/es.json";

export const dynamic = "force-dynamic";

interface ManifestSettings {
  name: string | null;
  shortDescription: string | null;
  locale: string | null;
}

interface TemplateMetaCopy {
  siteName?: string;
  defaultDescription?: string;
}

async function readManifestSettings(): Promise<ManifestSettings | null> {
  try {
    const { prisma } = await import("../lib/prisma");
    const settings = await prisma.businessSettings.findUnique({
      where: { id: 1 },
      select: { name: true, shortDescription: true, locale: true },
    });
    if (!settings) return null;
    return {
      name: settings.name?.trim() || null,
      shortDescription: settings.shortDescription?.trim() || null,
      locale: settings.locale?.trim() || null,
    };
  } catch {
    // Sin BD disponible el manifest sigue usando plantilla activa + fallback.
    return null;
  }
}

function templateMetaCopy(
  templateSlug: string,
  locale: "es" | "en",
): TemplateMetaCopy {
  const catalog = locale === "en" ? en : es;
  const templates = catalog.templates as Record<
    string,
    { meta?: TemplateMetaCopy } | undefined
  >;
  return templates[templateSlug]?.meta ?? {};
}

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const [template, settings] = await Promise.all([
    getActiveTemplate(),
    readManifestSettings(),
  ]);
  const locale = matchLocale(settings?.locale) ?? "es";
  return buildTemplateManifest({
    template,
    copy: templateMetaCopy(template.slug, locale),
    businessName: settings?.name,
    businessDescription: settings?.shortDescription,
    locale,
  });
}
