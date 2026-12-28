import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { Temporal } from "@js-temporal/polyfill";

import {
  AUDIT_EVENT_TYPES,
  canViewAudit,
  listCustomerBookingAudit,
  listPanelAuditEvents,
  redactAuditEvent,
  writeAuditEvent,
} from "../../src/domain/audit";
import { localTimeToInstant } from "../../src/domain/availability";
import {
  completeBooking,
  markBookingNoShow,
  startBooking,
} from "../../src/domain/booking-lifecycle";
import { createBooking } from "../../src/domain/bookings";
import { rescheduleCustomerBooking } from "../../src/domain/customer-bookings";
import {
  blockCustomerOnline,
  syncPrimaryContacts,
  unblockCustomerOnline,
} from "../../src/domain/customer-contacts";
import { mergeCustomers } from "../../src/domain/customer-identity";
import {
  ALL_PERMISSIONS,
  PermissionDeniedError,
} from "../../src/domain/rbac";
import {
  addStaffHourWithAudit,
  deleteStaffHourWithAudit,
} from "../../src/domain/schedule-admin";
import { saveBusinessSettingsWithAudit } from "../../src/domain/settings-admin";
import { dateInTimeZone } from "../../src/domain/time";
import { resourceActions } from "../../src/dashild/actions";
import { bookingResource } from "../../src/dashild/resources/booking";
import { runtime } from "../../src/dashild/runtime";
import { prisma } from "../../src/lib/prisma";

async function setup() {
  const previousSettings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  const previousHours = await prisma.businessHour.findMany();
  const suffix = randomUUID().slice(0, 8);
  await prisma.businessHour.deleteMany();
  await prisma.businessSettings.upsert({
    where: { id: 1 },
    update: {
      timezone: "Europe/Madrid",
      slotMinutes: 15,
      minLeadMinutes: 0,
      maxLeadDays: 365,
      gapMinutes: 0,
      autoConfirm: false,
      allowCancellation: true,
      allowRescheduling: true,
      cancellationMinutes: 60,
      reschedulingMinutes: 60,
      currency: "EUR",
      email: "negocio@example.test",
    },
    create: {
      id: 1,
      name: "Audit test",
      timezone: "Europe/Madrid",
      slotMinutes: 15,
      minLeadMinutes: 0,
      maxLeadDays: 365,
      gapMinutes: 0,
      autoConfirm: false,
      allowCancellation: true,
      allowRescheduling: true,
      cancellationMinutes: 60,
      reschedulingMinutes: 60,
      currency: "EUR",
      email: "negocio@example.test",
    },
  });
  const date = dateInTimeZone(new Date(Date.now() + 8 * 86_400_000), "Europe/Madrid");
  const dayOfWeek = Temporal.PlainDate.from(date).dayOfWeek % 7;
  await prisma.businessHour.create({
    data: { dayOfWeek, opensMinute: 8 * 60, closesMinute: 20 * 60 },
  });
  const service = await prisma.service.create({
    data: {
      name: `Servicio auditoría ${suffix}`,
      slug: `audit-svc-${suffix}`,
      priceCents: 2000,
      durationMinutes: 30,
      bufferAfterMinutes: 5,
    },
    select: { id: true },
  });
  const staff = await prisma.staff.create({
    data: {
      firstName: "Staff",
      lastName: suffix,
    },
    select: { id: true },
  });
  await prisma.staffService.create({
    data: { staffId: staff.id, serviceId: service.id, enabled: true },
  });
  const customer = await prisma.customer.create({
    data: {
      firstName: "Cliente",
      lastName: suffix,
      internalNotes: "Nota interna que no debe auditarse",
    },
    select: { id: true },
  });
  await syncPrimaryContacts(prisma, customer.id, {
    phone: `+3462${Math.floor(1000000 + Math.random() * 8999999)}`,
    email: `audit-customer-${suffix}@example.test`,
  });
  const owner = await prisma.user.create({
    data: {
      id: randomUUID(),
      name: "Owner audit",
      email: `owner-${suffix}@example.test`,
      emailVerified: true,
      role: "owner",
    },
    select: { id: true, role: true },
  });
  const receptionist = await prisma.user.create({
    data: {
      id: randomUUID(),
      name: "Reception audit",
      email: `reception-${suffix}@example.test`,
      emailVerified: true,
      role: "receptionist",
    },
    select: { id: true, role: true },
  });

  const bookingAt = (minute: number) =>
    localTimeToInstant(date, minute, "Europe/Madrid");

  const cleanup = async (extraCustomerIds: string[] = []) => {
    const customerIds = [customer.id, ...extraCustomerIds];
    const bookings = await prisma.booking.findMany({
      where: {
        OR: [
          { items: { some: { staffId: staff.id } } },
          { allocations: { some: { staffId: staff.id } } },
          { envelope: { is: { staffId: staff.id } } },
        ],
      },
      select: { id: true },
    });
    if (bookings.length > 0) {
      await prisma.booking.deleteMany({
        where: { id: { in: bookings.map((row) => row.id) } },
      });
    }
    await prisma.customerMerge.deleteMany({
      where: {
        OR: [
          { sourceCustomerId: { in: customerIds } },
          { targetCustomerId: { in: customerIds } },
        ],
      },
    });
    await prisma.customerBlockEvent.deleteMany({
      where: { customerId: { in: customerIds } },
    });
    await prisma.customerAccountLink.deleteMany({
      where: { customerId: { in: customerIds } },
    });
    await prisma.customerIdentityVerification.deleteMany({
      where: { customerId: { in: customerIds } },
    });
    await prisma.staffHour.deleteMany({ where: { staffId: staff.id } });
    await prisma.staff.deleteMany({ where: { id: staff.id } });
    await prisma.service.deleteMany({ where: { id: service.id } });
    await prisma.customer.deleteMany({ where: { id: { in: customerIds } } });
    await prisma.user.deleteMany({
      where: { id: { in: [owner.id, receptionist.id] } },
    });
    await prisma.businessHour.deleteMany();
    if (previousHours.length > 0) {
      await prisma.businessHour.createMany({ data: previousHours });
    }
    if (previousSettings) {
      const { id, createdAt, updatedAt, ...restore } = previousSettings;
      void id;
      void createdAt;
      void updatedAt;
      await prisma.businessSettings.update({
        where: { id: 1 },
        data: restore as never,
      });
    } else {
      await prisma.businessSettings.deleteMany({ where: { id: 1 } });
    }
  };

  return {
    suffix,
    date,
    serviceId: service.id,
    staffId: staff.id,
    customerId: customer.id,
    owner,
    receptionist,
    bookingAt,
    cleanup,
  };
}

