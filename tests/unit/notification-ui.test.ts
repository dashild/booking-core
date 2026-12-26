import assert from "node:assert/strict";
import test from "node:test";

import {
  formatNotificationDateTime,
  groupTemplatesByKey,
  MAX_REMINDER_OFFSET_MINUTES,
  notificationPreferenceFieldName,
  parseEntityId,
  parseFormBoolean,
  parseNotificationFilter,
  parsePreferenceChanges,
  parseReminderRuleForm,
  parseRestoreTemplateForm,
  parseTemplateForm,
} from "../../src/lib/notification-ui";

test("notification-ui: filtro, id de entidad y booleanos de formulario", () => {
  assert.equal(parseNotificationFilter(undefined), "all");
  assert.equal(parseNotificationFilter("unread"), "unread");
  assert.equal(parseNotificationFilter("no-leidas"), "unread");
  assert.equal(parseNotificationFilter("read"), "read");
  assert.equal(parseNotificationFilter("leídas"), "read");
  assert.equal(parseNotificationFilter("otro"), "all");

  assert.equal(parseEntityId("abc-123_XYZ"), "abc-123_XYZ");
  assert.equal(parseEntityId("  abc  "), "abc");
  assert.equal(parseEntityId(""), null);
  assert.equal(parseEntityId("a b"), null);
  assert.equal(parseEntityId("x".repeat(65)), null);
  assert.equal(parseEntityId(123), null);

  assert.equal(parseFormBoolean(true), true);
  assert.equal(parseFormBoolean("on"), true);
  assert.equal(parseFormBoolean("TRUE"), true);
  assert.equal(parseFormBoolean("1"), true);
  assert.equal(parseFormBoolean("off"), false);
  assert.equal(parseFormBoolean("false", true), false);
  assert.equal(parseFormBoolean(["false", "true"]), true);
  assert.equal(parseFormBoolean("desconocido", true), true);
});

test("notification-ui: cambios de preferencias por campos de formulario", () => {
  assert.equal(
    notificationPreferenceFieldName("service", "in_app"),
    "pref_service_in_app",
  );
  const changes = parsePreferenceChanges({
    pref_service_email: "false",
    pref_service_in_app: "true",
    pref_security_email: "true",
    pref_marketing_in_app: "false",
    otro: "true",
  });
  assert.deepEqual(changes, [
    { category: "service", channel: "email", enabled: false },
    { category: "service", channel: "in_app", enabled: true },
    { category: "security", channel: "email", enabled: true },
    { category: "marketing", channel: "in_app", enabled: false },
  ]);
  assert.deepEqual(parsePreferenceChanges({}), []);
});

test("notification-ui: formulario de regla de recordatorio", () => {
  const business = parseReminderRuleForm({
    scope: "business",
    serviceId: "svc-1",
    offsetMinutes: "1440",
    enabled: "false",
    essential: "true",
  });
  assert.deepEqual(business, {
    ok: true,
    value: {
      scope: "business",
      serviceId: null,
      offsetMinutes: 1440,
      enabled: false,
      essential: true,
    },
  });

  const service = parseReminderRuleForm({
    scope: "service",
    serviceId: " svc-1 ",
    offsetMinutes: 30,
    reason: "  Aviso previo  ",
  });
  assert.deepEqual(service, {
    ok: true,
    value: {
      scope: "service",
      serviceId: "svc-1",
      offsetMinutes: 30,
      enabled: true,
      essential: false,
      reason: "Aviso previo",
    },
  });

  assert.equal(parseReminderRuleForm({ scope: "service" }).ok, false);
  assert.equal(
    parseReminderRuleForm({ scope: "business", offsetMinutes: "0" }).ok,
    false,
  );
  assert.equal(
    parseReminderRuleForm({
      scope: "business",
      offsetMinutes: MAX_REMINDER_OFFSET_MINUTES + 1,
    }).ok,
    false,
  );
  assert.equal(parseReminderRuleForm({ scope: "otro", offsetMinutes: 30 }).ok, false);
});

test("notification-ui: formulario de plantilla y restauración", () => {
  const parsed = parseTemplateForm({
    key: "booking_confirmed",
    locale: "es-ES",
    channel: "in_app",
    subject: "Reserva confirmada",
    text: "Hola {{customerName}}",
    bodyHtml: "   ",
    reason: " Prueba ",
  });
  assert.deepEqual(parsed, {
    ok: true,
    value: {
      key: "booking_confirmed",
      locale: "es",
      channel: "in_app",
      subject: "Reserva confirmada",
      bodyText: "Hola {{customerName}}",
      bodyHtml: null,
      reason: "Prueba",
    },
  });
  assert.equal(parseTemplateForm({ key: "Mal Clave" }).ok, false);
  assert.equal(
    parseTemplateForm({
      key: "booking_confirmed",
      locale: "fr-FR",
      subject: "x",
      bodyText: "y",
    }).ok,
    false,
  );

  const defaultRestore = parseRestoreTemplateForm({
    key: "booking_confirmed",
    locale: "en",
    channel: "email",
    version: "default",
  });
  assert.deepEqual(defaultRestore, {
    ok: true,
    value: {
      key: "booking_confirmed",
      locale: "en",
      channel: "email",
      restoreDefault: true,
    },
  });
  const versionRestore = parseRestoreTemplateForm({
    key: "booking_confirmed",
    locale: "es",
    channel: "email",
    version: "2",
  });
  assert.deepEqual(versionRestore, {
    ok: true,
    value: {
      key: "booking_confirmed",
      locale: "es",
      channel: "email",
      restoreDefault: false,
      version: 2,
    },
  });
  assert.equal(
    parseRestoreTemplateForm({
      key: "booking_confirmed",
      locale: "es",
      channel: "email",
      version: "0",
    }).ok,
    false,
  );
});

test("notification-ui: agrupación estable de plantillas y formato de fecha", () => {
  const grouped = groupTemplatesByKey([
    { key: "booking_confirmed", locale: "en", channel: "email", id: "2" },
    { key: "booking_created", locale: "es", channel: "email", id: "1" },
    { key: "booking_confirmed", locale: "es", channel: "email", id: "3" },
  ]);
  assert.deepEqual(
    grouped.map((group) => ({
      key: group.key,
      locale: group.locale,
      ids: group.entries.map((entry) => entry.id),
    })),
    [
      { key: "booking_confirmed", locale: "en", ids: ["2"] },
      { key: "booking_confirmed", locale: "es", ids: ["3"] },
      { key: "booking_created", locale: "es", ids: ["1"] },
    ],
  );
  assert.equal(formatNotificationDateTime(null), "—");
  assert.equal(formatNotificationDateTime("no-es-fecha"), "—");
  const formatted = formatNotificationDateTime(
    new Date("2027-01-02T03:04:00.000Z"),
    "UTC",
    "en-GB",
  );
  assert.match(formatted, /2027/);
  assert.match(formatted, /03:04/);
});
