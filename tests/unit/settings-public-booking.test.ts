import assert from "node:assert/strict";
import test from "node:test";

import { bookingSettingsError, bookingSettingsSchema } from "../../src/domain/settings";
import {
  formatFieldOptionsInput,
  parseFieldOptionsInput,
  parseFieldValueInput,
  readFieldOptions,
} from "../../src/lib/customer-extension-format";

const legacyBookingInput = {
  onlineBooking: false,
  allowGuests: true,
  publicRegistration: false,
  autoConfirm: false,
  requireGuestVerification: false,
  guestVerificationMethod: "link",
  allowStaffSelection: true,
  allowStaffAssignment: true,
  allowStaffOtherAgendas: false,
  allowCancellation: false,
  allowRescheduling: false,
  cancellationMinutes: 60,
  reschedulingMinutes: 60,
  slotMinutes: 15,
  minLeadMinutes: 60,
  maxLeadDays: 30,
  gapMinutes: 0,
  confirmationMessage: "",
};

test("bookingSettingsSchema: retrocompatibilidad con modalidad both y terceros desactivados", () => {
  const parsed = bookingSettingsSchema.safeParse(legacyBookingInput);
  assert.equal(parsed.success, true);
  if (!parsed.success) return;
  assert.equal(parsed.data.publicBookingMode, "both");
  assert.equal(parsed.data.allowThirdPartyBookings, false);

  const explicit = bookingSettingsSchema.safeParse({
    ...legacyBookingInput,
    publicBookingMode: "registered",
    allowThirdPartyBookings: true,
  });
  assert.equal(explicit.success, true);
  if (!explicit.success) return;
  assert.equal(explicit.data.publicBookingMode, "registered");
  assert.equal(explicit.data.allowThirdPartyBookings, true);

  const invalid = bookingSettingsSchema.safeParse({
    ...legacyBookingInput,
    publicBookingMode: "private",
  });
  assert.equal(invalid.success, false);
});

test("bookingSettingsError: modalidad solo invitados requiere permitir invitados", () => {
  const base = bookingSettingsSchema.parse(legacyBookingInput);
  assert.match(
    bookingSettingsError(
      {
        ...base,
        onlineBooking: true,
        allowGuests: false,
        publicRegistration: true,
        publicBookingMode: "guests",
      },
      true,
    ) ?? "",
    /solo invitados requiere permitir reservas de invitados/,
  );
  assert.equal(
    bookingSettingsError(
      {
        ...base,
        onlineBooking: true,
        allowGuests: true,
        publicBookingMode: "guests",
      },
      true,
    ),
    null,
  );
});

test("bookingSettingsError: modalidad solo registrados permite reservas sin invitados ni registro público", () => {
  const base = bookingSettingsSchema.parse(legacyBookingInput);
  assert.equal(
    bookingSettingsError(
      {
        ...base,
        onlineBooking: true,
        allowGuests: false,
        publicRegistration: false,
        publicBookingMode: "registered",
      },
      true,
    ),
    null,
  );
  assert.match(
    bookingSettingsError(
      {
        ...base,
        onlineBooking: true,
        allowGuests: false,
        publicRegistration: false,
        publicBookingMode: "both",
      },
      true,
    ) ?? "",
    /activa el registro público/,
  );
  assert.match(
    bookingSettingsError(
      {
        ...base,
        onlineBooking: true,
        allowGuests: true,
        publicBookingMode: "both",
      },
      false,
    ) ?? "",
    /franja de apertura/,
  );
});

test("helpers de formulario de campos personalizados: opciones y valores tipados", () => {
  const options = parseFieldOptionsInput(
    "pequeno|Pequeño|Small\ngrande|Grande\nsolo",
  );
  assert.deepEqual(options, [
    { value: "pequeno", label: { es: "Pequeño", en: "Small" } },
    { value: "grande", label: { es: "Grande" } },
    { value: "solo", label: { es: "solo" } },
  ]);
  const display = readFieldOptions(options);
  assert.deepEqual(display, [
    { value: "pequeno", labelEs: "Pequeño", labelEn: "Small" },
    { value: "grande", labelEs: "Grande", labelEn: "" },
    { value: "solo", labelEs: "solo", labelEn: "" },
  ]);
  assert.equal(
    formatFieldOptionsInput(options),
    "pequeno|Pequeño|Small\ngrande|Grande\nsolo",
  );
  assert.equal(parseFieldValueInput("text", "  hola "), "hola");
  assert.equal(parseFieldValueInput("number", "42"), 42);
  assert.equal(parseFieldValueInput("boolean", "false"), false);
  assert.equal(parseFieldValueInput("boolean", "true"), true);
  assert.equal(parseFieldValueInput("date", ""), null);
});