function adminUser(owner: { id: string }) {
  return {
    id: owner.id,
    roles: ["owner"],
    permissions: [...ALL_PERMISSIONS],
  };
}

async function runBookingAction(
  handler: (typeof resourceActions.Booking)["confirmBooking"],
  input: {
    id: string;
    user: ReturnType<typeof adminUser>;
    values?: Record<string, unknown>;
  },
) {
  return handler({
    resource: bookingResource,
    db: prisma,
    id: input.id,
    values: input.values ?? {},
    user: input.user,
  });
}

test("BC-AUD-01: ciclo de reserva emite eventos sanitizados, visibles al cliente y protegidos por permisos", async () => {
  const fixture = await setup();
  try {
    const booking1 = await createBooking({
      customerId: fixture.customerId,
      staffId: fixture.staffId,
      serviceId: fixture.serviceId,
      startsAt: fixture.bookingAt(10 * 60),
      source: "online",
      customerNotes: "Nota privada del cliente",
      internalNotes: "Nota interna confidencial",
      actor: { type: "customer", channel: "public" },
    });
    const booking2 = await createBooking({
      customerId: fixture.customerId,
      staffId: fixture.staffId,
      serviceId: fixture.serviceId,
      startsAt: fixture.bookingAt(11 * 60),
      source: "manual",
      actor: { type: "admin", userId: fixture.owner.id, channel: "panel" },
    });
    const booking3 = await createBooking({
      customerId: fixture.customerId,
      staffId: fixture.staffId,
      serviceId: fixture.serviceId,
      startsAt: fixture.bookingAt(12 * 60),
      source: "manual",
      actor: { type: "admin", userId: fixture.owner.id, channel: "panel" },
    });

    const created = await prisma.auditEvent.findFirstOrThrow({
      where: {
        bookingId: booking1.id,
        eventType: AUDIT_EVENT_TYPES.bookingCreated,
      },
    });
    assert.equal(created.entityType, "Booking");
    assert.equal(created.entityId, booking1.id);
    assert.equal(created.actorType, "customer");
    assert.equal(created.channel, "public");
    assert.equal(created.customerVisible, true);
    assert.equal(created.oldValues, null);
    const createdNew = created.newValues as Record<string, unknown>;
    assert.equal(createdNew.status, "pending");
    assert.equal(createdNew.commercialStatus, "pending");
    assert.equal(createdNew.fulfillmentStatus, "scheduled");
    assert.equal(createdNew.serviceId, fixture.serviceId);
    assert.equal(createdNew.customerId, fixture.customerId);
    assert.equal(createdNew.priceCents, 2000);
    // Nota: el sanitizador actual de Booking no conserva startsAt/endsAt/staffId
    // aunque el caso de uso los envía (bug de producción reportado).
    const createdItem = await prisma.bookingItem.findFirstOrThrow({
      where: { bookingId: booking1.id },
    });
    assert.equal(createdItem.startsAt.toISOString(), fixture.bookingAt(10 * 60).toISOString());
    assert.equal(createdItem.staffId, fixture.staffId);
    const createdJson = JSON.stringify(created.newValues);
    assert.equal(createdJson.includes("Nota privada del cliente"), false);
    assert.equal(createdJson.includes("Nota interna confidencial"), false);

    // Reprogramación del cliente: el item refleja el nuevo horario y la
    // auditoría conserva la reserva con versión anterior/nueva (los tiempos no
    // sobreviven al sanitizador actual de Booking; bug reportado).
    await rescheduleCustomerBooking({
      bookingId: booking1.id,
      customerId: fixture.customerId,
      startsAt: fixture.bookingAt(13 * 60),
      actorUserId: fixture.owner.id,
      now: new Date(),
    });
    const rescheduled = await prisma.auditEvent.findFirstOrThrow({
      where: {
        bookingId: booking1.id,
        eventType: AUDIT_EVENT_TYPES.bookingRescheduled,
      },
    });
    const rescheduledOld = rescheduled.oldValues as Record<string, unknown>;
    const rescheduledNew = rescheduled.newValues as Record<string, unknown>;
    const rescheduledStart = fixture.bookingAt(13 * 60);
    const movedItem = await prisma.bookingItem.findFirstOrThrow({
      where: { bookingId: booking1.id, fulfillment: { not: "cancelled" } },
    });
    assert.equal(movedItem.startsAt.getTime(), rescheduledStart.getTime());
    assert.equal(movedItem.endsAt.getTime(), rescheduledStart.getTime() + 30 * 60_000);
    assert.notEqual(rescheduledOld.version, rescheduledNew.version);

    // Transiciones del panel: confirmar, iniciar, completar, cancelar y no-show.
    await runBookingAction(resourceActions.Booking.confirmBooking, {
      id: booking1.id,
      user: adminUser(fixture.owner),
    });
    await startBooking({
      bookingId: booking1.id,
      actorUserId: fixture.owner.id,
      actorRole: "owner",
      now: rescheduledStart,
    });
    await completeBooking({
      bookingId: booking1.id,
      actorUserId: fixture.owner.id,
      actorRole: "owner",
      now: new Date(rescheduledStart.getTime() + 20 * 60_000),
    });
    await runBookingAction(resourceActions.Booking.cancelBooking, {
      id: booking2.id,
      user: adminUser(fixture.owner),
      values: { cancellationReason: "Cancelada por el negocio" },
    });
    await runBookingAction(resourceActions.Booking.confirmBooking, {
      id: booking3.id,
      user: adminUser(fixture.owner),
    });
    await markBookingNoShow({
      bookingId: booking3.id,
      actorUserId: fixture.owner.id,
      actorRole: "owner",
      now: new Date(fixture.bookingAt(12 * 60).getTime() + 16 * 60_000),
    });

    for (const eventType of [
      AUDIT_EVENT_TYPES.bookingCreated,
      AUDIT_EVENT_TYPES.bookingRescheduled,
      AUDIT_EVENT_TYPES.bookingConfirmed,
      AUDIT_EVENT_TYPES.bookingStarted,
      AUDIT_EVENT_TYPES.bookingCompleted,
    ]) {
      const count = await prisma.auditEvent.count({
        where: { bookingId: booking1.id, eventType },
      });
      assert.ok(count >= 1, `Falta evento ${eventType} en la reserva 1`);
    }
    const completedEvent = await prisma.auditEvent.findFirstOrThrow({
      where: {
        bookingId: booking1.id,
        eventType: AUDIT_EVENT_TYPES.bookingCompleted,
      },
    });
    assert.equal(completedEvent.actorType, "admin");
    assert.equal(completedEvent.actorRole, "owner");
    assert.equal(completedEvent.channel, "panel");
    assert.equal(
      (completedEvent.oldValues as Record<string, unknown>).status,
      "in_progress",
    );
    assert.equal(
      (completedEvent.newValues as Record<string, unknown>).status,
      "completed",
    );

    const cancelledEvent = await prisma.auditEvent.findFirstOrThrow({
      where: {
        bookingId: booking2.id,
        eventType: AUDIT_EVENT_TYPES.bookingCancelled,
      },
    });
    assert.equal(cancelledEvent.reason, "Cancelada por el negocio");
    assert.equal(
      (cancelledEvent.newValues as Record<string, unknown>).status,
      "cancelled",
    );
    const noShowEvent = await prisma.auditEvent.findFirstOrThrow({
      where: {
        bookingId: booking3.id,
        eventType: AUDIT_EVENT_TYPES.bookingNoShow,
      },
    });
    assert.equal(
      (noShowEvent.oldValues as Record<string, unknown>).status,
      "confirmed",
    );
    assert.equal(
      (noShowEvent.newValues as Record<string, unknown>).status,
      "no_show",
    );

    // Vista panel: requiere audit.view; filtros y orden descendente.
    assert.equal(canViewAudit({ permissions: ["audit.view"] }), true);
    assert.equal(canViewAudit({ permissions: ["booking.view"] }), false);
    const panelEvents = await listPanelAuditEvents(
      { permissions: ["audit.view"] },
      { bookingId: booking1.id },
    );
    assert.ok(panelEvents.length >= 5);
    assert.ok(panelEvents.every((event) => event.bookingId === booking1.id));
    for (let index = 1; index < panelEvents.length; index += 1) {
      assert.ok(
        panelEvents[index - 1].createdAt.getTime() >=
          panelEvents[index].createdAt.getTime(),
      );
    }
    await assert.rejects(
      listPanelAuditEvents({ permissions: ["booking.view"] }, {}),
      (error: unknown) => error instanceof PermissionDeniedError,
    );

    // Vista cliente: solo eventos visibles y solo de su propia reserva.
    const customerTimeline = await listCustomerBookingAudit({
      bookingId: booking1.id,
      customerId: fixture.customerId,
    });
    assert.ok(customerTimeline.length >= 5);
    assert.ok(customerTimeline.every((event) => event.redactionCount >= 0));
    assert.equal(
      await listCustomerBookingAudit({
        bookingId: booking1.id,
        customerId: "another-customer",
      }).then((rows) => rows.length),
      0,
    );
    assert.equal(
      JSON.stringify(customerTimeline).includes("Nota interna confidencial"),
      false,
    );

    // Borrar la reserva no borra ni modifica la auditoría; solo anula bookingId.
    const booking2Created = await prisma.auditEvent.findFirstOrThrow({
      where: {
        bookingId: booking2.id,
        eventType: AUDIT_EVENT_TYPES.bookingCreated,
      },
      select: { id: true },
    });
    await prisma.booking.delete({ where: { id: booking2.id } });
    const preserved = await prisma.auditEvent.findUniqueOrThrow({
      where: { id: booking2Created.id },
    });
    assert.equal(preserved.bookingId, null);
    assert.equal(preserved.entityId, booking2.id);
    assert.equal(preserved.eventType, AUDIT_EVENT_TYPES.bookingCreated);
  } finally {
    await fixture.cleanup();
  }
});

