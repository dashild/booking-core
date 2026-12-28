import assert from "node:assert/strict";
import test from "node:test";

import {
  calculateAvailability,
  localTimeToInstant,
  type AvailabilityInput,
} from "../../src/domain/availability";

const service = { id: "svc", durationMinutes: 30, bufferAfterMinutes: 10 };
const staff = { id: "s1", serviceIds: new Set(["svc"]) };
const monday = "2026-07-06";
const business = [{ dayOfWeek: 1, opensMinute: 9 * 60, closesMinute: 13 * 60 }];
const baseSettings = {
  timezone: "Europe/Madrid",
  slotMinutes: 15,
  minLeadMinutes: 60,
  maxLeadDays: 30,
  gapMinutes: 0,
};
function input(overrides: Partial<AvailabilityInput> = {}): AvailabilityInput {
  return {
    date: monday,
    service,
    staff: [staff],
    businessHours: business,
    settings: baseSettings,
    now: new Date("2026-07-06T06:00:00Z"),
    allocations: [],
    gaps: [],
    absences: [],
    blocks: [],
    closures: [],
    ...overrides,
  };
}
const times = (slots: ReturnType<typeof calculateAvailability>) =>
  slots.map((slot) => slot.startsAt.toISOString());

test("calcula franjas en la zona horaria del negocio con duración y margen", () => {
  const slots = calculateAvailability(input());
  assert.equal(slots.length, 14);
  assert.equal(slots[0].startsAt.toISOString(), "2026-07-06T07:00:00.000Z");
  assert.equal(slots.at(-1)?.startsAt.toISOString(), "2026-07-06T10:15:00.000Z");
  assert.equal(slots[0].occupiedUntil.toISOString(), "2026-07-06T07:40:00.000Z");
});

test("respeta horarios partidos", () => {
  const slots = calculateAvailability(
    input({
      businessHours: [
        { dayOfWeek: 1, opensMinute: 9 * 60, closesMinute: 12 * 60 },
        { dayOfWeek: 1, opensMinute: 15 * 60, closesMinute: 19 * 60 },
      ],
    }),
  );
  assert.ok(slots.some((slot) => slot.startsAt.toISOString() === "2026-07-06T13:00:00.000Z"));
  assert.ok(!slots.some((slot) => slot.startsAt.getTime() >= Date.parse("2026-07-06T10:00:00Z") && slot.startsAt.getTime() < Date.parse("2026-07-06T13:00:00Z")));
  assert.ok(slots.every((slot) => {
    const ms = slot.startsAt.getTime();
    return (ms >= Date.parse("2026-07-06T07:00:00Z") && ms < Date.parse("2026-07-06T10:00:00Z"))
      || (ms >= Date.parse("2026-07-06T13:00:00Z") && ms < Date.parse("2026-07-06T17:00:00Z"));
  }));
});

test("excluye allocations activas y gaps no liberados; sin ellos el hueco queda libre", () => {
  const occupied = {
    staffId: "s1",
    startsAt: new Date("2026-07-06T08:00:00Z"),
    endsAt: new Date("2026-07-06T08:40:00Z"),
  };
  const active = times(calculateAvailability(input({ allocations: [occupied] })));
  assert.ok(!active.includes("2026-07-06T07:30:00.000Z"));
  assert.ok(!active.includes("2026-07-06T08:00:00.000Z"));
  assert.ok(active.includes("2026-07-06T08:45:00.000Z"));
  // Una allocation liberada no llega al motor: sin ella el hueco vuelve.
  const released = times(calculateAvailability(input({ allocations: [] })));
  assert.ok(released.includes("2026-07-06T08:00:00.000Z"));
  // Un BookingGap no liberado bloquea igual que una allocation activa.
  const gapped = times(calculateAvailability(input({ gaps: [occupied] })));
  assert.ok(!gapped.includes("2026-07-06T08:00:00.000Z"));
});

test("permite simultáneamente profesionales distintos y respeta su schedule", () => {
  const slots = calculateAvailability(
    input({
      staff: [
        staff,
        { id: "s2", serviceIds: new Set(["svc"]), weeklyHours: [{ dayOfWeek: 1, opensMinute: 600, closesMinute: 660 }] },
      ],
    }),
  );
  assert.ok(slots.some((slot) => slot.staffId === "s1" && slot.startsAt.toISOString() === "2026-07-06T08:00:00.000Z"));
  assert.ok(slots.some((slot) => slot.staffId === "s2" && slot.startsAt.toISOString() === "2026-07-06T08:00:00.000Z"));
  assert.ok(slots.filter((slot) => slot.staffId === "s2").every((slot) => slot.startsAt.getUTCHours() < 9));
  const unavailable = calculateAvailability(input({ staff: [{ ...staff, serviceIds: new Set(["other"]) }] }));
  assert.equal(unavailable.length, 0);
});

test("excluye descansos, ausencias, bloqueos, cierres y servicio no asignado", () => {
  const slots = calculateAvailability(
    input({
      absences: [{ staffId: "s1", startsAt: new Date("2026-07-06T07:00:00Z"), endsAt: new Date("2026-07-06T07:45:00Z") }],
      blocks: [{ staffId: null, startsAt: new Date("2026-07-06T09:00:00Z"), endsAt: new Date("2026-07-06T09:30:00Z") }],
      closures: [{ startsAt: new Date("2026-07-06T10:00:00Z"), endsAt: new Date("2026-07-06T10:30:00Z") }],
      staff: [{ id: "s1", serviceIds: new Set(["svc"]), weeklyHours: [{ dayOfWeek: 2, opensMinute: 600, closesMinute: 660 }] }],
    }),
  );
  assert.equal(slots.length, 0);
});

