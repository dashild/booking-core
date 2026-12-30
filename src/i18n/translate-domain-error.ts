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
  if (key) return enDomain[key] ?? message;
  return translateDynamicMessage(message.trim());
}

/**
 * Patrones dinámicos frecuentes de los flujos públicos/cliente cuyo texto
 * exacto varía con un campo, una etiqueta o un contador. Conservan el valor
 * interpolado y nunca inventan contenido: si el patrón no casa, se devuelve
 * el mensaje original.
 */
const BENEFICIARY_LABELS: Record<string, string> = {
  nombre: "first name",
  apellido: "last name",
  apellidos: "last name",
  correo: "email address",
  "correo electrónico": "email address",
  teléfono: "phone number",
  telefono: "phone number",
};

function translateDynamicMessage(message: string): string {
  let match = /^Indica el (.+) del beneficiario\.$/.exec(message);
  if (match) {
    const label = BENEFICIARY_LABELS[match[1]!.toLowerCase()];
    return label ? `Enter the beneficiary ${label}.` : message;
  }
  match = /^El (.+) del beneficiario no puede superar (\d+) caracteres\.$/.exec(message);
  if (match) {
    const label = BENEFICIARY_LABELS[match[1]!.toLowerCase()];
    return label
      ? `The beneficiary ${label} cannot exceed ${match[2]} characters.`
      : message;
  }
  match = /^No quedan plazas suficientes \((\d+) disponibles\)\.$/.exec(message);
  if (match) return `Not enough places remain (${match[1]} available).`;
  match = /^Permiso desconocido: (.+)\.$/.exec(message);
  if (match) return `Unknown permission: ${match[1]}.`;
  match = /^(.+): fecha no válida\.$/.exec(message);
  if (match) return `${match[1]}: invalid date.`;
  match = /^(.+): hora no válida\.$/.exec(message);
  if (match) return `${match[1]}: invalid time.`;
  match = /^(.+) no es válido\.$/.exec(message);
  if (match) return `${match[1]} is not valid.`;
  match = /^(.+) no es válida\.$/.exec(message);
  if (match) return `${match[1]} is not valid.`;
  return message;
}
