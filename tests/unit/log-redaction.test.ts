import assert from "node:assert/strict";
import test from "node:test";

import { onRequestError } from "../../src/instrumentation";
import { redactSensitiveText } from "../../src/lib/log-redaction";

test("log-redaction: URLs con credenciales PostgreSQL/HTTP y query secrets", () => {
  const input =
    "fallo postgresql://usuario:super-secreta@db.example.com:5432/booking_core?sslmode=require&password=otra_clave al conectar";
  const output = redactSensitiveText(input);
  assert.ok(!output.includes("usuario"));
  assert.ok(!output.includes("super-secreta"));
  assert.ok(!output.includes("otra_clave"));
  assert.ok(output.includes("postgresql://***@db.example.com:5432/booking_core"));
  assert.ok(output.includes("password=[redacted]"));

  const httpUrl = redactSensitiveText(
    "https://user:pass123@example.com/path?token=abc123&api_key=xyz789&ok=1",
  );
  assert.ok(!httpUrl.includes("pass123"));
  assert.ok(!httpUrl.includes("abc123"));
  assert.ok(!httpUrl.includes("xyz789"));
  assert.ok(httpUrl.includes("https://***@example.com/path"));
  assert.ok(httpUrl.includes("ok=1"));
});

test("log-redaction: Bearer/Basic/cabeceras y tokens en JSON o formularios", () => {
  const bearer = redactSensitiveText(
    "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnop",
  );
  assert.ok(!bearer.includes("eyJhbGciOiJIUzI1NiJ9"));
  assert.ok(bearer.includes("Authorization: [redacted]"));

  const basic = redactSensitiveText("Basic dXNlcjpwYXNz");
  assert.ok(!basic.includes("dXNlcjpwYXNz"));
  assert.equal(basic, "Basic [redacted]");

  const json = redactSensitiveText(
    '{"password":"secreto123","token":"tok_abc","apiKey":"re_123456","normal":"valor"}',
  );
  assert.ok(!json.includes("secreto123"));
  assert.ok(!json.includes("tok_abc"));
  assert.ok(!json.includes("re_123456"));
  assert.ok(json.includes('"normal":"valor"'));
  assert.ok(json.includes('"password":"[redacted]"'));

  const form = redactSensitiveText(
    "password=secreto&token=abc&api_key=xyz&user=cliente",
  );
  assert.ok(!form.includes("secreto"));
  assert.ok(!form.includes("token=abc"));
  assert.ok(!form.includes("api_key=xyz"));
  assert.ok(form.includes("user=cliente"));

  const colon = redactSensitiveText("secret: valor-secreto, session: abc");
  assert.ok(!colon.includes("valor-secreto"));
  assert.ok(!colon.includes("session: abc"));

  const cookie = redactSensitiveText("Cookie: session=abc123; theme=dark");
  assert.ok(!cookie.includes("abc123"));
  assert.ok(cookie.includes("Cookie: [redacted]"));
});

test("log-redaction: emails, teléfonos y tokens largos sin romper texto normal", () => {
  const input =
    "Cliente cliente@example.com telefono +34600111222 y 600111222 fecha 2026-12-27 ruta /reservar/verificar";
  const output = redactSensitiveText(input);
  assert.ok(!output.includes("cliente@example.com"));
  assert.ok(!output.includes("+34600111222"));
  assert.ok(!output.includes("600111222"));
  assert.ok(output.includes("[redacted-email]"));
  assert.ok(output.includes("[redacted-phone]"));
  assert.ok(output.includes("2026-12-27"));
  assert.ok(output.includes("/reservar/verificar"));

  const longToken = "a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6";
  assert.ok(!redactSensitiveText(`token inesperado ${longToken}`).includes(longToken));
  const jwt =
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEyMyJ9.firma-larga-123";
  assert.ok(!redactSensitiveText(jwt).includes("eyJzdWIiOiJ1c2VyLTEyMyJ9"));
});

test("log-redaction: onRequestError aplica redacción y mantiene JSON", async () => {
  const captured: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => {
    captured.push(args.map((arg) => String(arg)).join(" "));
  };
  try {
    const error = new Error(
      "connect postgresql://user:topsecret@db.example.com:5432/app failed Bearer tok_1234567890abcdef email cliente@example.com",
    );
    Object.assign(error, { digest: "digest-value-123456" });
    await onRequestError(
      error,
      {
        path: "/reservar/cliente@example.com?token=no-debe-salir",
        method: "GET",
      } as Parameters<typeof onRequestError>[1],
      {
        routerKind: "App Router",
        routePath: "/reservar/[token]",
        routeType: "render",
      } as Parameters<typeof onRequestError>[2],
    );
  } finally {
    console.error = original;
  }
  assert.equal(captured.length, 1);
  const line = captured[0] ?? "";
  assert.ok(!line.includes("topsecret"));
  assert.ok(!line.includes("tok_1234567890abcdef"));
  assert.ok(!line.includes("cliente@example.com"));
  assert.ok(!line.includes("no-debe-salir"));
  const parsed = JSON.parse(line) as {
    level: string;
    source: string;
    message: string;
    path: string;
  };
  assert.equal(parsed.level, "error");
  assert.equal(parsed.source, "next.onRequestError");
  assert.ok(parsed.message.includes("postgresql://***@db.example.com"));
  assert.ok(parsed.path.includes("[redacted-email]"));
});
