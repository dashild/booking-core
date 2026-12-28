import assert from "node:assert/strict";
import test from "node:test";

import {
  getPrimaryCustomerContact,
  getPrimaryCustomerEmail,
  getPrimaryCustomerPhone,
} from "../../src/domain/customer-contacts";
import {
  ANONYMIZATION_FIELDS,
  ANONYMIZATION_TABLES_LIST,
  PRIVACY_REQUEST_CANCELLED_AUDIT_EVENT,
  PrivacyError,
  assertPrivacyRequestTransition,
  canTransitionPrivacyRequest,
  isTerminalPrivacyRequestStatus,
  normalizePrivacyRectification,
} from "../../src/domain/privacy";
import {
  PRIVACY_EXPORT_DEFAULT_TTL_MINUTES,
  PRIVACY_EXPORT_MAX_TTL_MINUTES,
  hashPrivacyExportToken,
  resolvePrivacyExportTtlMinutes,
  resolvePrivacyExportTtlMs,
} from "../../src/lib/privacy-export";

test("solicitudes de privacidad: máquina de estados explícita y segura", () => {
  assert.equal(canTransitionPrivacyRequest("pending", "review"), true);
  assert.equal(canTransitionPrivacyRequest("pending", "approved"), false);
  assert.equal(canTransitionPrivacyRequest("review", "approved"), true);
  assert.equal(canTransitionPrivacyRequest("review", "rejected"), true);
  assert.equal(canTransitionPrivacyRequest("approved", "executing"), true);
  assert.equal(canTransitionPrivacyRequest("executing", "completed"), true);
  assert.equal(canTransitionPrivacyRequest("executing", "cancelled"), false);
  assert.equal(canTransitionPrivacyRequest("pending", "cancelled"), true);
  assert.equal(canTransitionPrivacyRequest("review", "cancelled"), true);
  assert.equal(canTransitionPrivacyRequest("approved", "cancelled"), true);

  for (const terminal of ["completed", "rejected", "cancelled"] as const) {
    assert.equal(isTerminalPrivacyRequestStatus(terminal), true);
    assert.equal(canTransitionPrivacyRequest(terminal, "pending"), false);
    assert.equal(canTransitionPrivacyRequest(terminal, "review"), false);
    assert.equal(canTransitionPrivacyRequest(terminal, "executing"), false);
  }
  assert.equal(isTerminalPrivacyRequestStatus("pending"), false);

  assert.throws(
    () => assertPrivacyRequestTransition("pending", "completed"),
    (error: unknown) =>
      error instanceof PrivacyError && error.code === "invalid_transition",
  );
  assert.doesNotThrow(() =>
    assertPrivacyRequestTransition("pending", "review"),
  );

  assert.equal(
    PRIVACY_REQUEST_CANCELLED_AUDIT_EVENT.startsWith("privacy.request_"),
    true,
  );
});

test("rectificación: normaliza campos permitidos y rechaza valores inválidos", () => {
  assert.deepEqual(
    normalizePrivacyRectification({
      firstName: "  Ana  ",
      lastName: " Pérez ",
      phone: "00 34 600 111 222",
      email: "  Ana.Perez@Example.TEST ",
      locale: " es-ES ",
    }),
    {
      firstName: "Ana",
      lastName: "Pérez",
      phone: "+34600111222",
      email: "ana.perez@example.test",
      locale: "es-ES",
    },
  );

  assert.deepEqual(normalizePrivacyRectification({ email: "" }), {
    email: null,
  });
  assert.deepEqual(normalizePrivacyRectification({ locale: "   " }), {
    locale: null,
  });

  assert.throws(() => normalizePrivacyRectification({}), PrivacyError);
  assert.throws(
    () => normalizePrivacyRectification({ firstName: "   " }),
    PrivacyError,
  );
  assert.throws(
    () => normalizePrivacyRectification({ phone: "no-es-telefono" }),
    PrivacyError,
  );
  assert.throws(
    () => normalizePrivacyRectification({ email: "sin-arroba" }),
    PrivacyError,
  );
  assert.throws(
    () => normalizePrivacyRectification({ locale: "es_ES; DROP" }),
    PrivacyError,
  );
});