test("excluye huecos que no cumplen duración más margen, antelación y fecha máxima", () => {
  const slots = calculateAvailability(
    input({ now: new Date("2026-07-06T07:05:00Z"), settings: { ...baseSettings, minLeadMinutes: 60 }, service: { ...service, durationMinutes: 240 } }),
  );
  assert.ok(slots.every((slot) => slot.startsAt >= new Date("2026-07-06T08:05:00Z")));
  assert.equal(slots.length, 0);
  const late = calculateAvailability(input({ settings: { ...baseSettings, maxLeadDays: 1 } }));
  assert.equal(late.length, 14);
  const outside = calculateAvailability(input({ now: new Date("2026-07-04T07:05:00Z"), settings: { ...baseSettings, maxLeadDays: 1 } }));
  assert.equal(outside.length, 0);
});

test("conversión de hora local a UTC y cambio de horario de verano", () => {
  assert.equal(localTimeToInstant("2026-07-06", 9 * 60, "Europe/Madrid").toISOString(), "2026-07-06T07:00:00.000Z");
  assert.equal(localTimeToInstant("2026-01-05", 9 * 60, "Europe/Madrid").toISOString(), "2026-01-05T08:00:00.000Z");
  const slots = calculateAvailability(
    input({
      date: "2026-10-25",
      now: new Date("2026-10-24T00:00:00Z"),
      businessHours: [{ dayOfWeek: 0, opensMinute: 60, closesMinute: 240 }],
      service: { id: "svc", durationMinutes: 60, bufferAfterMinutes: 0 },
      settings: { ...baseSettings, slotMinutes: 60, minLeadMinutes: 0 },
      staff: [{ id: "s1", serviceIds: new Set(["svc"]), weeklyHours: [] }],
    }),
  );
  assert.deepEqual(times(slots), [
    "2026-10-24T23:00:00.000Z",
    "2026-10-25T00:00:00.000Z",
    "2026-10-25T01:00:00.000Z",
    "2026-10-25T02:00:00.000Z",
  ]);
});


test("márgenes Bpre/Bpost/G estrictos: nunca se recortan fuera de la ventana", () => {
  const slots = calculateAvailability(
    input({
      service: {
        id: "svc",
        durationMinutes: 30,
        bufferBeforeMinutes: 10,
        bufferAfterMinutes: 10,
      },
      settings: { ...baseSettings, gapMinutes: 5, minLeadMinutes: 0 },
    }),
  );
  // Ventana 09:00-13:00: 09:00 no cabe porque Bpre=10 saldría a las 08:50.
  assert.equal(slots[0].startsAt.toISOString(), "2026-07-06T07:15:00.000Z");
  assert.equal(slots[0].occupiedFrom.toISOString(), "2026-07-06T07:05:00.000Z");
  assert.equal(slots[0].allocationUntil.toISOString(), "2026-07-06T07:55:00.000Z");
  assert.equal(slots[0].occupiedUntil.toISOString(), "2026-07-06T08:00:00.000Z");
  assert.equal(slots.at(-1)?.startsAt.toISOString(), "2026-07-06T10:15:00.000Z");
  assert.equal(slots.at(-1)?.occupiedUntil.toISOString(), "2026-07-06T11:00:00.000Z");
  assert.ok(slots.every((slot) => slot.occupiedUntil <= new Date("2026-07-06T11:00:00.000Z")));
  assert.ok(slots.every((slot) => slot.occupiedFrom >= new Date("2026-07-06T07:00:00.000Z")));
});

test("valores efectivos por profesional: override de duración/buffers en el motor", () => {
  const slots = calculateAvailability(
    input({
      staff: [
        staff,
        {
          id: "s2",
          serviceIds: new Set(["svc"]),
          service: {
            durationMinutes: 60,
            bufferBeforeMinutes: 15,
            bufferAfterMinutes: 0,
          },
        },
      ],
      settings: { ...baseSettings, minLeadMinutes: 0 },
    }),
  );
  const s2 = slots.filter((slot) => slot.staffId === "s2");
  assert.ok(s2.length > 0);
  assert.equal(s2[0].occupiedUntil.getTime() - s2[0].startsAt.getTime(), 60 * 60_000);
  assert.equal(s2[0].startsAt.getTime() - s2[0].occupiedFrom.getTime(), 15 * 60_000);
  assert.ok(
    slots.some(
      (slot) =>
        slot.staffId === "s1" &&
        slot.startsAt.toISOString() === "2026-07-06T07:00:00.000Z",
    ),
  );
});

test("holds y allocations entran en la ocupación del motor", () => {
  const slot = new Date("2026-07-06T08:00:00Z");
  const byHold = calculateAvailability(
    input({
      holds: [
        {
          staffId: null,
          startsAt: new Date("2026-07-06T08:00:00Z"),
          endsAt: new Date("2026-07-06T08:45:00Z"),
        },
      ],
    }),
  );
  assert.ok(!times(byHold).includes(slot.toISOString()));
  const byAllocation = calculateAvailability(
    input({
      allocations: [
        {
          staffId: "s1",
          startsAt: new Date("2026-07-06T07:45:00Z"),
          endsAt: new Date("2026-07-06T08:30:00Z"),
        },
      ],
    }),
  );
  assert.ok(!times(byAllocation).includes(slot.toISOString()));
});

test("DST primavera: hora inexistente se desplaza de forma compatible", () => {
  assert.equal(
    localTimeToInstant("2026-03-29", 2 * 60 + 30, "Europe/Madrid").toISOString(),
    "2026-03-29T01:30:00.000Z",
  );
  assert.equal(
    localTimeToInstant("2026-03-29", 3 * 60, "Europe/Madrid").toISOString(),
    "2026-03-29T01:00:00.000Z",
  );
});
