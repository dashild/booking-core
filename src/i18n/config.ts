/**
 * Base de internacionalización de Booking Core.
 *
 * El idioma de interfaz (`AppLocale`) es independiente del formato regional
 * del negocio (`BusinessSettings.locale`, `timezone` y `currency`), que se
 * sigue usando únicamente con `Intl` para precio, fechas y horas.
 */
export const locales = ["es", "en"] as const;

export type AppLocale = (typeof locales)[number];

export const defaultLocale: AppLocale = "es";

export const LOCALE_COOKIE = "NEXT_LOCALE";
export const LOCALE_COOKIE_ALIASES = [LOCALE_COOKIE, "locale"] as const;
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export const localeLabels: Record<AppLocale, string> = {
  es: "Español",
  en: "English",
};

export function isAppLocale(value: unknown): value is AppLocale {
  return value === "es" || value === "en";
}

/**
 * Devuelve el locale soportado que corresponde a una etiqueta BCP 47 o un
 * valor simple (`es-ES`, `es_ES`, `en-US`, `ES`…), o `null` si no se soporta.
 */
export function matchLocale(value: unknown): AppLocale | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().toLowerCase();
  if (!trimmed) return null;
  const primary = trimmed.split(/[-_]/)[0];
  return isAppLocale(primary) ? primary : null;
}

export function normalizeLocale(
  value: unknown,
  fallback: AppLocale = defaultLocale,
): AppLocale {
  return matchLocale(value) ?? fallback;
}

/**
 * Interpreta `Accept-Language` respetando pesos `q` y devuelve el primer
 * idioma soportado. Un idioma no soportado se ignora y se prueba el siguiente.
 */
export function matchAcceptLanguage(header: string | null | undefined): AppLocale | null {
  if (!header) return null;
  const candidates = header
    .split(",")
    .map((part, index) => {
      const [rawTag, ...params] = part.trim().split(";");
      let quality = 1;
      for (const param of params) {
        const [rawName, rawValue] = param.trim().split("=");
        if (rawName?.trim().toLowerCase() === "q") {
          const parsed = Number.parseFloat(rawValue ?? "");
          if (Number.isFinite(parsed)) quality = parsed;
        }
      }
      return { tag: rawTag?.trim() ?? "", quality, index };
    })
    .filter((candidate) => candidate.tag.length > 0 && candidate.quality > 0)
    .sort((left, right) => right.quality - left.quality || left.index - right.index);

  for (const candidate of candidates) {
    const matched = matchLocale(candidate.tag);
    if (matched) return matched;
  }
  return null;
}

export interface LocaleResolutionInput {
  /** Cookie explícita del usuario (`NEXT_LOCALE` o alias `locale`). */
  cookieLocale?: string | null;
  /** Idioma regional configurado en el negocio, usado como respaldo. */
  businessLocale?: string | null;
  /** Cabecera HTTP `Accept-Language`. */
  acceptLanguage?: string | null;
}

/**
 * Resolución del locale de petición web:
 * cookie de usuario → locale del negocio → Accept-Language → `es`.
 *
 * Priorizar la cookie mantiene el selector de idioma del usuario por encima
 * del idioma regional del negocio. El locale del negocio solo actúa como
 * respaldo cuando el visitante todavía no ha elegido idioma.
 */
export function resolveAppLocale(input: LocaleResolutionInput = {}): AppLocale {
  return (
    matchLocale(input.cookieLocale) ??
    matchLocale(input.businessLocale) ??
    matchAcceptLanguage(input.acceptLanguage) ??
    defaultLocale
  );
}

/**
 * Precedencia para superficie de usuario (panel Dashild, cuenta o emails):
 * preferencia persistida del usuario → petición/negocio → `es`.
 * Centraliza la normalización para no guardar `es-ES` donde se espera `es`.
 */
export function resolveUserLocale(
  userLocale: unknown,
  fallbackLocale: unknown = null,
): AppLocale {
  return matchLocale(userLocale) ?? matchLocale(fallbackLocale) ?? defaultLocale;
}