test("exportación: token hash SHA-256, TTL corto por defecto y configurable", () => {
  const first = hashPrivacyExportToken("token-aleatorio-uno");
  const second = hashPrivacyExportToken("token-aleatorio-dos");
  assert.equal(first.length, 64);
  assert.match(first, /^[0-9a-f]{64}$/);
  assert.equal(first, hashPrivacyExportToken("token-aleatorio-uno"));
  assert.notEqual(first, second);
  assert.notEqual(first, "token-aleatorio-uno");

  assert.equal(resolvePrivacyExportTtlMinutes(), PRIVACY_EXPORT_DEFAULT_TTL_MINUTES);
  assert.equal(resolvePrivacyExportTtlMinutes({ ttlMinutes: 5 }), 5);
  assert.equal(
    resolvePrivacyExportTtlMinutes({ env: { PRIVACY_EXPORT_TTL_MINUTES: "7" } }),
    7,
  );
  assert.equal(
    resolvePrivacyExportTtlMinutes({ env: { PRIVACY_EXPORT_TTL_MINUTES: "nope" } }),
    PRIVACY_EXPORT_DEFAULT_TTL_MINUTES,
  );
  assert.equal(
    resolvePrivacyExportTtlMinutes({ ttlMinutes: 9999 }),
    PRIVACY_EXPORT_MAX_TTL_MINUTES,
  );
  assert.equal(resolvePrivacyExportTtlMs({ ttlMinutes: 15 }), 15 * 60_000);
});

test("anonimización: scope/fields solo contienen nombres, sin valores PII", () => {
  assert.ok(ANONYMIZATION_FIELDS.length > 40);
  assert.ok(ANONYMIZATION_TABLES_LIST.length <= 50);
  for (const field of ANONYMIZATION_FIELDS) {
    assert.match(field, /^[A-Za-z][A-Za-z0-9]*(\.[A-Za-z][A-Za-z0-9]*)?$/);
    assert.equal(field.includes("@"), false);
    assert.equal(field.includes("+"), false);
  }
  for (const table of ANONYMIZATION_TABLES_LIST) {
    assert.match(table, /^[A-Za-z][A-Za-z0-9]*$/);
  }
  for (const required of [
    "Customer.firstName",
    "Customer.lastName",
    "Customer.internalNotes",
    "CustomerContact.value",
    "CustomerCustomFieldValue.value",
    "CustomerConsent.evidence",
    "Booking.customerNotes",
    "Booking.internalNotes",
    "Booking.cancellationReason",
    "BookingItem.cancellationReason",
    "BookingItem.interruptionReason",
    "StaffAllocation.releaseReason",
    "BookingGap.reason",
    "BookingEvent.reason",
    "BookingBeneficiary.email",
    "WaitlistEntry.guestEmail",
    "NotificationMessage.recipient",
    "InternalNotification.body",
    "IdempotencyRecord.requestHash",
    "CsvImportJob.filename",
    "CsvImportJob.summary",
    "CsvImportRow.errorMessage",
    "CsvExportToken",
    "User.email",
    "Session",
    "Account",
  ]) {
    assert.ok(
      ANONYMIZATION_FIELDS.includes(required),
      `Falta campo de anonimización: ${required}`,
    );
  }
  // El modelo único elimina las columnas legacy de contacto en Customer:
  // CustomerContact es la única autoridad.
  assert.equal(ANONYMIZATION_FIELDS.includes("Customer.email"), false);
  assert.equal(ANONYMIZATION_FIELDS.includes("Customer.phone"), false);
  assert.equal(ANONYMIZATION_FIELDS.includes("Booking.interruptionReason"), false);
  for (const table of [
    "CustomerContact",
    "BookingItem",
    "StaffAllocation",
    "BookingEnvelope",
    "BookingGap",
  ]) {
    assert.ok(
      ANONYMIZATION_TABLES_LIST.includes(table),
      `Falta tabla de anonimización: ${table}`,
    );
  }
});

test("contactos primarios: resolución desde CustomerContact sin asumir orden", () => {
  const contacts = [
    { type: "phone", value: "+34600111000", isPrimary: false },
    { type: "email", value: "secundario@example.test", isPrimary: false },
    { type: "phone", value: "+34600111222", isPrimary: true },
    { type: "email", value: "primario@example.test", isPrimary: true },
  ];
  assert.equal(getPrimaryCustomerPhone(contacts), "+34600111222");
  assert.equal(getPrimaryCustomerEmail(contacts), "primario@example.test");
  assert.equal(
    getPrimaryCustomerContact(contacts, "phone")?.value,
    "+34600111222",
  );
  assert.equal(getPrimaryCustomerContact([], "phone"), null);
  assert.equal(getPrimaryCustomerContact(null, "email"), null);
  assert.equal(
    getPrimaryCustomerPhone([{ type: "phone", value: "+34600", isPrimary: false }]),
    null,
  );
});
