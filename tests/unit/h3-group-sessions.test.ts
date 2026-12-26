import assert from "node:assert/strict";
import test from "node:test";

import { computeGroupSessionPrice } from "../../src/domain/group-sessions";
import { fitsSharedCapacity, maxSimultaneousUsage } from "../../src/domain/capacity";

test("H3 sesiones: precio por plaza multiplica y fijo de grupo no cambia", () => {
  assert.equal(
    computeGroupSessionPrice({ priceMode: "per_place", priceCents: 1500, seatsCount: 3 }),
    4500,
  );
  assert.equal(
    computeGroupSessionPrice({ priceMode: "fixed", priceCents: 6000, seatsCount: 4 }),
    6000,
  );
  assert.throws(() =>
    computeGroupSessionPrice({ priceMode: "per_place", priceCents: 1500, seatsCount: 0 }),
  );
});

test("H3 recursos shared: máximo simultáneo por barrido (no suma de intersecciones)", () => {
  const usages = [
    { start: new Date("2027-04-01T09:00:00Z"), end: new Date("2027-04-01T11:00:00Z"), quantity: 2 },
    { start: new Date("2027-04-01T10:00:00Z"), end: new Date("2027-04-01T12:00:00Z"), quantity: 2 },
  ];
  // Pico simultáneo 4 a las 10:00-11:00; suma ingenua de intervalos sería 4 también,
  // pero un tercer uso 09:00-12:00 de cantidad 2 sí debe rechazarse con C=4.
  assert.equal(maxSimultaneousUsage(usages), 4);
  assert.equal(
    fitsSharedCapacity({
      existing: usages,
      candidate: {
        start: new Date("2027-04-01T09:30:00Z"),
        end: new Date("2027-04-01T10:30:00Z"),
        quantity: 1,
      },
      capacity: 4,
    }),
    false,
  );
  // Uso disjunto en el tiempo no suma aunque sus intervalos globales se solapen con el rango total.
  assert.equal(
    fitsSharedCapacity({
      existing: usages,
      candidate: {
        start: new Date("2027-04-01T08:00:00Z"),
        end: new Date("2027-04-01T09:00:00Z"),
        quantity: 4,
      },
      capacity: 4,
    }),
    true,
  );
});