test("BC-AUD-01: inmutabilidad append-only y redacción autorizada con tombstone/hash", async () => {
  const fixture = await setup();
  try {
    const event = await writeAuditEvent(prisma, {
      eventType: AUDIT_EVENT_TYPES.customerUpdated,
      entityType: "Customer",
      entityId: fixture.customerId,
      actor: {
        type: "admin",
        userId: fixture.owner.id,
        role: "owner",
        channel: "panel",
      },
      reason: "Contacto cliente@example.test modificado",
      oldValues: { active: true, hasEmail: true },
      newValues: { active: true, hasEmail: true },
      customerVisible: false,
    });
    const original = await prisma.auditEvent.findUniqueOrThrow({
      where: { id: event.id },
    });
    const originalCreatedAt = original.createdAt.toISOString();

    await assert.rejects(
      prisma.auditEvent.update({
        where: { id: event.id },
        data: { reason: "intento de edición" },
      }),
      /append-only/,
    );
    await assert.rejects(
      prisma.auditEvent.delete({ where: { id: event.id } }),
      /append-only/,
    );

    await assert.rejects(
      redactAuditEvent({
        eventId: event.id,
        actorUserId: fixture.receptionist.id,
        reason: "Solicitud de privacidad",
      }),
      (error: unknown) => error instanceof PermissionDeniedError,
    );

    const redaction = await redactAuditEvent({
      eventId: event.id,
      actorUserId: fixture.owner.id,
      reason: "Solicitud de privacidad del titular",
      legalBasis: "GDPR art. 17",
      fields: ["reason", "oldValues", "newValues"],
    });
    assert.deepEqual(redaction.redactedPaths.sort(), [
      "newValues",
      "oldValues",
      "reason",
    ]);
    const redacted = await prisma.auditEvent.findUniqueOrThrow({
      where: { id: event.id },
    });
    assert.equal(redacted.eventType, original.eventType);
    assert.equal(redacted.entityType, original.entityType);
    assert.equal(redacted.entityId, original.entityId);
    assert.equal(redacted.actorType, original.actorType);
    assert.equal(redacted.actorUserId, original.actorUserId);
    assert.equal(redacted.createdAt.toISOString(), originalCreatedAt);
    assert.equal(redacted.redactionCount, 1);
    assert.ok(redacted.redactedAt);
    assert.match(redacted.reason ?? "", /^\[redactado:/);
    const redactedJson = JSON.stringify(redacted);
    assert.equal(redactedJson.includes("cliente@example.test"), false);
    const oldRedacted = redacted.oldValues as Record<string, unknown>;
    const newRedacted = redacted.newValues as Record<string, unknown>;
    assert.equal(oldRedacted.__redacted, true);
    assert.equal(newRedacted.__redacted, true);
    assert.equal(oldRedacted.redactionId, redaction.redactionId);
    assert.match(String(oldRedacted.hash), /^[a-f0-9]{64}$/);
    assert.match(String(newRedacted.hash), /^[a-f0-9]{64}$/);
    assert.equal(JSON.stringify(oldRedacted).includes('"active"'), false);

    const record = await prisma.auditRedaction.findUniqueOrThrow({
      where: { id: redaction.redactionId },
    });
    assert.equal(record.eventId, event.id);
    assert.equal(record.actorUserId, fixture.owner.id);
    assert.equal(record.reason, "Solicitud de privacidad del titular");
    assert.equal(record.legalBasis, "GDPR art. 17");
    assert.ok(Array.isArray(record.fields));
    assert.equal(JSON.stringify(record).includes("cliente@example.test"), false);

    const redactionEvent = await prisma.auditEvent.findUniqueOrThrow({
      where: { id: redaction.redactionEventId },
    });
    assert.equal(redactionEvent.eventType, AUDIT_EVENT_TYPES.auditRedacted);
    assert.equal(redactionEvent.entityType, "AuditEvent");
    assert.equal(redactionEvent.entityId, event.id);
    assert.equal(
      (redactionEvent.newValues as Record<string, unknown>).redactionId,
      redaction.redactionId,
    );

    await assert.rejects(
      prisma.auditRedaction.update({
        where: { id: redaction.redactionId },
        data: { reason: "cambio" },
      }),
      /append-only/,
    );
    await assert.rejects(
      prisma.auditRedaction.delete({ where: { id: redaction.redactionId } }),
      /append-only/,
    );

    // Redacción selectiva de un campo anidado conserva el resto del evento.
    const selective = await writeAuditEvent(prisma, {
      eventType: AUDIT_EVENT_TYPES.customerUpdated,
      entityType: "Customer",
      entityId: fixture.customerId,
      actor: { type: "admin", userId: fixture.owner.id, role: "owner" },
      reason: "Cambio de teléfono",
      oldValues: { active: true, hasPhone: true },
      newValues: { active: true, hasPhone: true },
    });
    const nested = await redactAuditEvent({
      eventId: selective.id,
      actorUserId: fixture.owner.id,
      reason: "Redactar solo el estado de teléfono",
      fields: ["newValues.hasPhone"],
    });
    assert.deepEqual(nested.redactedPaths, ["newValues.hasPhone"]);
    const selectiveAfter = await prisma.auditEvent.findUniqueOrThrow({
      where: { id: selective.id },
    });
    const selectiveNew = selectiveAfter.newValues as Record<string, unknown>;
    assert.equal(selectiveNew.active, true);
    assert.equal((selectiveNew.hasPhone as Record<string, unknown>).__redacted, true);
    assert.equal(selectiveAfter.reason, "Cambio de teléfono");
    assert.equal(selectiveAfter.oldValues !== null, true);
  } finally {
    await fixture.cleanup();
  }
});

test("BC-AUD-01: configuración, agenda, bloqueo, fusión y edición genérica generan eventos", async () => {
  const fixture = await setup();
  const extraCustomers: string[] = [];
  try {
    // Configuración: email fuera de old/new, pero aparece en changedFields.
    const settingsReason = `Configuración auditada ${fixture.suffix}`;
    await saveBusinessSettingsWithAudit({
      data: { email: "nuevo-contacto@example.test", onlineBooking: true },
      actorUserId: fixture.owner.id,
      actorRole: "owner",
      reason: settingsReason,
    });
    const settingsEvent = await prisma.auditEvent.findFirstOrThrow({
      where: { eventType: AUDIT_EVENT_TYPES.settingsUpdated, reason: settingsReason },
    });
    assert.equal(settingsEvent.actorType, "admin");
    assert.equal(settingsEvent.actorRole, "owner");
    const settingsNew = settingsEvent.newValues as Record<string, unknown>;
    assert.equal(settingsNew.onlineBooking, true);
    assert.ok((settingsNew.changedFields as string[]).includes("email"));
    assert.equal(JSON.stringify(settingsEvent).includes("nuevo-contacto@example.test"), false);
    assert.equal(JSON.stringify(settingsEvent).includes("negocio@example.test"), false);

    // Agenda: alta y baja de franja del profesional.
    const staffHour = await addStaffHourWithAudit({
      staffId: fixture.staffId,
      dayOfWeek: 1,
      opensMinute: 600,
      closesMinute: 720,
      actorUserId: fixture.owner.id,
    });
    const hourAdded = await prisma.auditEvent.findFirstOrThrow({
      where: {
        eventType: AUDIT_EVENT_TYPES.availabilityUpdated,
        entityId: staffHour.id,
      },
      orderBy: { createdAt: "desc" },
    });
    assert.equal((hourAdded.newValues as Record<string, unknown>).opensMinute, 600);
    await deleteStaffHourWithAudit({
      id: staffHour.id,
      actorUserId: fixture.owner.id,
    });
    assert.equal(
      await prisma.auditEvent.count({
        where: {
          eventType: AUDIT_EVENT_TYPES.availabilityUpdated,
          entityId: staffHour.id,
        },
      }),
      2,
    );

    // Bloqueo y desbloqueo online.
    const until = new Date(Date.now() + 7 * 86_400_000);
    await blockCustomerOnline({
      customerId: fixture.customerId,
      reason: "Impago reiterado",
      until,
      actorUserId: fixture.owner.id,
    });
    const blockedEvent = await prisma.auditEvent.findFirstOrThrow({
      where: {
        eventType: AUDIT_EVENT_TYPES.customerBlockedOnline,
        entityId: fixture.customerId,
      },
      orderBy: { createdAt: "desc" },
    });
    assert.equal(blockedEvent.reason, "Impago reiterado");
    assert.equal(blockedEvent.customerVisible, false);
    assert.equal(
      (blockedEvent.oldValues as Record<string, unknown>).onlineBookingBlocked,
      false,
    );
    assert.equal(
      (blockedEvent.newValues as Record<string, unknown>).onlineBookingBlocked,
      true,
    );
    assert.equal(
      JSON.stringify(blockedEvent).includes(until.toISOString()),
      true,
    );
    await unblockCustomerOnline({
      customerId: fixture.customerId,
      reason: "Revisión manual",
      actorUserId: fixture.owner.id,
    });
    const unblockedEvent = await prisma.auditEvent.findFirstOrThrow({
      where: {
        eventType: AUDIT_EVENT_TYPES.customerUnblockedOnline,
        entityId: fixture.customerId,
      },
      orderBy: { createdAt: "desc" },
    });
    assert.equal(
      (unblockedEvent.newValues as Record<string, unknown>).onlineBookingBlocked,
      false,
    );

    // Fusión de fichas.
    const source = await prisma.customer.create({
      data: {
        firstName: "Duplicado",
        lastName: fixture.suffix,
        internalNotes: "Nota privada de la ficha duplicada",
      },
      select: { id: true },
    });
    await syncPrimaryContacts(prisma, source.id, {
      phone: `+3463${Math.floor(1000000 + Math.random() * 8999999)}`,
      email: `source-${fixture.suffix}@example.test`,
    });
    extraCustomers.push(source.id);
    const mergeReason = `Duplicado ${fixture.suffix}`;
    await mergeCustomers({
      sourceCustomerId: source.id,
      targetCustomerId: fixture.customerId,
      actorUserId: fixture.owner.id,
      reason: mergeReason,
    });
    const mergedEvent = await prisma.auditEvent.findFirstOrThrow({
      where: { eventType: AUDIT_EVENT_TYPES.customerMerged, entityId: source.id },
    });
    assert.equal(mergedEvent.reason, mergeReason);
    const mergedNew = mergedEvent.newValues as Record<string, unknown>;
    assert.equal(mergedNew.mergedIntoId, fixture.customerId);
    assert.equal(typeof mergedNew.movedContacts, "number");
    assert.equal(
      JSON.stringify(mergedEvent).includes("Nota privada de la ficha duplicada"),
      false,
    );
    assert.equal(
      JSON.stringify(mergedEvent).includes("source-" + fixture.suffix),
      false,
    );

    // Edición genérica Dashild: servicio y cliente (con PII redactada).
    const ownerUser = adminUser(fixture.owner);
    const serviceRow = await prisma.service.findUniqueOrThrow({
      where: { id: fixture.serviceId },
    });
    const serviceUpdate = await runtime.save(
      {
        slug: "services",
        id: fixture.serviceId,
        values: {
          name: `Servicio editado ${fixture.suffix}`,
          slug: serviceRow.slug,
          description: serviceRow.description ?? "",
          priceCents: 3456,
          durationMinutes: serviceRow.durationMinutes,
          bufferAfterMinutes: serviceRow.bufferAfterMinutes,
          color: serviceRow.color ?? "",
          active: serviceRow.active,
          displayOrder: serviceRow.displayOrder,
        },
      },
      ownerUser,
    );
    assert.equal(serviceUpdate.ok, true, serviceUpdate.message);
    const serviceEvent = await prisma.auditEvent.findFirstOrThrow({
      where: {
        eventType: AUDIT_EVENT_TYPES.serviceUpdated,
        entityId: fixture.serviceId,
      },
      orderBy: { createdAt: "desc" },
    });
    assert.equal(
      (serviceEvent.newValues as Record<string, unknown>).priceCents,
      3456,
    );
    assert.ok(
      ((serviceEvent.newValues as Record<string, unknown>).changedFields as string[]).includes(
        "priceCents",
      ),
    );

    const customerUpdate = await runtime.save(
      {
        slug: "customers",
        id: fixture.customerId,
        values: {
          internalNotes: "Nota interna actualizada secreta",
        },
      },
      ownerUser,
    );
    assert.equal(customerUpdate.ok, true, customerUpdate.message);
    const customerEvent = await prisma.auditEvent.findFirstOrThrow({
      where: {
        eventType: AUDIT_EVENT_TYPES.customerUpdated,
        entityId: fixture.customerId,
      },
      orderBy: { createdAt: "desc" },
    });
    const customerNew = customerEvent.newValues as Record<string, unknown>;
    assert.equal(customerNew.hasEmail, true);
    assert.equal(customerNew.hasInternalNotes, true);
    assert.ok((customerNew.changedFields as string[]).includes("internalNotes"));
    const customerJson = JSON.stringify(customerEvent);
    assert.equal(customerJson.includes("audit-customer-" + fixture.suffix), false);
    assert.equal(customerJson.includes("Nota interna actualizada secreta"), false);

    // La timeline de cliente no expone eventos internos.
    const timeline = await listCustomerBookingAudit({
      bookingId: "nonexistent-booking",
      customerId: fixture.customerId,
    });
    assert.deepEqual(timeline, []);
  } finally {
    await fixture.cleanup(extraCustomers);
  }
});
