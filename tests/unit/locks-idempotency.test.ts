import assert from "node:assert/strict";
import test from "node:test";

import {
  hashIdempotencyRequest,
  IDEMPOTENCY_TTL_MS,
} from "../../src/domain/idempotency";
import { orderOccupancyScopes } from "../../src/domain/locks";

test("locks: orden canónico por tipo e id", () => {
  const ordered = orderOccupancyScopes([
    { type: "GroupSession", id: "g1" },
    { type: "Resource", id: "r2" },
    { type: "Staff", id: "s2" },
    { type: "ResourceGroup", id: "rg1" },
    { type: "Staff", id: "s1" },
    { type: "Resource", id: "r1" },
  ]);
  assert.deepEqual(ordered, [
    { type: "Staff", id: "s1" },
    { type: "Staff", id: "s2" },
    { type: "Resource", id: "r1" },
    { type: "Resource", id: "r2" },
    { type: "ResourceGroup", id: "rg1" },
    { type: "GroupSession", id: "g1" },
  ]);
});

test("idempotencia: hash estable ante orden de claves y sensible a cambios", () => {
  const first = hashIdempotencyRequest({ a: 1, b: { c: 2, d: 3 } });
  const reordered = hashIdempotencyRequest({ b: { d: 3, c: 2 }, a: 1 });
  assert.equal(first, reordered);
  assert.equal(first.length, 64);
  assert.notEqual(first, hashIdempotencyRequest({ a: 1, b: { c: 2, d: 4 } }));
  assert.notEqual(
    hashIdempotencyRequest({ date: new Date("2026-01-01T00:00:00Z") }),
    hashIdempotencyRequest({ date: new Date("2026-01-01T00:01:00Z") }),
  );
  assert.equal(IDEMPOTENCY_TTL_MS, 86_400_000);
});
