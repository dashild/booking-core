/**
 * Returns a same-origin path for a post-login redirect.
 *
 * Rejects protocol-relative URLs (`//host`), backslashes (`/\host`) and
 * control characters, then parses the value against a fixed origin. The
 * fallback is always used on anything suspicious.
 */
/**
 * @param {string | null | undefined} value
 * @param {string} fallback
 * @returns {string}
 */
export function safeRedirectPath(
  value: string | null | undefined,
  fallback: string,
): string {
  if (!value) return fallback;
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return fallback;
  if (!value.startsWith("/") || value.startsWith("//")) return fallback;

  try {
    const url = new URL(value, "http://dashild.local");
    if (url.origin !== "http://dashild.local" || url.pathname.startsWith("//")) {
      return fallback;
    }
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}
