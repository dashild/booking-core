import assert from "node:assert/strict";
import test from "node:test";

import {
  AUDIT_ACTOR_LABELS,
  AUDIT_EVENT_LABELS,
  AUDIT_EVENT_TYPES,
  auditActorFromUser,
  auditRoleFromUser,
  bookingStatusAuditEvent,
  buildRedactionTombstone,
  canonicalAuditJson,
  computeChangedFields,
  hashRedactedValue,
  sanitizeAuditValues,
} from "../../src/domain/audit";

test("auditoría: allowlist elimina notas, PII y campos desconocidos", () => {
  const booking = sanitizeAuditValues("Booking", {
    status: "confirmed",
    commercialStatus: "confirmed",
    fulfillmentStatus: "scheduled",
    startsAt: new Date("2027-03-08T10:00:00.000Z"),
    priceCents: 2500,
    durationMinutes: 30,
    customerNotes: "nota privada del cliente",
    internalNotes: "nota interna secreta",
    cancellationReason: "motivo sensible",
    interruptionReason: "texto libre de interrupción",
    customerId: "cus-1",
    extraUnknown: "secreto",
  });
  assert.ok(booking);
  assert.equal(booking.status, "confirmed");
  assert.equal(booking.commercialStatus, "confirmed");
  assert.equal(booking.fulfillmentStatus, "scheduled");
  assert.equal(booking.priceCents, 2500);
  assert.equal(booking.customerId, "cus-1");
  assert.equal(booking.startsAt, "2027-03-08T10:00:00.000Z");
  assert.equal(booking.durationMinutes, 30);
  assert.equal("customerNotes" in booking, false);
  assert.equal("internalNotes" in booking, false);
  assert.equal("cancellationReason" in booking, false);
  assert.equal("interruptionReason" in booking, false);
  assert.equal("extraUnknown" in booking, false);
  assert.equal(
    JSON.stringify(booking).includes("texto libre de interrupción"),
    false,
  );

  const item = sanitizeAuditValues("BookingItem", {
    order: 1,
    startsAt: new Date("2027-03-08T10:00:00.000Z"),
    endsAt: new Date("2027-03-08T10:30:00.000Z"),
    actualStartedAt: new Date("2027-03-08T10:02:00.000Z"),
    durationMinutes: 30,
    priceCents: 2500,
    fulfillment: "completed",
    serviceId: "svc-1",
    staffId: "staff-1",
    customerNotes: "nota privada del cliente",
    internalNotes: "nota interna secreta",
    cancellationReason: "motivo sensible del item",
    interruptionReason: "texto libre de interrupción del item",
  });
  assert.ok(item);
  assert.equal(item.startsAt, "2027-03-08T10:00:00.000Z");
  assert.equal(item.endsAt, "2027-03-08T10:30:00.000Z");
  assert.equal(item.actualStartedAt, "2027-03-08T10:02:00.000Z");
  assert.equal(item.durationMinutes, 30);
  assert.equal(item.priceCents, 2500);
  assert.equal(item.fulfillment, "completed");
  assert.equal(item.staffId, "staff-1");
  assert.equal("customerNotes" in item, false);
  assert.equal("internalNotes" in item, false);
  assert.equal("cancellationReason" in item, false);
  assert.equal("interruptionReason" in item, false);
  assert.equal(
    JSON.stringify(item).includes("texto libre de interrupción del item"),
    false,
  );
  assert.equal(
    sanitizeAuditValues("Booking", { interruptionReason: "texto" }),
    null,
  );
  assert.equal(
    sanitizeAuditValues("BookingItem", { interruptionReason: "texto" }),
    null,
  );

  const customer = sanitizeAuditValues("Customer", {
    active: true,
    phone: "+34600111222",
    email: "cliente@example.test",
    firstName: "Nombre",
    lastName: "Apellido",
    internalNotes: "nota",
    onlineBookingBlocked: true,
    hasPhone: true,
    hasEmail: true,
    changedFields: ["phone", "email"],
  });
  assert.ok(customer);
  assert.deepEqual(customer, {
    active: true,
    onlineBookingBlocked: true,
    hasPhone: true,
    hasEmail: true,
    changedFields: ["phone", "email"],
  });
  assert.equal(JSON.stringify(customer).includes("+34600111222"), false);
  assert.equal(JSON.stringify(customer).includes("cliente@example.test"), false);
  assert.equal(sanitizeAuditValues("Booking", null), null);
  assert.equal(sanitizeAuditValues("Booking", { customerNotes: "solo" }), null);
});

