import assert from "node:assert/strict";
import test from "node:test";

import { extractClientIp, getProxyConfig, type HeaderReader } from "../../src/lib/client-ip";

function headers(values: Record<string, string>): HeaderReader {
  const normalized = new Map(
    Object.entries(values).map(([key, value]) => [key.toLowerCase(), value]),
  );
  return { get: (name) => normalized.get(name.toLowerCase()) ?? null };
}

test("sin proxy de confianza ignora cabeceras controlables por el cliente", () => {
  const env = {};
  const ip = extractClientIp(
    headers({
      "x-forwarded-for": "203.0.113.10",
      "x-nf-client-connection-ip": "203.0.113.11",
      "cf-connecting-ip": "203.0.113.12",
      "x-real-ip": "203.0.113.13",
    }),
    env,
  );
  assert.equal(ip, "local");
  assert.equal(getProxyConfig(env).mode, "none");
});

test("modo netlify confía solo en la cabecera de plataforma y valida la IP", () => {
  const env = { TRUST_PROXY: "netlify" };
  assert.equal(
    extractClientIp(
      headers({
        "x-nf-client-connection-ip": "203.0.113.10",
        "x-forwarded-for": "198.51.100.1",
      }),
      env,
    ),
    "203.0.113.10",
  );
  assert.equal(
    extractClientIp(
      headers({
        "x-nf-client-connection-ip": "not-an-ip",
        "x-forwarded-for": "198.51.100.1",
      }),
      env,
    ),
    "local",
  );
});

test("auto detecta Netlify por entorno, pero no confía en otras cabeceras", () => {
  const env = { NETLIFY: "true" };
  assert.equal(getProxyConfig(env).mode, "netlify");
  assert.equal(
    extractClientIp(
      headers({
        "x-nf-client-connection-ip": "2001:db8::1",
        "x-forwarded-for": "198.51.100.1",
      }),
      env,
    ),
    "2001:db8::1",
  );
});

test("modo proxy falla cerrado si no declara TRUSTED_PROXY_IPS", () => {
  const env = { TRUST_PROXY: "proxy" };
  assert.equal(
    extractClientIp(
      headers({
        "x-forwarded-for": "198.51.100.7",
        "x-real-ip": "203.0.113.20",
      }),
      env,
    ),
    "local",
  );
});

test("modo proxy toma la IP correcta desde la derecha según los saltos confiables", () => {
  const env1 = { TRUST_PROXY: "proxy", TRUSTED_PROXY_IPS: "10.0.0.1" };
  assert.equal(
    extractClientIp(
      headers({ "x-forwarded-for": "198.51.100.7" }),
      env1,
    ),
    "198.51.100.7",
  );
  assert.equal(
    extractClientIp(
      headers({ "x-forwarded-for": "6.6.6.6, 198.51.100.7" }),
      env1,
    ),
    "198.51.100.7",
  );
  const env2 = {
    TRUST_PROXY: "proxy",
    TRUST_PROXY_HOPS: "2",
    TRUSTED_PROXY_IPS: "10.0.0.1",
  };
  assert.equal(
    extractClientIp(
      headers({ "x-forwarded-for": "198.51.100.7, 10.0.0.1" }),
      env2,
    ),
    "198.51.100.7",
  );
  assert.equal(
    extractClientIp(headers({ "x-forwarded-for": "invalid, 10.0.0.1" }), env2),
    "local",
  );
});

test("modo proxy acepta x-real-ip del proxy y modo cloudflare su cabecera", () => {
  assert.equal(
    extractClientIp(
      headers({ "x-real-ip": "203.0.113.20" }),
      { TRUST_PROXY: "proxy", TRUSTED_PROXY_IPS: "10.0.0.1" },
    ),
    "203.0.113.20",
  );
  assert.equal(
    extractClientIp(
      headers({ "cf-connecting-ip": "203.0.113.30" }),
      { TRUST_PROXY: "cloudflare" },
    ),
    "203.0.113.30",
  );
});

test("modo inválido falla cerrado", () => {
  const env = { TRUST_PROXY: "banana" };
  assert.equal(getProxyConfig(env).mode, "none");
  assert.equal(
    extractClientIp(headers({ "x-forwarded-for": "203.0.113.10" }), env),
    "local",
  );
});
