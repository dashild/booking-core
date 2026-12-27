import assert from "node:assert/strict";
import test from "node:test";

import {
  isEnglishLocale,
  parseFieldOptionsInput,
  readFieldOptions,
  resolveFieldOptionLabel,
} from "../../src/lib/customer-extension-format";

const options = readFieldOptions(
  parseFieldOptionsInput("pequeno|Pequeño|Small\ngrande|Grande\nsolo"),
);

test("etiquetas de opciones custom: respeta el locale del usuario con fallback ES/value", () => {
  assert.equal(resolveFieldOptionLabel("pequeno", options, "en"), "Small");
  assert.equal(resolveFieldOptionLabel("pequeno", options, "en-US"), "Small");
  assert.equal(resolveFieldOptionLabel("pequeno", options, "EN"), "Small");
  assert.equal(resolveFieldOptionLabel("pequeno", options, "es"), "Pequeño");
  assert.equal(resolveFieldOptionLabel("pequeno", options, "es-ES"), "Pequeño");
  assert.equal(resolveFieldOptionLabel("pequeno", options, null), "Pequeño");
  assert.equal(resolveFieldOptionLabel("pequeno", options, undefined), "Pequeño");
  // Sin labelEn no vacío, el usuario en inglés recibe la etiqueta ES.
  assert.equal(resolveFieldOptionLabel("grande", options, "en"), "Grande");
  assert.equal(resolveFieldOptionLabel("solo", options, "en"), "solo");
  // Valor desconocido: devuelve el valor tal cual.
  assert.equal(resolveFieldOptionLabel("otro", options, "en"), "otro");
  // Entradas sin etiquetas: cae al value.
  assert.equal(
    resolveFieldOptionLabel(
      "sin-etiqueta",
      [{ value: "sin-etiqueta", labelEs: "   ", labelEn: "  " }],
      "en",
    ),
    "sin-etiqueta",
  );
});

test("detección de locale inglés: solo prefijos en*", () => {
  assert.equal(isEnglishLocale("en"), true);
  assert.equal(isEnglishLocale("en-US"), true);
  assert.equal(isEnglishLocale(" En "), true);
  assert.equal(isEnglishLocale("es"), false);
  assert.equal(isEnglishLocale("es-ES"), false);
  assert.equal(isEnglishLocale(null), false);
  assert.equal(isEnglishLocale(undefined), false);
  assert.equal(isEnglishLocale(""), false);
});
