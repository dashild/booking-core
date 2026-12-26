import en from "../messages/en.json";
import es from "../messages/es.json";

import { defaultLocale, type AppLocale } from "./config";

export type AppMessages = typeof es;

/**
 * `en` se tipa contra la forma de `es`: si falta o sobra un namespace/acción
 * en inglés, TypeScript lo detecta (además de la prueba de paridad).
 */
export const messagesByLocale: Record<AppLocale, AppMessages> = {
  es,
  en,
};

export function getMessagesForLocale(locale: AppLocale): AppMessages {
  return messagesByLocale[locale] ?? messagesByLocale[defaultLocale];
}