test("auditoría: cambio, actor, estados y labels cubren el catálogo", () => {
  assert.deepEqual(
    computeChangedFields(
      { status: "pending", priceCents: 100, startsAt: new Date("2027-01-01T00:00:00Z") },
      { status: "confirmed", priceCents: 100, startsAt: new Date("2027-01-01T00:00:00Z") },
    ),
    ["status"],
  );
  assert.deepEqual(
    computeChangedFields({ a: 1 }, { a: 1 }),
    [],
  );
  assert.deepEqual(
    computeChangedFields(null, { a: 1, b: true }),
    ["a", "b"],
  );

  assert.equal(auditRoleFromUser({ roles: ["staff"] }), "staff");
  assert.equal(auditRoleFromUser({ role: "owner", roles: ["staff"] }), "owner");
  assert.equal(auditActorFromUser({ id: "u1", roles: ["owner"] }).type, "admin");
  assert.equal(auditActorFromUser({ id: "u2", roles: ["staff"] }).type, "staff");
  assert.equal(auditActorFromUser({ id: "u3", roles: ["customer"] }).type, "customer");
  assert.equal(auditActorFromUser(null).type, "system");

  assert.equal(bookingStatusAuditEvent("confirmed"), AUDIT_EVENT_TYPES.bookingConfirmed);
  assert.equal(bookingStatusAuditEvent("cancelled"), AUDIT_EVENT_TYPES.bookingCancelled);
  assert.equal(bookingStatusAuditEvent("in_progress"), AUDIT_EVENT_TYPES.bookingStarted);
  assert.equal(bookingStatusAuditEvent("completed"), AUDIT_EVENT_TYPES.bookingCompleted);
  assert.equal(bookingStatusAuditEvent("no_show"), AUDIT_EVENT_TYPES.bookingNoShow);
  assert.equal(
    bookingStatusAuditEvent("completed", { corrected: true }),
    AUDIT_EVENT_TYPES.bookingStatusCorrected,
  );

  for (const value of Object.values(AUDIT_EVENT_TYPES)) {
    assert.ok(AUDIT_EVENT_LABELS[value], `Falta etiqueta para ${value}`);
  }
  for (const actor of ["customer", "admin", "staff", "system"]) {
    assert.ok(AUDIT_ACTOR_LABELS[actor]);
  }
});

test("auditoría: hash canónico estable para tombstones irreversibles", () => {
  const left = { a: 1, b: { c: "x", d: [true, null] } };
  const right = { b: { d: [true, null], c: "x" }, a: 1 };
  assert.equal(canonicalAuditJson(left), canonicalAuditJson(right));
  assert.equal(hashRedactedValue(left), hashRedactedValue(right));
  assert.equal(hashRedactedValue(left).length, 64);
  assert.notEqual(hashRedactedValue(left), hashRedactedValue({ ...left, a: 2 }));
  assert.notEqual(hashRedactedValue("+34600111222"), hashRedactedValue("+34600111223"));
  const tombstone = buildRedactionTombstone({
    redactionId: "red-1",
    hash: hashRedactedValue(left),
  });
  assert.equal(tombstone.__redacted, true);
  assert.equal(tombstone.redactionId, "red-1");
  assert.equal(String(tombstone.hash).length, 64);
});
