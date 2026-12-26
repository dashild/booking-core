import assert from "node:assert/strict";
import test from "node:test";

import { calculateAvailability } from "../../src/domain/availability";
import {
  allowsMarginOverflow,
  resolveEffectiveScheduleWindows,
} from "../../src/domain/h3-schedules";
import { localTimeToInstant } from "../../src/domain/time";

const baseInput = {
  date: "2027-03-10", // miércoles
  timezone: "Europe/Madrid",
  businessHours: [
    { dayOfWeek: 3, opensMinute: 540, closesMinute: 1080 }, // 09:00-18:00
  ],
};

test("H3 horarios: precedencia excepción de fecha > temporada > semanal > base", () => {
  const weekly = resolveEffectiveScheduleWindows({
    ...baseInput,
    rules: [
      {
        scopeType: "BUSINESS",
        dayOfWeek: 3,
        opensMinute: 600,
        closesMinute: 840, // 10:00-14:00
      },
    ],
  });
  assert.equal(weekly.length, 1);
  assert.equal(
    weekly[0]!.start.toISOString(),
    localTimeToInstant(baseInput.date, 600, baseInput.timezone).toISOString(),
  );

  const seasonal = resolveEffectiveScheduleWindows({
    ...baseInput,
    rules: [
      { scopeType: "BUSINESS", dayOfWeek: 3, opensMinute: 600, closesMinute: 840 },
    ],
    seasons: [
      {
        scopeType: "BUSINESS",
        startsOn: "2027-03-01",
        endsOn: "2027-03-31",
        weekly: [{ dayOfWeek: 3, opensMinute: 480, closesMinute: 720 }],
      },
    ],
  });
  assert.equal(
    seasonal[0]!.end.toISOString(),
    localTimeToInstant(baseInput.date, 720, baseInput.timezone).toISOString(),
  );

  const exception = resolveEffectiveScheduleWindows({
    ...baseInput,
    seasons: [
      {
        scopeType: "BUSINESS",
        startsOn: "2027-03-01",
        endsOn: "2027-03-31",
        weekly: [{ dayOfWeek: 3, opensMinute: 480, closesMinute: 720 }],
      },
    ],
    exceptions: [
      {
        scopeType: "BUSINESS",
        date: baseInput.date,
        kind: "open",
        opensMinute: 660,
        closesMinute: 780,
      },
    ],
  });
  assert.equal(exception.length, 1);
  assert.equal(
    exception[0]!.start.toISOString(),
    localTimeToInstant(baseInput.date, 660, baseInput.timezone).toISOString(),
  );
  assert.equal(
    exception[0]!.end.toISOString(),
    localTimeToInstant(baseInput.date, 780, baseInput.timezone).toISOString(),
  );

  // Excepción cerrada gana a temporada/regla: día sin ventanas.
  const closed = resolveEffectiveScheduleWindows({
    ...baseInput,
    rules: [
      { scopeType: "BUSINESS", dayOfWeek: 3, opensMinute: 600, closesMinute: 840 },
    ],
    exceptions: [
      { scopeType: "BUSINESS", date: baseInput.date, kind: "closed" },
    ],
  });
  assert.equal(closed.length, 0);
});

test("H3 horarios: cierres/festivos son hard-close salvo excepción positiva expresa", () => {
  const closureStart = localTimeToInstant("2027-03-10", 630, "Europe/Madrid");
  const closureEnd = localTimeToInstant("2027-03-10", 690, "Europe/Madrid");
  const withClosure = resolveEffectiveScheduleWindows({
    ...baseInput,
    closures: [{ startsAt: closureStart, endsAt: closureEnd }],
  });
  assert.equal(withClosure.length, 2);
  assert.equal(withClosure[0]!.end.toISOString(), closureStart.toISOString());
  assert.equal(withClosure[1]!.start.toISOString(), closureEnd.toISOString());

  const openException = resolveEffectiveScheduleWindows({
    ...baseInput,
    closures: [{ startsAt: closureStart, endsAt: closureEnd }],
    exceptions: [
      {
        scopeType: "BUSINESS",
        date: baseInput.date,
        kind: "open",
        opensMinute: 600,
        closesMinute: 720,
      },
    ],
  });
  // Excepción positiva expresa en fecha autoriza apertura incluso con cierre.
  assert.equal(openException.length, 1);
  assert.equal(
    openException[0]!.start.toISOString(),
    localTimeToInstant(baseInput.date, 600, "Europe/Madrid").toISOString(),
  );
});

