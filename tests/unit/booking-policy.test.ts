import assert from "node:assert/strict";
import test from "node:test";

import {
  readPolicyOverrides,
  resolveBookingPolicy,
} from "../../src/domain/booking-policy";

const base = {
  allowCancellation: true,
  allowRescheduling: true,
  cancellationMinutes: 60,
  reschedulingMinutes: 30,
};

test("política de reserva: intersección más exigente y overrides válidos", () => {
  const policy = resolveBookingPolicy({
    settings: base,
    overrides: [
      { allowCancellation: true, cancellationMinutes: 120, unknown: 1 },
      { allowRescheduling: false, reschedulingMinutes: 90 },
    ],
  });
  assert.equal(policy.allowCancellation, true);
  assert.equal(policy.cancellationMinutes, 120);
  assert.equal(policy.allowRescheduling, false);
  assert.equal(policy.reschedulingMinutes, 90);

  // Un pack/override nunca puede relajar la base.
  const relaxed = resolveBookingPolicy({
    settings: { ...base, allowCancellation: false },
    overrides: [{ allowCancellation: true, cancellationMinutes: 5 }],
  });
  assert.equal(relaxed.allowCancellation, false);
  assert.equal(relaxed.cancellationMinutes, 60);
});

test("overrides inválidos se ignoran campo a campo sin romper la política", () => {
  assert.deepEqual(readPolicyOverrides(null), {});
  assert.deepEqual(readPolicyOverrides([1, 2]), {});
  assert.deepEqual(
    readPolicyOverrides({
      allowCancellation: "false",
      cancellationMinutes: -5,
      reschedulingMinutes: 1.5,
    }),
    {},
  );
  assert.deepEqual(
    readPolicyOverrides({
      allowCancellation: false,
      cancellationMinutes: 0,
    }),
    { allowCancellation: false, cancellationMinutes: 0 },
  );
  const policy = resolveBookingPolicy({
    settings: base,
    overrides: [{ cancellationMinutes: -10, allowRescheduling: "no" }],
  });
  assert.deepEqual(policy, base);
});
