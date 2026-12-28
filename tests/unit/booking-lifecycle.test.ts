import assert from "node:assert/strict";
import test from "node:test";

import {
  AUDIT_EVENT_TYPES,
  bookingStatusAuditEvent,
} from "../../src/domain/audit";
import {
  plannedRangeFor,
  rangeForCorrection,
} from "../../src/domain/booking-lifecycle";
import { bookingStatusesFor } from "../../src/domain/booking-foundation";
import {
  BOOKING_STATUS_TRANSITIONS,
  FINAL_BOOKING_STATUSES,
  allowedNextStatuses,
  canTransitionBooking,
  isFinalBookingStatus,
} from "../../src/domain/booking-status";
import {
  readBookingPolicySnapshot,
  resolveEffectiveBookingPolicy,
} from "../../src/domain/booking-policy";
import { bookingSettingsSchema } from "../../src/domain/settings";

test("BC-LIFE-01: matriz central de estados y estados finales", () => {
  assert.deepEqual([...BOOKING_STATUS_TRANSITIONS.pending], [
    "confirmed",
    "cancelled",
    "expired",
  ]);
  assert.deepEqual([...BOOKING_STATUS_TRANSITIONS.confirmed], [
    "in_progress",
    "no_show",
    "cancelled",
  ]);
  assert.deepEqual([...BOOKING_STATUS_TRANSITIONS.in_progress], [
    "completed",
    "interrupted",
  ]);
  for (const terminal of FINAL_BOOKING_STATUSES) {
    assert.deepEqual([...allowedNextStatuses(terminal)], []);
    assert.equal(isFinalBookingStatus(terminal), true);
    assert.equal(canTransitionBooking(terminal, "confirmed"), false);
  }
  assert.equal(canTransitionBooking("pending", "expired"), true);
  assert.equal(canTransitionBooking("confirmed", "interrupted"), false);
  assert.equal(canTransitionBooking("in_progress", "interrupted"), true);
  assert.equal(canTransitionBooking("in_progress", "cancelled"), false);
  assert.equal(canTransitionBooking("in_progress", "no_show"), false);
  assert.equal(canTransitionBooking("pending", "in_progress"), false);
  assert.equal(isFinalBookingStatus("confirmed"), false);

  assert.deepEqual(bookingStatusesFor("interrupted"), {
    commercialStatus: "confirmed",
    fulfillmentStatus: "interrupted",
  });
  assert.deepEqual(bookingStatusesFor("expired"), {
    commercialStatus: "expired",
    fulfillmentStatus: "cancelled",
  });
  assert.equal(
    bookingStatusAuditEvent("interrupted"),
    AUDIT_EVENT_TYPES.bookingInterrupted,
  );
  assert.equal(
    bookingStatusAuditEvent("expired"),
    AUDIT_EVENT_TYPES.bookingExpired,
  );
  assert.equal(
    bookingStatusAuditEvent("completed", { corrected: true }),
    AUDIT_EVENT_TYPES.bookingStatusCorrected,
  );
});

test("BC-LIFE-01: márgenes planificados y rango real de interrupción", () => {
  const item = {
    startsAt: new Date("2027-03-08T10:00:00.000Z"),
    endsAt: new Date("2027-03-08T10:30:00.000Z"),
    bufferBeforeMinutes: 5,
    bufferAfterMinutes: 10,
    gapMinutes: 5,
    actualEndedAt: new Date("2027-03-08T10:12:00.000Z"),
  } as never;
  assert.deepEqual(plannedRangeFor(item), {
    occupiedFrom: new Date("2027-03-08T09:55:00.000Z"),
    allocationUntil: new Date("2027-03-08T10:40:00.000Z"),
    occupiedUntil: new Date("2027-03-08T10:45:00.000Z"),
  });
  assert.deepEqual(
    rangeForCorrection(item, "interrupted", new Date("2027-03-08T11:00:00.000Z")),
    {
      occupiedFrom: new Date("2027-03-08T09:55:00.000Z"),
      allocationUntil: new Date("2027-03-08T10:22:00.000Z"),
      occupiedUntil: new Date("2027-03-08T10:27:00.000Z"),
    },
  );
  assert.deepEqual(
    rangeForCorrection(
      { ...(item as object), actualEndedAt: null } as never,
      "completed",
      new Date("2027-03-08T11:00:00.000Z"),
    ),
    plannedRangeFor(item),
  );
});

test("BC-LIFE-01: snapshot de política inmutable frente a cambios posteriores", () => {
  const snapshot = resolveEffectiveBookingPolicy({
    settings: {
      allowCancellation: true,
      allowRescheduling: true,
      cancellationMinutes: 120,
      reschedulingMinutes: 30,
    },
    overrides: [
      { cancellationMinutes: 240 },
      { allowRescheduling: false },
    ],
  });
  assert.deepEqual(snapshot, {
    allowCancellation: true,
    allowRescheduling: false,
    cancellationMinutes: 240,
    reschedulingMinutes: 30,
  });
  assert.deepEqual(readBookingPolicySnapshot(snapshot), snapshot);
  assert.equal(readBookingPolicySnapshot({ cancellationMinutes: -1 }), null);
  assert.equal(readBookingPolicySnapshot(null), null);
  assert.equal(
    readBookingPolicySnapshot({
      allowCancellation: "yes",
      allowRescheduling: true,
      cancellationMinutes: 60,
      reschedulingMinutes: 60,
    }),
    null,
  );

  const parsed = bookingSettingsSchema.safeParse({
    onlineBooking: false,
    allowGuests: true,
    publicRegistration: false,
    autoConfirm: false,
    requireGuestVerification: false,
    guestVerificationMethod: "link",
    allowStaffSelection: true,
    allowStaffAssignment: true,
    allowStaffOtherAgendas: false,
    allowCancellation: false,
    allowRescheduling: false,
    cancellationMinutes: 60,
    reschedulingMinutes: 60,
    slotMinutes: 15,
    minLeadMinutes: 60,
    maxLeadDays: 30,
    gapMinutes: 0,
    confirmationMessage: "",
  });
  assert.equal(parsed.success, true);
  const withLifecycle = bookingSettingsSchema.safeParse({
    onlineBooking: false,
    allowGuests: true,
    publicRegistration: false,
    autoConfirm: false,
    requireGuestVerification: false,
    guestVerificationMethod: "link",
    allowStaffSelection: true,
    allowStaffAssignment: true,
    allowStaffOtherAgendas: false,
    allowCancellation: false,
    allowRescheduling: false,
    cancellationMinutes: 60,
    reschedulingMinutes: 60,
    slotMinutes: 15,
    minLeadMinutes: 60,
    maxLeadDays: 30,
    gapMinutes: 0,
    noShowToleranceMinutes: 20,
    pendingExpiryMinutes: 45,
    confirmationMessage: "",
  });
  assert.equal(withLifecycle.success, true);
  if (withLifecycle.success) {
    assert.equal(withLifecycle.data.noShowToleranceMinutes, 20);
    assert.equal(withLifecycle.data.pendingExpiryMinutes, 45);
  }
});
