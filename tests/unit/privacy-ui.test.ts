import assert from "node:assert/strict";
import test from "node:test";

import {
  PRIVACY_REQUEST_STATUS_LABELS,
  PRIVACY_REQUEST_TYPE_LABELS,
  RETENTION_SCOPE_OPTIONS,
  hasRectificationChanges,
  isPrivacyRequestType,
  normalizePrivacyRequestType,
  parsePrivacyRectificationForm,
  privacyExportDownloadPath,
  privacyRequestStatusLabel,
  privacyRequestTypeLabel,
} from "../../src/lib/privacy-ui";

test("privacy-ui: tipos de solicitud válidos y normalización", () => {
  assert.equal(isPrivacyRequestType("access"), true);
  assert.equal(isPrivacyRequestType("restriction"), false);
  assert.equal(normalizePrivacyRequestType("  export  "), "export");
  assert.equal(normalizePrivacyRequestType("desconocido"), null);
  assert.equal(normalizePrivacyRequestType(null), null);
  assert.equal(privacyRequestTypeLabel("erasure"), "Supresión");
  assert.equal(privacyRequestStatusLabel("review"), "En revisión");
  assert.equal(privacyRequestStatusLabel("reviewing"), "reviewing");
  assert.equal(Object.keys(PRIVACY_REQUEST_TYPE_LABELS).length, 6);
  assert.equal(Object.keys(PRIVACY_REQUEST_STATUS_LABELS).length, 7);
  assert.equal(RETENTION_SCOPE_OPTIONS.length, 4);
});

test("privacy-ui: enlace temporal de exportación codifica el token sin exponerlo en la ruta absoluta", () => {
  const token = "abc+/=def";
  const path = privacyExportDownloadPath(token);
  assert.equal(path, "/api/privacy-export/abc%2B%2F%3Ddef");
  assert.equal(path.startsWith("/api/privacy-export/"), true);
  assert.equal(path.includes(token), false);
});

test("privacy-ui: rectificación del formulario solo envía campos informados o vaciados explícitamente", () => {
  const changes = parsePrivacyRectificationForm({
    firstName: "  Ana ",
    lastName: "   ",
    phone: " 600111222 ",
    email: " ana@example.test ",
    locale: "",
    clearLocale: true,
  });
  assert.deepEqual(changes, {
    firstName: "  Ana ",
    phone: "600111222",
    email: " ana@example.test ",
    locale: null,
  });
  assert.equal(hasRectificationChanges(changes), true);
  assert.deepEqual(
    parsePrivacyRectificationForm({
      firstName: "   ",
      lastName: "",
      phone: "",
      email: "",
      locale: " ",
      clearEmail: true,
    }),
    { email: null },
  );
  assert.deepEqual(parsePrivacyRectificationForm({}), {});
  assert.equal(hasRectificationChanges({}), false);
});
