import assert from "node:assert/strict";
import test from "node:test";

import {
  CUSTOM_FIELD_TEXT_MAX_LENGTH,
  DEFAULT_CONSENT_DEFINITIONS,
  DEFAULT_CUSTOMER_PREFERENCES,
  assertNoClinicalFieldTerms,
  containsClinicalFieldTerms,
  ensureDefaultConsentDefinitions,
  isValidCustomerLocale,
  normalizeCustomFieldOptions,
  sanitizeConsentEvidence,
  validateCustomFieldValue,
} from "../../src/domain/customer-extensions";
import {
  CONTACT_VERIFICATION_SOURCES,
  hashContactVerificationCode,
  hashContactVerificationToken,
  verificationSourceForChannel,
} from "../../src/domain/customer-contact-verification";
import {
  isThirdPartyBookingEnabled,
  resolvePublicBookingCapabilities,
  validatePublicBookingModeSettings,
  validateThirdPartyRequest,
} from "../../src/domain/public-booking-extensions";

const selectDefinition = {
  type: "select" as const,
  options: normalizeCustomFieldOptions("select", [
    { value: "pequeno", label: { es: "Pequeño", en: "Small" } },
    { value: "grande", label: { es: "Grande", en: "Large" } },
  ]),
};

test("campos personalizados: validación estricta por tipo y valores vacíos", () => {
  assert.equal(validateCustomFieldValue({ type: "text", options: [] }, "  hola  "), "hola");
  assert.equal(validateCustomFieldValue({ type: "text", options: [] }, "   "), null);
  assert.equal(validateCustomFieldValue({ type: "text", options: [] }, null), null);
  assert.throws(
    () =>
      validateCustomFieldValue(
        { type: "text", options: [] },
        "x".repeat(CUSTOM_FIELD_TEXT_MAX_LENGTH + 1),
      ),
    /500/,
  );
  assert.throws(
    () => validateCustomFieldValue({ type: "text", options: [] }, 12),
    /texto/,
  );

  assert.equal(validateCustomFieldValue({ type: "number", options: [] }, 0), 0);
  assert.equal(validateCustomFieldValue({ type: "number", options: [] }, -12.5), -12.5);
  assert.throws(
    () => validateCustomFieldValue({ type: "number", options: [] }, "12"),
    /número/,
  );
  assert.throws(
    () => validateCustomFieldValue({ type: "number", options: [] }, Number.NaN),
    /número/,
  );
  assert.throws(
    () => validateCustomFieldValue({ type: "number", options: [] }, Number.POSITIVE_INFINITY),
    /número/,
  );

  assert.equal(
    validateCustomFieldValue({ type: "date", options: [] }, "2026-03-15"),
    "2026-03-15",
  );
  assert.equal(
    validateCustomFieldValue(
      { type: "date", options: [] },
      "2026-03-15T10:30:00.000Z",
    ),
    "2026-03-15T10:30:00.000Z",
  );
  assert.throws(
    () => validateCustomFieldValue({ type: "date", options: [] }, "2026-02-30"),
    /fecha/,
  );
  assert.throws(
    () => validateCustomFieldValue({ type: "date", options: [] }, "15/03/2026"),
    /fecha/,
  );

  assert.equal(validateCustomFieldValue({ type: "boolean", options: [] }, false), false);
  assert.throws(
    () => validateCustomFieldValue({ type: "boolean", options: [] }, "true"),
    /booleano/,
  );

  assert.equal(validateCustomFieldValue(selectDefinition, "pequeno"), "pequeno");
  assert.equal(validateCustomFieldValue(selectDefinition, "  "), null);
  assert.throws(
    () => validateCustomFieldValue(selectDefinition, "mediano"),
    /opción/,
  );
  assert.throws(
    () => normalizeCustomFieldOptions("select", []),
    /al menos una opción/,
  );
  assert.throws(
    () =>
      normalizeCustomFieldOptions("select", [
        { value: "a", label: { es: "A" } },
        { value: "a", label: { es: "Repetida" } },
      ]),
    /repetirse/,
  );
});

