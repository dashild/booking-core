import type { LocalizedText } from "@dashild/core";

import enMessages from "../../messages/en.json";
import esMessages from "../../messages/es.json";

type Catalog = Record<string, unknown>;

function lookup(catalog: Catalog, path: string): string {
  let current: unknown = catalog;
  for (const segment of path.split(".")) {
    if (!current || typeof current !== "object") break;
    current = (current as Record<string, unknown>)[segment];
  }
  return typeof current === "string" ? current : path;
}

function interpolate(
  template: string,
  params?: Record<string, string | number>,
): string {
  if (!params) return template;
  return template.replace(/\{([A-Za-z0-9_]+)\}/g, (match, key: string) =>
    key in params ? String(params[key]) : match,
  );
}

/** Texto localizado ES/EN para las definiciones declarativas de Dashild. */
export function dashboardMessage(
  locale: string | undefined,
  path: string,
  params?: Record<string, string | number>,
): string {
  const catalog = locale === "en" ? (enMessages as Catalog) : (esMessages as Catalog);
  return interpolate(lookup(catalog, `dashboard.${path}`), params);
}

/** `LocalizedText` ES/EN a partir de las claves nuevas del namespace dashboard. */
export function dashboardText(path: string): LocalizedText {
  return {
    es: dashboardMessage("es", path),
    en: dashboardMessage("en", path),
  };
}
