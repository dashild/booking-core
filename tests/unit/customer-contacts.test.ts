import assert from "node:assert/strict";
import test from "node:test";

import {
  canBlockCustomerOnline,
  isCustomerOnlineBlocked,
} from "../../src/domain/customer-contacts";

test("bloqueo online respeta vigencia permanente, futura y caducada", () => {
  const now = new Date("2026-12-25T12:00:00.000Z");
  const base = {
    onlineBookingBlocked: false,
    onlineBookingBlockedUntil: null,
  };
  assert.equal(isCustomerOnlineBlocked(base, now), false);
  assert.equal(
    isCustomerOnlineBlocked({ onlineBookingBlocked: true, onlineBookingBlockedUntil: null }, now),
    true,
  );
  assert.equal(
    isCustomerOnlineBlocked(
      {
        onlineBookingBlocked: true,
        onlineBookingBlockedUntil: new Date("2026-12-26T00:00:00.000Z"),
      },
      now,
    ),
    true,
  );
  assert.equal(
    isCustomerOnlineBlocked(
      {
        onlineBookingBlocked: true,
        onlineBookingBlockedUntil: new Date("2026-12-25T11:59:59.000Z"),
      },
      now,
    ),
    false,
  );
});

test("solo propietarios y recepción pueden gestionar el bloqueo online", () => {
  assert.equal(canBlockCustomerOnline(["owner"]), true);
  assert.equal(canBlockCustomerOnline(["receptionist"]), true);
  assert.equal(canBlockCustomerOnline(["staff"]), false);
  assert.equal(canBlockCustomerOnline(["customer"]), false);
  assert.equal(canBlockCustomerOnline([]), false);
  assert.equal(canBlockCustomerOnline(undefined), false);
});
