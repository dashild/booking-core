import assert from "node:assert/strict";
import test from "node:test";
import { safeRedirectPath } from "../../src/lib/safe-redirect";

test("mantiene la ruta y los parámetros locales al volver del login", () => {
  const booking = "/reservar?service=123&date=2026-12-20";
  assert.equal(safeRedirectPath(booking, "/dashboard"), booking);
});

test("rechaza destinos externos y rutas que se normalizan como externas", () => {
  for (const target of [
    "https://external.example",
    "//external.example",
    "/\\external.example",
    "/a/..//external.example",
    "/\n/external.example",
  ]) {
    assert.equal(safeRedirectPath(target, "/dashboard"), "/dashboard");
  }
});
