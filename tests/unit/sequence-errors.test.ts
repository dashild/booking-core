import assert from "node:assert/strict";
import test from "node:test";

import { isExclusionViolation } from "../../src/domain/db-errors";
import { sequenceItems } from "../../src/domain/sequence";

test("secuencia de items: encadenado con Bpre/Bpost y envelope con G", () => {
  const result = sequenceItems({
    firstStart: new Date("2026-07-06T09:00:00.000Z"),
    gapMinutes: 5,
    items: [
      { durationMinutes: 30, bufferBeforeMinutes: 10, bufferAfterMinutes: 10 },
      { durationMinutes: 45, bufferBeforeMinutes: 5, bufferAfterMinutes: 15 },
    ],
  });
  assert.equal(result.items.length, 2);
  assert.equal(result.items[0].startsAt.toISOString(), "2026-07-06T09:10:00.000Z");
  assert.equal(result.items[0].endsAt.toISOString(), "2026-07-06T09:40:00.000Z");
  assert.equal(result.items[0].occupiedFrom.toISOString(), "2026-07-06T09:00:00.000Z");
  assert.equal(result.items[0].allocationUntil.toISOString(), "2026-07-06T09:50:00.000Z");
  // Siguiente inicio = fin anterior + Bpost anterior + Bpre siguiente.
  assert.equal(result.items[1].startsAt.toISOString(), "2026-07-06T09:55:00.000Z");
  assert.equal(result.items[1].endsAt.toISOString(), "2026-07-06T10:40:00.000Z");
  assert.equal(result.items[1].allocationUntil.toISOString(), "2026-07-06T10:55:00.000Z");
  assert.equal(result.envelopeFrom.toISOString(), "2026-07-06T09:00:00.000Z");
  assert.equal(result.envelopeUntil.toISOString(), "2026-07-06T11:00:00.000Z");
  assert.throws(() => sequenceItems({ firstStart: new Date(), gapMinutes: 0, items: [] }));
  assert.throws(() =>
    sequenceItems({
      firstStart: new Date(),
      gapMinutes: 0,
      items: [{ durationMinutes: 0 }],
    }),
  );
});

test("detección de exclusión por SQLSTATE estructurado, no por texto", () => {
  assert.equal(
    isExclusionViolation({
      code: "P2039",
      meta: {
        driverAdapterError: {
          cause: { code: "23P01", message: "whatever constraint name" },
        },
      },
    }),
    true,
  );
  assert.equal(
    isExclusionViolation({
      code: "P2039",
      meta: {
        driverAdapterError: {
          cause: { originalCode: "23P01" },
        },
      },
    }),
    true,
  );
  assert.equal(
    isExclusionViolation(new Error("StaffAllocation_staff_no_overlap")),
    false,
  );
  assert.equal(
    isExclusionViolation(
      new Error("ResourceExclusiveAllocation_resource_no_overlap"),
    ),
    false,
  );
  assert.equal(
    isExclusionViolation({
      meta: { driverAdapterError: { cause: { code: "23514" } } },
    }),
    false,
  );
});
