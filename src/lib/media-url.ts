import { normalizeUrl } from "@dashild/core";

/**
 * Safe image URL for logos/photos: absolute http(s) or an uploaded media path.
 * Rejects javascript:, protocol-relative, control chars and arbitrary paths.
 */
export function safeImageUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!raw) return null;
  const result = normalizeUrl(raw, { allowRelative: true }, "es");
  if (!result.ok || !result.value) return null;
  if (result.value.startsWith("/") && !result.value.startsWith("/media/")) {
    return null;
  }
  return result.value;
}
