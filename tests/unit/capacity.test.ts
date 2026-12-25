import assert from "node:assert/strict";
import test from "node:test";

import {
  fitsSharedCapacity,
  maxSimultaneousUsage,
} from "../../src/domain/capacity";

test("capacidad shared: máximo simultáneo por barrido, no suma de intersecciones", () => {
  const existing = [
    { start: "2026-07-06T09:00:00Z", end: "2026-07-06T10:00:00Z", quantity: 1 },
    { start: "2026-07-06T10:30:00Z", end: "2026-07-06T11:30:00Z", quantity: 1 },
  ].map((entry) => ({
    start: new Date(entry.start),
    end: new Date(entry.end),
    quantity: entry.quantity,
  }));
  const candidate = {
    start: new Date("2026-07-06T09:30:00Z"),
    end: new Date("2026-07-06T11:00:00Z"),
    quantity: 1,
  };
  // El ejemplo del ADR: A+B+C sumaría 3 intersecciones pero el máximo es 2.
  assert.equal(
    fitsSharedCapacity({ existing, candidate, capacity: 2 }),
    true,
  );
  assert.equal(
    fitsSharedCapacity({ existing, candidate, capacity: 1 }),
    false,
  );
  assert.equal(maxSimultaneousUsage([...existing, candidate]), 2);
});

test("capacidad shared: intervalos semiabiertos (fin antes que inicio en el mismo instante)", () => {
  const usages = [
    { start: 0, end: 60, quantity: 2 },
    { start: 60, end: 120, quantity: 2 },
  ];
  assert.equal(maxSimultaneousUsage(usages), 2);
  assert.equal(
    fitsSharedCapacity({
      existing: [{ start: 0, end: 60, quantity: 1 }],
      candidate: { start: 60, end: 120, quantity: 1 },
      capacity: 1,
    }),
    true,
  );
  assert.equal(
    fitsSharedCapacity({
      existing: [{ start: 0, end: 120, quantity: 1 }],
      candidate: { start: 30, end: 90, quantity: 2 },
      capacity: 2,
    }),
    false,
  );
  assert.throws(() => maxSimultaneousUsage([{ start: 10, end: 10, quantity: 1 }]));
  assert.throws(() => maxSimultaneousUsage([{ start: 0, end: 10, quantity: 0 }]));
  assert.throws(() => fitsSharedCapacity({ existing: [], candidate: { start: 0, end: 1, quantity: 1 }, capacity: 0 }));
});
