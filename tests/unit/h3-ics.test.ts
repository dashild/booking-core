import assert from "node:assert/strict";
import test from "node:test";

import {
  bookingStatusToIcsStatus,
  escapeIcsText,
  foldIcsLine,
  formatIcsUtc,
  generateIcs,
} from "../../src/domain/ics";

test("H3 ICS: escape RFC 5545 y plegado a 75 octetos sin romper UTF-8", () => {
  assert.equal(escapeIcsText("Corte; color, brillo\\fácil\nlínea"), "Corte\\; color\\, brillo\\\\fácil\\nlínea");
  const long = `DESCRIPTION:${"ñ".repeat(100)}`;
  const folded = foldIcsLine(long);
  const lines = folded.split("\r\n");
  for (const line of lines) {
    assert.ok(Buffer.byteLength(line, "utf8") <= 75);
  }
  // Al desplegar se recupera la línea original.
  const unfolded = lines
    .map((line, index) => (index === 0 ? line : line.slice(1)))
    .join("");
  assert.equal(unfolded, long);
});

test("H3 ICS: fechas UTC, UID estable, SEQUENCE y STATUS:CANCELLED", () => {
  assert.equal(formatIcsUtc(new Date("2027-05-04T09:15:30Z")), "20270504T091530Z");
  assert.equal(bookingStatusToIcsStatus("cancelled"), "CANCELLED");
  assert.equal(bookingStatusToIcsStatus("expired"), "CANCELLED");
  assert.equal(bookingStatusToIcsStatus("confirmed"), "CONFIRMED");
  assert.equal(bookingStatusToIcsStatus("pending"), "TENTATIVE");
  const ics = generateIcs({
    locale: "es",
    events: [
      {
        uid: "booking-abc@booking-core",
        startsAt: new Date("2027-05-04T09:00:00Z"),
        endsAt: new Date("2027-05-04T09:30:00Z"),
        sequence: 3,
        status: "CANCELLED",
        summary: "Corte — Barbería, S.L.",
        description: "Referencia: BK-1\nCita cancelada",
        location: "Calle Mayor 1, Madrid",
        stamp: new Date("2027-05-01T10:00:00Z"),
      },
    ],
  });
  assert.match(ics, /BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /UID:booking-abc@booking-core/);
  assert.match(ics, /DTSTART:20270504T090000Z/);
  assert.match(ics, /DTEND:20270504T093000Z/);
  assert.match(ics, /SEQUENCE:3/);
  assert.match(ics, /STATUS:CANCELLED/);
  assert.match(ics, /SUMMARY:Corte — Barbería\\, S\.L\./);
  assert.match(ics, /DESCRIPTION:Referencia: BK-1\\nCita cancelada/);
  assert.match(ics, /DTSTAMP:20270501T100000Z/);
  assert.ok(ics.endsWith("\r\n"));
});

test("H3 ICS: i18n inglés cambia PRODID sin exponer datos de cliente", () => {
  const ics = generateIcs({
    locale: "en",
    events: [
      {
        uid: "booking-x@booking-core",
        startsAt: new Date("2027-05-04T09:00:00Z"),
        endsAt: new Date("2027-05-04T09:30:00Z"),
        sequence: 1,
        status: "CONFIRMED",
        summary: "Cut — Shop",
      },
    ],
  });
  assert.match(ics, /PRODID:-\/\/Booking Core\/\/Booking Core 1\.0\/\/EN/);
  assert.doesNotMatch(ics, /telefono|@example\.test/i);
});
