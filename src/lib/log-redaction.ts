/**
 * Redacción pura de datos sensibles para logs de servidor (`onRequestError`).
 *
 * No depende de Next ni de variables de entorno. Objetivo: evitar que
 * credenciales, tokens, URLs con contraseña, emails/teléfonos u otros valores
 * largos sospechosos acaben en logs estructurados. Los valores originales
 * nunca se devuelven.
 */

const REDACTED = "[redacted]";
const REDACTED_EMAIL = "[redacted-email]";
const REDACTED_PHONE = "[redacted-phone]";

const SENSITIVE_KEY_SOURCE = [
  "proxy[_-]?authorization",
  "set[_-]?cookie",
  "authorization",
  "client[_-]?secret",
  "access[_-]?token",
  "refresh[_-]?token",
  "id[_-]?token",
  "auth[_-]?token",
  "session[_-]?token",
  "sessionid",
  "connection[_-]?string",
  "database[_-]?url",
  "direct[_-]?url",
  "encryption[_-]?key",
  "private[_-]?key",
  "smtp[_-]?pass",
  "api[_-]?key",
  "apikey",
  "credentials",
  "credential",
  "password",
  "passwd",
  "passphrase",
  "session",
  "secret",
  "token",
  "cookie",
  "pass",
  "pwd",
  "signature",
].join("|");

const SENSITIVE_KEY = `(?:${SENSITIVE_KEY_SOURCE})`;

const URL_CREDENTIALS_PATTERN =
  /\b((?:postgres(?:ql)?|https?|smtps?|redis(?:s)?|mysql|amqp(?:s)?|mongodb(?:\+srv)?):\/\/)([^\s/@]+)@/gi;

const SENSITIVE_HEADER_PATTERN =
  /\b((?:authorization|proxy-authorization|cookie|set-cookie|x-api-key)\s*:\s*)([^\r\n]+)/gi;

const JSON_SENSITIVE_KEY_PATTERN = new RegExp(
  `(["'])(${SENSITIVE_KEY})\\1(\\s*:\\s*)("(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*'|[^,\\s}\\]]+)`,
  "gi",
);

const QUERY_SENSITIVE_PARAM_PATTERN = new RegExp(
  `([?&]${SENSITIVE_KEY})=([^&#\\s'"]*)`,
  "gi",
);

const ASSIGN_SENSITIVE_KEY_PATTERN = new RegExp(
  `\\b(${SENSITIVE_KEY})\\b(\\s*=\\s*)([^\\s&;,'"]+)`,
  "gi",
);

const COLON_SENSITIVE_KEY_PATTERN = new RegExp(
  `\\b(${SENSITIVE_KEY})\\b(\\s*:\\s*)(?!\\[redacted\\])(?:"(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*'|[^\\s,;{}]+)`,
  "gi",
);

const BEARER_PATTERN = /\b(Bearer)\s+[A-Za-z0-9._~+/=-]+/gi;
const BASIC_PATTERN = /\b(Basic)\s+[A-Za-z0-9._~+/=-]+/gi;
const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const INTERNATIONAL_PHONE_PATTERN =
  /(?<![\w-])\+\d{1,3}(?:[\s.-]?\d){6,12}(?![\w-])/g;
const LOCAL_PHONE_PATTERN =
  /(?<![\w-])[6789]\d{2}[\s.-]?\d{3}[\s.-]?\d{3}(?![\w-])/g;
const JWT_PATTERN =
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]{8,})?\b/g;
const LONG_TOKEN_PATTERN =
  /(?<![A-Za-z0-9_+/=-])(?=[A-Za-z0-9_+/=-]{32,}(?![A-Za-z0-9_+/=-]))(?=[A-Za-z0-9_+/=-]*[A-Za-z])(?=[A-Za-z0-9_+/=-]*\d)[A-Za-z0-9_+/=-]{32,}/g;

export function redactSensitiveText(input: string): string {
  if (typeof input !== "string" || input.length === 0) return input;
  let output = input;

  // 1. Credenciales embebidas en URLs: scheme://user:pass@host -> scheme://***@host
  output = output.replace(URL_CREDENTIALS_PATTERN, "$1***@");

  // 2. Cabeceras completas sensibles (Authorization, Cookie, ...).
  output = output.replace(SENSITIVE_HEADER_PATTERN, `$1${REDACTED}`);

  // 3. Pares clave/valor JSON con claves sensibles.
  output = output.replace(
    JSON_SENSITIVE_KEY_PATTERN,
    (_match, quote: string, key: string, separator: string, value: string) => {
      const already =
        value === REDACTED ||
        value === `"${REDACTED}"` ||
        value === `'${REDACTED}'`;
      if (already) return `${quote}${key}${quote}${separator}${value}`;
      return `${quote}${key}${quote}${separator}${quote === '"' ? `"${REDACTED}"` : `'${REDACTED}'`}`;
    },
  );

  // 4. Query string: ?token=...&api_key=...
  output = output.replace(
    QUERY_SENSITIVE_PARAM_PATTERN,
    `$1=${REDACTED}`,
  );

  // 5. Esquemas Bearer/Basic restantes.
  output = output.replace(BEARER_PATTERN, "$1 [redacted]");
  output = output.replace(BASIC_PATTERN, "$1 [redacted]");

  // 6. Asignaciones tipo form/entorno: password=..., secret=...
  output = output.replace(
    ASSIGN_SENSITIVE_KEY_PATTERN,
    `$1$2${REDACTED}`,
  );

  // 7. Estilo clave: valor (p. ej. password: ...).
  output = output.replace(
    COLON_SENSITIVE_KEY_PATTERN,
    `$1$2${REDACTED}`,
  );

  // 8. Emails y teléfonos razonables.
  output = output.replace(EMAIL_PATTERN, REDACTED_EMAIL);
  output = output.replace(INTERNATIONAL_PHONE_PATTERN, REDACTED_PHONE);
  output = output.replace(LOCAL_PHONE_PATTERN, REDACTED_PHONE);

  // 9. JWT y valores largos con mezcla de letras/dígitos (tokens/base64/hex).
  output = output.replace(JWT_PATTERN, REDACTED);
  output = output.replace(LONG_TOKEN_PATTERN, REDACTED);

  return output;
}