test("campos personalizados: bloquea términos clínicos/salud en clave, etiquetas y opciones", () => {
  for (const term of [
    "alergias",
    "Salud",
    "Diagnóstico médico",
    "Medical history",
    "Medicación",
    "medical",
    "Discapacidad",
    "tratamiento",
    "Psicológica",
  ]) {
    assert.equal(containsClinicalFieldTerms(term), true, term);
  }
  for (const term of ["empresa", "cumpleaños", "preferencia de bebida", "talla"]) {
    assert.equal(containsClinicalFieldTerms(term), false, term);
  }
  assert.throws(
    () => assertNoClinicalFieldTerms("alergias"),
    /campos clínicos/,
  );
  assert.throws(
    () =>
      normalizeCustomFieldOptions("select", [
        { value: "alergia", label: { es: "Alergia" } },
      ]),
    /campos clínicos/,
  );
});

test("consentimientos: defaults versionados ES/EN y evidencia sin PII", () => {
  assert.equal(DEFAULT_CONSENT_DEFINITIONS.length, 3);
  const service = DEFAULT_CONSENT_DEFINITIONS.find((entry) => entry.slug === "service");
  const marketing = DEFAULT_CONSENT_DEFINITIONS.find((entry) => entry.slug === "marketing");
  const cookies = DEFAULT_CONSENT_DEFINITIONS.find((entry) => entry.slug === "cookies");
  assert.equal(service?.purpose, "service");
  assert.equal(service?.required, true);
  assert.equal(marketing?.required, false);
  assert.equal(cookies?.required, false);
  for (const entry of DEFAULT_CONSENT_DEFINITIONS) {
    assert.ok(entry.version);
    assert.ok(entry.title.es.length > 0 && entry.title.en);
    assert.ok(entry.body.es.length > 0 && entry.body.en);
  }
  assert.equal(typeof ensureDefaultConsentDefinitions, "function");

  const evidence = sanitizeConsentEvidence({
    method: "web_form",
    formVersion: "v1",
    ip: "203.0.113.10",
    email: "cliente@example.test",
    phone: "+34600111222",
    nested: { raw: "dato" },
  });
  assert.deepEqual(evidence, { method: "web_form", formVersion: "v1" });
  assert.equal(JSON.stringify(evidence).includes("cliente@example.test"), false);
  assert.equal(JSON.stringify(evidence).includes("203.0.113.10"), false);
});

test("preferencias: defaults de servicio/seguridad activos y marketing fuera", () => {
  assert.deepEqual(DEFAULT_CUSTOMER_PREFERENCES, {
    channelEmail: true,
    channelInApp: true,
    remindersEnabled: true,
    securityAlerts: true,
  });
  for (const locale of ["es", "en", "es-ES", "en-US"]) {
    assert.equal(isValidCustomerLocale(locale), true);
  }
  for (const locale of ["fr", "es-AR", "ES", "", null, 1]) {
    assert.equal(isValidCustomerLocale(locale), false);
  }
});

test("verificación de contactos: hashes deterministas, ligados al id y no reversibles", () => {
  const id = "verif-1";
  const codeHash = hashContactVerificationCode(id, "123456");
  assert.equal(codeHash, hashContactVerificationCode(id, "123456"));
  assert.equal(codeHash.length, 64);
  assert.notEqual(codeHash, "123456");
  assert.notEqual(codeHash, hashContactVerificationCode(id, "654321"));
  assert.notEqual(codeHash, hashContactVerificationCode("verif-2", "123456"));
  const tokenHash = hashContactVerificationToken("token-abcdefghijklmnopqrstuvwxyz");
  assert.equal(tokenHash.length, 64);
  assert.notEqual(tokenHash, "token-abcdefghijklmnopqrstuvwxyz");
  assert.equal(verificationSourceForChannel("email"), CONTACT_VERIFICATION_SOURCES.email);
  assert.equal(verificationSourceForChannel("sms"), "sms_verification");
});

test("terceros: desactivado por defecto y validación pura sin vincular clientes", () => {
  assert.equal(isThirdPartyBookingEnabled(null), false);
  assert.equal(isThirdPartyBookingEnabled({}), false);
  assert.equal(isThirdPartyBookingEnabled({ allowThirdPartyBookings: false }), false);
  assert.equal(isThirdPartyBookingEnabled({ allowThirdPartyBookings: true }), true);

  const beneficiary = {
    firstName: "  Ana ",
    lastName: " Pérez ",
    email: "Ana@Example.TEST",
    phone: "+34 600 111 222",
  };
  assert.throws(
    () => validateThirdPartyRequest({ allowThirdPartyBookings: false }, beneficiary),
    (error: unknown) =>
      error instanceof Error &&
      "code" in error &&
      (error as { code?: string }).code === "third_party_disabled",
  );
  const normalized = validateThirdPartyRequest(
    { allowThirdPartyBookings: true },
    beneficiary,
  );
  assert.deepEqual(normalized, {
    firstName: "Ana",
    lastName: "Pérez",
    email: "ana@example.test",
    phone: "+34600111222",
  });
  assert.throws(
    () =>
      validateThirdPartyRequest(
        { allowThirdPartyBookings: true },
        { firstName: "Ana", lastName: "Pérez" },
      ),
    /al menos un correo o teléfono/,
  );
  assert.throws(
    () =>
      validateThirdPartyRequest(
        { allowThirdPartyBookings: true },
        { firstName: "", lastName: "Pérez", email: "ana@example.test" },
      ),
    /nombre/,
  );
  assert.throws(
    () =>
      validateThirdPartyRequest(
        { allowThirdPartyBookings: true },
        { firstName: "Ana", lastName: "Pérez", email: "no-es-email" },
      ),
    /correo/,
  );
});

