import { cookies, headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";

import { prisma } from "../lib/prisma";
import {
  LOCALE_COOKIE_ALIASES,
  matchLocale,
  resolveAppLocale,
  type AppLocale,
} from "./config";
import { getMessagesForLocale } from "./messages";

async function readBusinessLocaleFallback(): Promise<string | null> {
  try {
    const settings = await prisma.businessSettings.findUnique({
      where: { id: 1 },
      select: { locale: true },
    });
    return settings?.locale ?? null;
  } catch {
    // Un fallo de BD no debe impedir renderizar el layout o una página de error.
    return null;
  }
}

async function resolveRequestLocale(explicitLocale?: string): Promise<AppLocale> {
  const explicit = matchLocale(explicitLocale);
  if (explicit) return explicit;

  const cookieStore = await cookies();
  let cookieLocale: string | null = null;
  for (const name of LOCALE_COOKIE_ALIASES) {
    const value = cookieStore.get(name)?.value;
    if (typeof value === "string" && matchLocale(value)) {
      cookieLocale = value;
      break;
    }
  }

  // Si hay cookie explícita no hace falta consultar la BD ni cabeceras.
  if (matchLocale(cookieLocale)) {
    return resolveAppLocale({ cookieLocale });
  }

  const businessLocale = await readBusinessLocaleFallback();
  const requestHeaders = await headers();
  return resolveAppLocale({
    cookieLocale,
    businessLocale,
    acceptLanguage: requestHeaders.get("accept-language"),
  });
}

export default getRequestConfig(async ({ locale }) => {
  const resolved = await resolveRequestLocale(typeof locale === "string" ? locale : undefined);
  return {
    locale: resolved,
    messages: getMessagesForLocale(resolved),
    // El formato regional (moneda/fechas) lo controla BusinessSettings.locale,
    // no el idioma de interfaz; por eso no fijamos timeZone aquí.
  };
});
