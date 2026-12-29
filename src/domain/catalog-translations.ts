import { BookingError } from "./booking-error";

export const CATALOG_LOCALES = ["es", "en"] as const;
export type CatalogLocale = (typeof CATALOG_LOCALES)[number];

export interface CatalogTranslationEntry {
  name?: string;
  description?: string;
}

export type CatalogTranslations = Partial<Record<CatalogLocale, CatalogTranslationEntry>>;

function cleanText(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, max);
}

/** Normaliza y valida el JSON `translations` de catálogo (solo es/en). */
export function normalizeCatalogTranslations(value: unknown): CatalogTranslations {
  if (value === undefined || value === null) return {};
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new BookingError("Las traducciones del catálogo no son válidas.", "invalid");
  }
  const result: CatalogTranslations = {};
  for (const locale of CATALOG_LOCALES) {
    const raw = (value as Record<string, unknown>)[locale];
    if (raw === undefined || raw === null) continue;
    if (typeof raw !== "object" || Array.isArray(raw)) {
      throw new BookingError(
        `La traducción «${locale}» del catálogo no es válida.`,
        "invalid",
      );
    }
    const entry = raw as Record<string, unknown>;
    const name = cleanText(entry.name, 160);
    const description = cleanText(entry.description, 2000);
    if (name || description) {
      result[locale] = {
        ...(name ? { name } : {}),
        ...(description ? { description } : {}),
      };
    }
  }
  return result;
}

/** Devuelve el texto localizado con fallback al campo base (español). */
export function catalogText(
  base: string | null | undefined,
  translations: unknown,
  locale: string | null | undefined,
  field: "name" | "description",
): string | null {
  const normalizedLocale: CatalogLocale = locale?.toLowerCase().startsWith("en")
    ? "en"
    : "es";
  let parsed: unknown = translations;
  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      parsed = null;
    }
  }
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    const entry = (parsed as Record<string, unknown>)[normalizedLocale];
    if (entry && typeof entry === "object" && !Array.isArray(entry)) {
      const value = (entry as Record<string, unknown>)[field];
      if (typeof value === "string" && value.trim()) return value.trim();
    }
  }
  const fallback = base?.trim();
  return fallback || null;
}

/** Construye el objeto de traducciones desde campos planos de formulario. */
export function translationsFromFields(fields: {
  esName?: string | null;
  esDescription?: string | null;
  enName?: string | null;
  enDescription?: string | null;
}): CatalogTranslations {
  const esName = cleanText(fields.esName, 160);
  const esDescription = cleanText(fields.esDescription, 2000);
  const enName = cleanText(fields.enName, 160);
  const enDescription = cleanText(fields.enDescription, 2000);
  const result: CatalogTranslations = {};
  if (esName || esDescription) {
    result.es = { ...(esName ? { name: esName } : {}), ...(esDescription ? { description: esDescription } : {}) };
  }
  if (enName || enDescription) {
    result.en = { ...(enName ? { name: enName } : {}), ...(enDescription ? { description: enDescription } : {}) };
  }
  return result;
}
