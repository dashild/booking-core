import assert from "node:assert/strict";
import test from "node:test";

import { allowedNextStatuses, canTransitionBooking } from "../../src/domain/booking-status";
import { getCalendarFetchRange } from "../../src/domain/calendar";
import { normalizeOptionalEmail, normalizePhone } from "../../src/domain/phone";
import { mergePanelAppearance, readPanelAppearance } from "../../src/domain/panel-appearance";
import { bookingSettingsError, DEFAULT_LABELS, generalSettingsSchema, readLabels } from "../../src/domain/settings";

test("normaliza teléfonos de forma consistente y rechaza valores inválidos", () => {
  assert.equal(normalizePhone("600 12 34 56"), "600123456");
  assert.equal(normalizePhone("(600) 12-34-56"), "600123456");
  assert.equal(normalizePhone("00 34 600 123 456"), "+34600123456");
  assert.equal(normalizePhone("+34 600 123 456"), "+34600123456");
  assert.equal(normalizePhone("12"), null);
  assert.equal(normalizePhone("600-ABC"), null);
  assert.equal(normalizeOptionalEmail("  A@Example.TEST "), "a@example.test");
  assert.equal(normalizeOptionalEmail(""), null);
});

test("las transiciones de reserva no permiten saltos inválidos", () => {
  assert.equal(canTransitionBooking("pending", "confirmed"), true);
  assert.equal(canTransitionBooking("pending", "completed"), false);
  assert.equal(canTransitionBooking("confirmed", "in_progress"), true);
  assert.equal(canTransitionBooking("in_progress", "completed"), true);
  assert.equal(canTransitionBooking("completed", "cancelled"), false);
  assert.deepEqual(allowedNextStatuses("cancelled"), []);
  assert.equal(canTransitionBooking("confirmed", "no_show"), true);
});

test("el rango del calendario cubre la rejilla mensual y la agenda próxima", () => {
  const range = getCalendarFetchRange("2026-12-18", "Europe/Madrid");
  assert.equal(range.start.toISOString(), "2026-11-23T23:00:00.000Z");
  assert.equal(range.end.toISOString(), "2027-01-31T23:00:00.000Z");

  const endOfMonth = getCalendarFetchRange("2026-12-31", "Europe/Madrid");
  assert.ok(endOfMonth.start <= new Date("2026-11-23T23:00:00.000Z"));
  assert.ok(endOfMonth.end >= new Date("2027-02-13T00:00:00.000Z"));
});

test("valida combinaciones de configuración de reservas", () => {
  const valid = {
    onlineBooking: true,
    allowGuests: true,
    publicRegistration: false,
    autoConfirm: false,
    requireGuestVerification: false,
    guestVerificationMethod: "link" as const,
    allowStaffSelection: true,
    allowStaffAssignment: true,
    allowCancellation: false,
    allowRescheduling: false,
    cancellationMinutes: 1440,
    reschedulingMinutes: 1440,
    slotMinutes: 15,
    minLeadMinutes: 60,
    maxLeadDays: 30,
    gapMinutes: 0,
    allowStaffOtherAgendas: false,
    confirmationMessage: "",
  };
  assert.equal(bookingSettingsError(valid, true), null);
  assert.match(bookingSettingsError({ ...valid, allowGuests: false }, true) ?? "", /registro público/);
  assert.match(bookingSettingsError({ ...valid, allowStaffSelection: false, allowStaffAssignment: false }, true) ?? "", /profesional/);
  assert.match(bookingSettingsError(valid, false) ?? "", /franja/);
  assert.equal(bookingSettingsError({ ...valid, onlineBooking: false }, false), null);
  assert.deepEqual(readLabels(null), DEFAULT_LABELS);
  assert.equal(readLabels({ booking: "Cita" }).booking, DEFAULT_LABELS.booking);
});

test("normaliza campos comunes del negocio con los catálogos de Dashild", () => {
  const base = {
    name: "Norte Barbería",
    legalName: "",
    taxId: "",
    businessType: "barbershop",
    shortDescription: "",
    longDescription: "",
    logoUrl: "",
    phone: "600 123 456",
    whatsapp: "+34 600 123 456",
    email: "hola@example.test",
    address: "",
    postalCode: "",
    city: "",
    province: "",
    country: "es",
    timezone: "europe/madrid",
    locale: "es_es",
    currency: "eur",
  };
  const parsed = generalSettingsSchema.safeParse(base);
  assert.equal(parsed.success, true);
  if (parsed.success) {
    assert.equal(parsed.data.phone, "+34600123456");
    assert.equal(parsed.data.whatsapp, "+34600123456");
    assert.equal(parsed.data.country, "ES");
    assert.equal(parsed.data.timezone, "Europe/Madrid");
    assert.equal(parsed.data.locale, "es-ES");
    assert.equal(parsed.data.currency, "EUR");
  }
  assert.equal(generalSettingsSchema.safeParse({ ...base, country: "XX" }).success, false);
  assert.equal(generalSettingsSchema.safeParse({ ...base, timezone: "Mars/Olympus" }).success, false);
  assert.equal(generalSettingsSchema.safeParse({ ...base, locale: "xx-XX" }).success, false);
  assert.equal(generalSettingsSchema.safeParse({ ...base, phone: "12" }).success, false);
  assert.equal(generalSettingsSchema.safeParse({ ...base, currency: "ZZZ" }).success, false);
  assert.equal(generalSettingsSchema.safeParse({ ...base, logoUrl: "/media/abc123" }).success, true);
  assert.equal(generalSettingsSchema.safeParse({ ...base, logoUrl: "javascript:alert(1)" }).success, false);
});

test("lee y valida la apariencia del panel y conserva otras claves de appearance", () => {
  assert.deepEqual(readPanelAppearance(null), {
    mode: "system",
    primary: "indigo",
    font: "default",
    logoUrl: null,
  });
  assert.deepEqual(
    readPanelAppearance({
      panel: {
        mode: "dark",
        primary: "emerald",
        font: "inter",
        logoUrl: "/media/abc123",
      },
    }),
    { mode: "dark", primary: "emerald", font: "inter", logoUrl: "/media/abc123" },
  );
  assert.deepEqual(
    readPanelAppearance({
      panel: { mode: "neon", primary: "nope", font: "comic-sans", logoUrl: "javascript:alert(1)" },
    }),
    { mode: "system", primary: "indigo", font: "default", logoUrl: null },
  );
  assert.deepEqual(
    mergePanelAppearance(
      { palette: "legacy", panel: { old: true } },
      { mode: "light", primary: "sky", font: "roboto", logoUrl: null },
    ),
    {
      palette: "legacy",
      panel: { mode: "light", primary: "sky", font: "roboto", logoUrl: null },
    },
  );
});
