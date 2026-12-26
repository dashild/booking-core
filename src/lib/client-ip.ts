import { isIP } from "node:net";

export type ProxyMode = "none" | "netlify" | "cloudflare" | "proxy";

export type EnvLike = Record<string, string | undefined>;

export interface ProxyConfig {
  mode: ProxyMode;
  hops: number;
  trustedProxies: string[];
}

export interface HeaderReader {
  get(name: string): string | null;
}

const VALID_MODES = new Set<ProxyMode>(["none", "netlify", "cloudflare", "proxy"]);

function parseMode(raw: string | undefined, env: EnvLike): ProxyMode {
  const normalized = raw?.trim().toLowerCase() ?? "";
  if (normalized && normalized !== "auto") {
    if (VALID_MODES.has(normalized as ProxyMode)) return normalized as ProxyMode;
    // Configuración inválida: fallar cerrado, no confiar en cabeceras.
    return "none";
  }
  // AUTO: solo confiar en cabeceras de plataformas que las sobrescriben.
  if (env.NETLIFY === "true" || env.NETLIFY === "1" || env.SITE_ID || env.NETLIFY_DEV === "true") {
    return "netlify";
  }
  if (env.CF_PAGES === "1" || env.CF_WORKERS === "1") return "cloudflare";
  return "none";
}

function parseHops(raw: string | undefined): number {
  const value = Number.parseInt(raw ?? "1", 10);
  return Number.isInteger(value) && value >= 1 && value <= 10 ? value : 1;
}

export function getProxyConfig(env: EnvLike = process.env): ProxyConfig {
  const trustedProxies = (env.TRUSTED_PROXY_IPS ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  return {
    mode: parseMode(env.TRUST_PROXY, env),
    hops: parseHops(env.TRUST_PROXY_HOPS),
    trustedProxies,
  };
}

function normalizeIp(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let value = raw.trim().replace(/^"|"$/g, "");
  // Cabeceras tipo "for=..." o IPv4 con puerto.
  value = value.replace(/^for=/i, "").replace(/^\[|\]$/g, "");
  if (value.startsWith("[") && value.includes("]")) {
    value = value.slice(1, value.indexOf("]"));
  }
  const ipv4WithPort = /^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/.exec(value);
  if (ipv4WithPort) value = ipv4WithPort[1];
  return isIP(value) ? value.toLowerCase() : null;
}

/**
 * Devuelve la IP del cliente sólo cuando la cabecera procede de un proxy
 * declarado como confiable. Sin TRUST_PROXY explícito (o detección Netlify)
 * no se confía en cabeceras que pueda enviar el cliente.
 */
export function extractClientIp(
  headers: HeaderReader,
  env: EnvLike = process.env,
): string {
  const config = getProxyConfig(env);

  if (config.mode === "netlify") {
    return normalizeIp(headers.get("x-nf-client-connection-ip")) ?? "local";
  }

  if (config.mode === "cloudflare") {
    return normalizeIp(headers.get("cf-connecting-ip")) ?? "local";
  }

  if (config.mode === "proxy") {
    // Sin TRUSTED_PROXY_IPS el modo proxy falla cerrado: no se confía en
    // cabeceras que el cliente podría falsificar directamente.
    if (config.trustedProxies.length === 0) return "local";
    const forwarded = headers.get("x-forwarded-for");
    if (forwarded) {
      const hops = forwarded
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean);
      if (hops.length > 0) {
        const index = Math.max(0, hops.length - config.hops);
        const candidate = normalizeIp(hops[index]);
        if (candidate) return candidate;
      }
    }
    // Proxy propio que fija x-real-ip de forma confiable (p. ej. Nginx).
    const realIp = normalizeIp(headers.get("x-real-ip"));
    if (realIp) return realIp;
    return "local";
  }

  return "local";
}
