import en from "../messages/en.json";
import es from "../messages/es.json";

import { matchLocale } from "./config";

type DomainMessages = Record<string, string>;

const esDomain = es.errors.domain as DomainMessages;
const enDomain = en.errors.domain as DomainMessages;

const keyBySpanishMessage = new Map<string, string>();
for (const [key, value] of Object.entries(esDomain)) {
  keyBySpanishMessage.set(value, key);
}

const englishMessages = new Set(Object.values(enDomain));

/**
 * Traduce un mensaje de dominio/acción ya resuelto en español al inglés.
 *
 * - `es` devuelve siempre el mensaje original (preserva literales y tests ES).
 * - `en` busca el texto exacto en `errors.domain` y devuelve su equivalente EN.
 * - Si no hay clave (mensaje dinámico, desconocido o ya en inglés) devuelve el
 *   mensaje original como fallback, nunca una clave cruda.
 */
export function translateDomainMessage(
  locale: unknown,
  message: string,
): string {
  if (typeof message !== "string" || message.length === 0) return message;
  const target = matchLocale(locale);
  if (target !== "en") return message;
  if (englishMessages.has(message)) return message;

  const key =
    keyBySpanishMessage.get(message) ??
    keyBySpanishMessage.get(message.trim());
  if (!key) return message;
  return enDomain[key] ?? message;
}