test("modalidad pública: capacidades retrocompatibles y validación de settings", () => {
  assert.deepEqual(
    resolvePublicBookingCapabilities({
      onlineBooking: false,
      allowGuests: true,
      publicRegistration: true,
      publicBookingMode: "both",
    }),
    { allowGuests: false, allowRegistered: false, allowNewRegistration: false },
  );

  assert.deepEqual(
    resolvePublicBookingCapabilities({
      onlineBooking: true,
      allowGuests: true,
      publicRegistration: true,
      publicBookingMode: "guests",
    }),
    { allowGuests: true, allowRegistered: false, allowNewRegistration: false },
  );
  assert.deepEqual(
    resolvePublicBookingCapabilities({
      onlineBooking: true,
      allowGuests: false,
      publicRegistration: true,
      publicBookingMode: "guests",
    }),
    { allowGuests: false, allowRegistered: false, allowNewRegistration: false },
  );

  assert.deepEqual(
    resolvePublicBookingCapabilities({
      onlineBooking: true,
      allowGuests: false,
      publicRegistration: false,
      publicBookingMode: "registered",
    }),
    { allowGuests: false, allowRegistered: true, allowNewRegistration: false },
  );
  assert.deepEqual(
    resolvePublicBookingCapabilities({
      onlineBooking: true,
      allowGuests: false,
      publicRegistration: true,
      publicBookingMode: "registered",
    }),
    { allowGuests: false, allowRegistered: true, allowNewRegistration: true },
  );

  assert.deepEqual(
    resolvePublicBookingCapabilities({
      onlineBooking: true,
      allowGuests: true,
      publicRegistration: false,
      publicBookingMode: "both",
    }),
    { allowGuests: true, allowRegistered: true, allowNewRegistration: false },
  );
  assert.deepEqual(
    resolvePublicBookingCapabilities({
      onlineBooking: true,
      allowGuests: false,
      publicRegistration: true,
      publicBookingMode: "both",
    }),
    { allowGuests: false, allowRegistered: true, allowNewRegistration: true },
  );

  // Sin publicBookingMode (filas/formularios legacy) conserva el comportamiento previo.
  assert.deepEqual(
    resolvePublicBookingCapabilities({
      onlineBooking: true,
      allowGuests: true,
      publicRegistration: false,
    }),
    { allowGuests: true, allowRegistered: true, allowNewRegistration: false },
  );
  assert.deepEqual(
    resolvePublicBookingCapabilities({
      onlineBooking: true,
      allowGuests: false,
      publicRegistration: true,
    }),
    { allowGuests: false, allowRegistered: true, allowNewRegistration: true },
  );

  assert.equal(validatePublicBookingModeSettings({ onlineBooking: true, allowGuests: true }), null);
  assert.match(
    validatePublicBookingModeSettings({
      onlineBooking: true,
      allowGuests: false,
      publicBookingMode: "guests",
    }) ?? "",
    /invitados/,
  );
  assert.equal(
    validatePublicBookingModeSettings({
      onlineBooking: false,
      allowGuests: false,
      publicBookingMode: "guests",
    }),
    null,
  );
  assert.equal(
    validatePublicBookingModeSettings({
      onlineBooking: true,
      allowGuests: false,
      publicRegistration: false,
      publicBookingMode: "registered",
    }),
    null,
  );
  assert.equal(
    validatePublicBookingModeSettings({
      onlineBooking: true,
      allowGuests: false,
      publicBookingMode: "both",
    }),
    null,
  );
  assert.match(
    validatePublicBookingModeSettings({
      onlineBooking: true,
      publicBookingMode: "private",
    }) ?? "",
    /no es válida/,
  );
});
