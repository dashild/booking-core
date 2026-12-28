import assert from "node:assert/strict";
import test from "node:test";

import {
  describeLeadMinutes,
  getCustomerBookingActions,
} from "../../src/domain/customer-bookings";
import { statePairForDisplayStatus } from "../../src/domain/booking-status-view";

const now = new Date("2026-12-22T10:00:00.000Z");
const enabled = {
  allowCancellation: true,
  allowRescheduling: true,
  cancellationMinutes: 60,
  reschedulingMinutes: 120,
};

test("permite cancelar y reprogramar dentro de plazo con la configuración activa", () => {
  const actions = getCustomerBookingActions(
    {
      ...statePairForDisplayStatus("confirmed"),
      startsAt: new Date(now.getTime() + 180 * 60_000),
    },
    enabled,
    now,
  );
  assert.equal(actions.canCancel, true);
  assert.equal(actions.canReschedule, true);
  assert.equal(actions.cancelBlockedReason, null);
  assert.equal(actions.rescheduleBlockedReason, null);
});

test("bloquea acciones si están desactivadas, fuera de plazo o en estados finales", () => {
  const disabled = getCustomerBookingActions(
    {
      ...statePairForDisplayStatus("pending"),
      startsAt: new Date(now.getTime() + 24 * 60 * 60_000),
    },
    { ...enabled, allowCancellation: false, allowRescheduling: false },
    now,
  );
  assert.equal(disabled.canCancel, false);
  assert.equal(disabled.canReschedule, false);

  const tooLate = getCustomerBookingActions(
    {
      ...statePairForDisplayStatus("confirmed"),
      startsAt: new Date(now.getTime() + 90 * 60_000),
    },
    enabled,
    now,
  );
  assert.equal(tooLate.canCancel, true);
  assert.equal(tooLate.canReschedule, false);
  assert.match(tooLate.rescheduleBlockedReason ?? "", /2 horas/);

  for (const status of ["cancelled", "completed", "no_show", "in_progress"] as const) {
    const actions = getCustomerBookingActions(
      {
        ...statePairForDisplayStatus(status),
        startsAt: new Date(now.getTime() + 24 * 60 * 60_000),
      },
      enabled,
      now,
    );
    assert.equal(actions.canCancel, false);
    assert.equal(actions.canReschedule, false);
  }
});

test("formatea la antelación mínima en días, horas o minutos", () => {
  assert.equal(describeLeadMinutes(1440), "1 día");
  assert.equal(describeLeadMinutes(2880), "2 días");
  assert.equal(describeLeadMinutes(120), "2 horas");
  assert.equal(describeLeadMinutes(90), "90 minutos");
  assert.equal(describeLeadMinutes(0), "sin antelación mínima");
});