test("H3 horarios: ausencias/bloqueos de staff siempre restan y no recortan márgenes", () => {
  const start = localTimeToInstant(baseInput.date, 600, "Europe/Madrid");
  const end = new Date(start.getTime() + 30 * 60_000);
  const occupiedFrom = new Date(start.getTime() - 5 * 60_000);
  const occupiedUntil = new Date(end.getTime() + 10 * 60_000);
  const baseAvailability = {
    date: baseInput.date,
    service: { id: "svc", durationMinutes: 30, bufferBeforeMinutes: 5, bufferAfterMinutes: 10 },
    staff: [
      {
        id: "stf",
        serviceIds: new Set(["svc"]),
        weeklyHours: baseInput.businessHours,
      },
    ],
    businessHours: baseInput.businessHours,
    settings: {
      timezone: baseInput.timezone,
      slotMinutes: 15,
      minLeadMinutes: 0,
      maxLeadDays: 365,
      gapMinutes: 0,
    },
    now: new Date("2027-03-01T09:00:00.000Z"),
    bookings: [],
    absences: [],
    blocks: [],
    closures: [],
  };
  const slots = calculateAvailability(baseAvailability);
  const slot = slots.find((row) => row.startsAt.getTime() === start.getTime());
  assert.ok(slot);
  // Bpre/Bpost completos dentro de la ventana.
  assert.equal(slot!.occupiedFrom.getTime(), occupiedFrom.getTime());
  assert.equal(slot!.occupiedUntil.getTime(), occupiedUntil.getTime());

  // Un bloqueo que pisa el margen previo descarta la franja completa.
  const blocked = calculateAvailability({
    ...baseAvailability,
    blocks: [
      {
        staffId: "stf",
        startsAt: new Date(start.getTime() - 6 * 60_000),
        endsAt: new Date(start.getTime() - 4 * 60_000),
      },
    ],
  });
  assert.equal(
    blocked.find((row) => row.startsAt.getTime() === start.getTime()),
    undefined,
  );
});

test("H3 horarios: política de overflow de márgenes configurable", () => {
  assert.equal(allowsMarginOverflow("strict", "before"), false);
  assert.equal(allowsMarginOverflow("before", "before"), true);
  assert.equal(allowsMarginOverflow("before", "after"), false);
  assert.equal(allowsMarginOverflow("after", "after"), true);
  assert.equal(allowsMarginOverflow("both", "before"), true);
  assert.equal(allowsMarginOverflow("both", "after"), true);
});

test("H3 horarios: DST determinista (hora inexistente y ambigua)", () => {
  // 2026-03-29 02:30 no existe en Europe/Madrid: disambiguation compatible
  // desplaza a la hora válida siguiente (03:30 CEST = 01:30Z).
  const springForward = localTimeToInstant("2026-03-29", 150, "Europe/Madrid");
  assert.equal(springForward.toISOString(), "2026-03-29T01:30:00.000Z");
  // 2026-10-25 02:30 es ambigua: compatible elige el primer instante (CEST 00:30Z).
  const fallBack = localTimeToInstant("2026-10-25", 150, "Europe/Madrid");
  assert.equal(fallBack.toISOString(), "2026-10-25T00:30:00.000Z");
  const fallBackLater = localTimeToInstant("2026-10-25", 150, "Europe/Madrid");
  assert.equal(fallBackLater.getTime(), fallBack.getTime());
});

test("H3 horarios: marginOverflowPolicy estricto por defecto y configurable", () => {
  const base = {
    date: "2027-03-10",
    service: { id: "svc", durationMinutes: 30, bufferBeforeMinutes: 30, bufferAfterMinutes: 30 },
    staff: [{ id: "stf", serviceIds: new Set(["svc"]) }],
    businessHours: [{ dayOfWeek: 3, opensMinute: 540, closesMinute: 1080 }],
    settings: {
      timezone: "Europe/Madrid",
      slotMinutes: 30,
      minLeadMinutes: 0,
      maxLeadDays: 365,
      gapMinutes: 0,
      marginOverflowPolicy: "strict" as const,
    },
    now: new Date("2027-03-01T09:00:00.000Z"),
    bookings: [],
    absences: [],
    blocks: [],
    closures: [],
  };
  const strictSlots = calculateAvailability(base);
  // Con estricto, el primer slot no puede recortar Bpre de 30 min antes de abrir.
  assert.equal(
    strictSlots[0]!.startsAt.toISOString(),
    localTimeToInstant("2027-03-10", 570, "Europe/Madrid").toISOString(),
  );
  const beforeSlots = calculateAvailability({
    ...base,
    settings: { ...base.settings, marginOverflowPolicy: "before" },
  });
  assert.equal(
    beforeSlots[0]!.startsAt.toISOString(),
    localTimeToInstant("2027-03-10", 540, "Europe/Madrid").toISOString(),
  );
  assert.ok(beforeSlots[0]!.occupiedFrom.getTime() < localTimeToInstant("2027-03-10", 540, "Europe/Madrid").getTime());
  // El margen posterior fuera de cierre sigue bloqueado con política "before".
  const lastBefore = beforeSlots[beforeSlots.length - 1]!;
  assert.ok(
    lastBefore.occupiedUntil.getTime() <=
      localTimeToInstant("2027-03-10", 1080, "Europe/Madrid").getTime(),
  );
});
