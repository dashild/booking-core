import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { Temporal } from "@js-temporal/polyfill";

import {
  completeBooking,
  correctBookingStatus,
  expirePendingBooking,
  interruptBooking,
  markBookingNoShow,
  releaseBookingEarly,
  startBooking,
  transitionBookingAsAdmin,
} from "../../src/domain/booking-lifecycle";
import { BookingError } from "../../src/domain/bookings";
import { createBooking } from "../../src/domain/bookings";
import { cancelCustomerBooking } from "../../src/domain/customer-bookings";
import { PermissionDeniedError } from "../../src/domain/rbac";
import { dateInTimeZone, localTimeToInstant } from "../../src/domain/time";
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
      gapMinutes: 5,
      autoConfirm: false,
      allowCancellation: true,
      allowRescheduling: true,
      cancellationMinutes: 60,
      reschedulingMinutes: 60,
      noShowToleranceMinutes: 15,
      pendingExpiryMinutes: 30,
      currency: "EUR",
    },
    create: {
      id: 1,
      name: "Lifecycle test",
      timezone: "Europe/Madrid",
      slotMinutes: 15,
      minLeadMinutes: 0,
      maxLeadDays: 365,
      gapMinutes: 5,
      autoConfirm: false,
      allowCancellation: true,
      allowRescheduling: true,
      cancellationMinutes: 60,
      reschedulingMinutes: 60,
      noShowToleranceMinutes: 15,
      pendingExpiryMinutes: 30,
      currency: "EUR",
    },
  });
  const date = dateInTimeZone(
    new Date(Date.now() + 8 * 86_400_000),
    "Europe/Madrid",
  );
  const dayOfWeek = Temporal.PlainDate.from(date).dayOfWeek % 7;
  await prisma.businessHour.create({
    data: { dayOfWeek, opensMinute: 8 * 60, closesMinute: 20 * 60 },
  });
  const service = await prisma.service.create({
    data: {
      name: `Lifecycle ${suffix}`,
      slug: `lifecycle-${suffix}`,
      priceCents: 3000,
      durationMinutes: 30,
      bufferAfterMinutes: 10,
      bufferBeforeMinutes: 5,
    },
    select: { id: true },
  });
  const staff = await prisma.staff.create({
    data: {
      firstName: "Life",
      lastName: suffix,
    },
    select: { id: true },
  });
  await prisma.staffService.create({
    data: { staffId: staff.id, serviceId: service.id },
  });
  const customer = await prisma.customer.create({
    data: {
      firstName: "Cliente",
      lastName: suffix,
      contacts: {
        create: [
          {
            type: "phone",
            value: `+3464${Math.floor(1000000 + Math.random() * 8999999)}`,
            isPrimary: true,
          },
          {
            type: "email",
            value: `lifecycle-${suffix}@example.test`,
            isPrimary: true,
          },
        ],
      },
    },
    select: { id: true },
  });
  const owner = await prisma.user.create({
    data: {
      id: randomUUID(),
      name: "Owner lifecycle",
      email: `owner-life-${suffix}@example.test`,
      emailVerified: true,
      role: "owner",
    },
    select: { id: true, role: true },
  });
  const receptionist = await prisma.user.create({
    data: {
      id: randomUUID(),
      name: "Reception lifecycle",
      email: `reception-life-${suffix}@example.test`,
      emailVerified: true,
      role: "receptionist",
    },
    select: { id: true, role: true },
  });
  const at = (minute: number) => localTimeToInstant(date, minute, "Europe/Madrid");

  const cleanup = async () => {
    const bookings = await prisma.booking.findMany({
      where: { items: { some: { staffId: staff.id } } },
      select: { id: true },
    });
    if (bookings.length > 0) {
      await prisma.booking.deleteMany({
        where: { id: { in: bookings.map((row) => row.id) } },
      });
    }
    await prisma.manualBlock.deleteMany({ where: { staffId: staff.id } });
    await prisma.staff.deleteMany({ where: { id: staff.id } });
    await prisma.service.deleteMany({ where: { id: service.id } });
    await prisma.customer.deleteMany({ where: { id: customer.id } });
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
    date,
    serviceId: service.id,
    staffId: staff.id,
    customerId: customer.id,
    owner,
    receptionist,
    at,
    cleanup,
  };
}

async function createPending(
  fixture: Awaited<ReturnType<typeof setup>>,
  minute: number,
  nowMinute = 7 * 60,
) {
  return createBooking(
    {
      customerId: fixture.customerId,
      staffId: fixture.staffId,
      serviceId: fixture.serviceId,
      startsAt: fixture.at(minute),
      source: "manual",
      actor: { type: "admin", userId: fixture.owner.id, channel: "panel" },
    },
    fixture.at(nowMinute),
  );
}

async function confirm(
  fixture: Awaited<ReturnType<typeof setup>>,
  bookingId: string,
  nowMinute = 7 * 60 + 1,
) {
  return transitionBookingAsAdmin({
    bookingId,
    target: "confirmed",
    actorUserId: fixture.owner.id,
    actorRole: "owner",
    now: fixture.at(nowMinute),
  });
}

test("BC-LIFE-01: inicio anticipado validado, no-show con tolerancia, completed sin liberar y liberación temprana/interrupción", async () => {
  const fixture = await setup();
  try {
    const booking = await createPending(fixture, 10 * 60);
    await confirm(fixture, booking.id);
    const confirmed = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    assert.equal(confirmed.commercialStatus, "confirmed");
    assert.equal(confirmed.fulfillmentStatus, "scheduled");
    assert.equal(confirmed.pendingExpiresAt, null);
    assert.equal(
      await prisma.bookingEvent.count({ where: { bookingId: booking.id, type: "confirmed" } }),
      1,
    );
    assert.equal(
      await prisma.notificationMessage.count({
        where: { bookingId: booking.id, kind: "booking_confirmed" },
      }),
      1,
    );

    // Inicio anticipado: ocupa desde las 09:50, ampliando la ocupación previa.
    await startBooking({
      bookingId: booking.id,
      actorUserId: fixture.owner.id,
      actorRole: "owner",
      now: fixture.at(9 * 60 + 50),
    });
    let row = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    let allocation = await prisma.staffAllocation.findFirstOrThrow({
      where: { bookingId: booking.id, releasedAt: null },
    });
    let envelope = await prisma.bookingEnvelope.findUniqueOrThrow({
      where: { bookingId: booking.id },
    });
    const item = await prisma.bookingItem.findFirstOrThrow({
      where: { bookingId: booking.id, order: 1 },
    });
    assert.equal(row.commercialStatus, "confirmed");
    assert.equal(row.fulfillmentStatus, "in_progress");
    assert.equal(item.actualStartedAt?.getTime(), fixture.at(9 * 60 + 50).getTime());
    assert.equal(item.fulfillment, "in_progress");
    assert.equal(allocation.occupiedFrom.getTime(), fixture.at(9 * 60 + 50).getTime());
    assert.equal(envelope.envelopeFrom.getTime(), fixture.at(9 * 60 + 50).getTime());
    const startedAudit = await prisma.auditEvent.findFirstOrThrow({
      where: { bookingId: booking.id, eventType: "booking.started" },
    });
    assert.equal(startedAudit.actorType, "admin");
    assert.equal(startedAudit.actorRole, "owner");
    assert.equal(
      (startedAudit.newValues as Record<string, unknown>).actualStartedAt,
      fixture.at(9 * 60 + 50).toISOString(),
    );

    // Finalizar temprano NO libera la ocupación automáticamente.
    await completeBooking({
      bookingId: booking.id,
      actorUserId: fixture.owner.id,
      actorRole: "owner",
      now: fixture.at(10 * 60 + 10),
    });
    row = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    allocation = await prisma.staffAllocation.findFirstOrThrow({
      where: { bookingId: booking.id },
    });
    envelope = await prisma.bookingEnvelope.findUniqueOrThrow({
      where: { bookingId: booking.id },
    });
    const completedItem = await prisma.bookingItem.findFirstOrThrow({
      where: { bookingId: booking.id, order: 1 },
    });
    assert.equal(row.commercialStatus, "confirmed");
    assert.equal(row.fulfillmentStatus, "completed");
    assert.equal(completedItem.fulfillment, "completed");
    assert.equal(completedItem.actualEndedAt?.getTime(), fixture.at(10 * 60 + 10).getTime());
    assert.equal(allocation.releasedAt, null);
    assert.equal(allocation.occupiedUntil.getTime(), fixture.at(10 * 60 + 40).getTime());
    assert.equal(envelope.envelopeUntil.getTime(), fixture.at(10 * 60 + 45).getTime());

    // Liberación temprana: confirmación explícita y márgenes respetados.
    await assert.rejects(
      releaseBookingEarly({
        bookingId: booking.id,
        actorUserId: fixture.owner.id,
        actorRole: "owner",
        confirm: false,
        now: fixture.at(10 * 60 + 11),
      }),
      (error: unknown) => error instanceof BookingError && error.kind === "invalid",
    );
    await releaseBookingEarly({
      bookingId: booking.id,
      actorUserId: fixture.owner.id,
      actorRole: "owner",
      confirm: true,
      reason: "Corte terminado antes",
      now: fixture.at(10 * 60 + 11),
    });
    row = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    allocation = await prisma.staffAllocation.findFirstOrThrow({
      where: { bookingId: booking.id },
    });
    envelope = await prisma.bookingEnvelope.findUniqueOrThrow({
      where: { bookingId: booking.id },
    });
    // 10:10 + Bpost 10 = 10:20 allocation; + G 5 = 10:25 envelope.
    assert.equal(allocation.occupiedUntil.getTime(), fixture.at(10 * 60 + 20).getTime());
    assert.equal(envelope.envelopeUntil.getTime(), fixture.at(10 * 60 + 25).getTime());
    assert.equal(allocation.releasedAt, null);
    assert.equal(
      await prisma.auditEvent.count({
        where: { bookingId: booking.id, eventType: "booking.released_early" },
      }),
      1,
    );

    // No-show: rechazado antes de la tolerancia y aceptado al cumplirla.
    const noShowStartsAt = fixture.at(11 * 60 + 30);
    const noShowBooking = await createPending(fixture, 11 * 60 + 30);
    await confirm(fixture, noShowBooking.id);
    await assert.rejects(
      markBookingNoShow({
        bookingId: noShowBooking.id,
        actorUserId: fixture.owner.id,
        actorRole: "owner",
        now: new Date(noShowStartsAt.getTime() + 14 * 60_000),
      }),
      (error: unknown) => error instanceof BookingError && error.kind === "unavailable",
    );
    await markBookingNoShow({
      bookingId: noShowBooking.id,
      actorUserId: fixture.owner.id,
      actorRole: "owner",
      now: new Date(noShowStartsAt.getTime() + 15 * 60_000),
    });
    const noShow = await prisma.booking.findUniqueOrThrow({
      where: { id: noShowBooking.id },
    });
    const noShowAllocation = await prisma.staffAllocation.findFirstOrThrow({
      where: { bookingId: noShowBooking.id },
    });
    assert.equal(noShow.commercialStatus, "confirmed");
    assert.equal(noShow.fulfillmentStatus, "no_show");
    assert.equal(noShowAllocation.releasedAt, null);
    assert.equal(
      await prisma.auditEvent.count({
        where: { bookingId: noShowBooking.id, eventType: "booking.no_show" },
      }),
      1,
    );

    // Interrupción: motivo obligatorio, estado propio y ocupación según fin real.
    const interruptBookingRow = await createPending(fixture, 13 * 60);
    await confirm(fixture, interruptBookingRow.id);
    await startBooking({
      bookingId: interruptBookingRow.id,
      actorUserId: fixture.owner.id,
      actorRole: "owner",
      now: fixture.at(12 * 60 + 50),
    });
    await assert.rejects(
      interruptBooking({
        bookingId: interruptBookingRow.id,
        actorUserId: fixture.owner.id,
        actorRole: "owner",
        reason: "   ",
        now: fixture.at(13 * 60 + 5),
      }),
      (error: unknown) => error instanceof BookingError && error.kind === "invalid",
    );
    await interruptBooking({
      bookingId: interruptBookingRow.id,
      actorUserId: fixture.owner.id,
      actorRole: "owner",
      reason: "Cliente se marcha antes",
      now: fixture.at(13 * 60 + 5),
    });
    const interrupted = await prisma.booking.findUniqueOrThrow({
      where: { id: interruptBookingRow.id },
    });
    const interruptedItem = await prisma.bookingItem.findFirstOrThrow({
      where: { bookingId: interruptBookingRow.id, order: 1 },
    });
    const interruptedAllocation = await prisma.staffAllocation.findFirstOrThrow({
      where: { bookingId: interruptBookingRow.id },
    });
    const interruptedEnvelope = await prisma.bookingEnvelope.findUniqueOrThrow({
      where: { bookingId: interruptBookingRow.id },
    });
    assert.equal(interrupted.commercialStatus, "confirmed");
    assert.equal(interrupted.fulfillmentStatus, "interrupted");
    assert.equal(interruptedItem.interruptionReason, "Cliente se marcha antes");
    assert.equal(interruptedItem.actualEndedAt?.getTime(), fixture.at(13 * 60 + 5).getTime());
    // 13:05 + Bpost 10 = 13:15 allocation; + G 5 = 13:20 envelope.
    assert.equal(
      interruptedAllocation.occupiedUntil.getTime(),
      fixture.at(13 * 60 + 15).getTime(),
    );
    assert.equal(
      interruptedEnvelope.envelopeUntil.getTime(),
      fixture.at(13 * 60 + 20).getTime(),
    );
    assert.equal(interruptedAllocation.releasedAt, null);
    assert.equal(
      await prisma.auditEvent.count({
        where: { bookingId: interruptBookingRow.id, eventType: "booking.interrupted" },
      }),
      1,
    );

    // Inicio anticipado bloqueado por solape de ocupación y por bloqueo manual.
    const competitor = await createPending(fixture, 14 * 60);
    await confirm(fixture, competitor.id);
    const target = await createPending(fixture, 15 * 60);
    await confirm(fixture, target.id);
    await assert.rejects(
      startBooking({
        bookingId: target.id,
        actorUserId: fixture.owner.id,
        actorRole: "owner",
        now: fixture.at(14 * 60 + 30),
      }),
      (error: unknown) => error instanceof BookingError && error.kind === "conflict",
    );
    const unchanged = await prisma.booking.findUniqueOrThrow({ where: { id: target.id } });
    const unchangedItem = await prisma.bookingItem.findFirstOrThrow({
      where: { bookingId: target.id, order: 1 },
    });
    assert.equal(unchanged.commercialStatus, "confirmed");
    assert.equal(unchanged.fulfillmentStatus, "scheduled");
    assert.equal(unchangedItem.actualStartedAt, null);
    await startBooking({
      bookingId: target.id,
      actorUserId: fixture.owner.id,
      actorRole: "owner",
      now: fixture.at(14 * 60 + 50),
    });
    const earlyTarget = await prisma.booking.findUniqueOrThrow({ where: { id: target.id } });
    const earlyTargetItem = await prisma.bookingItem.findFirstOrThrow({
      where: { bookingId: target.id, order: 1 },
    });
    assert.equal(earlyTarget.fulfillmentStatus, "in_progress");
    assert.equal(
      earlyTargetItem.actualStartedAt?.getTime(),
      fixture.at(14 * 60 + 50).getTime(),
    );

    const blockedBooking = await createPending(fixture, 16 * 60);
    await confirm(fixture, blockedBooking.id);
    await prisma.manualBlock.create({
      data: {
        staffId: fixture.staffId,
        startsAt: fixture.at(15 * 60 + 50),
        endsAt: fixture.at(15 * 60 + 55),
        reason: "Bloqueo de prueba",
      },
    });
    await assert.rejects(
      startBooking({
        bookingId: blockedBooking.id,
        actorUserId: fixture.owner.id,
        actorRole: "owner",
        now: fixture.at(15 * 60 + 54),
      }),
      (error: unknown) => error instanceof BookingError && error.kind === "unavailable",
    );
    await startBooking({
      bookingId: blockedBooking.id,
      actorUserId: fixture.owner.id,
      actorRole: "owner",
      now: fixture.at(16 * 60),
    });
    assert.equal(
      (await prisma.booking.findUniqueOrThrow({ where: { id: blockedBooking.id } })).fulfillmentStatus,
      "in_progress",
    );
  } finally {
    await fixture.cleanup();
  }
});

test("BC-LIFE-01: caducidad perezosa y corrección de estados finales con permiso, motivo y revalidación", async () => {
  const fixture = await setup();
  try {
    // Caducidad explícita rechazada antes de tiempo y aplicada por caducidad perezosa.
    const expiring = await createPending(fixture, 13 * 60, 7 * 60);
    assert.equal(
      expiring.pendingExpiresAt?.getTime(),
      fixture.at(7 * 60 + 30).getTime(),
    );
    await assert.rejects(
      expirePendingBooking({
        bookingId: expiring.id,
        now: fixture.at(7 * 60 + 29),
      }),
      (error: unknown) => error instanceof BookingError && error.kind === "invalid",
    );
    const replacement = await createBooking(
      {
        customerId: fixture.customerId,
        staffId: fixture.staffId,
        serviceId: fixture.serviceId,
        startsAt: fixture.at(13 * 60),
        source: "manual",
        actor: { type: "admin", userId: fixture.owner.id, channel: "panel" },
      },
      fixture.at(7 * 60 + 31),
    );
    const expired = await prisma.booking.findUniqueOrThrow({ where: { id: expiring.id } });
    const expiredAllocation = await prisma.staffAllocation.findFirstOrThrow({
      where: { bookingId: expiring.id },
    });
    assert.equal(expired.commercialStatus, "expired");
    assert.equal(expired.fulfillmentStatus, "cancelled");
    assert.ok(expired.expiredAt);
    assert.ok(expiredAllocation.releasedAt);
    assert.equal(expiredAllocation.releaseReason, "expired");
    assert.equal(replacement.commercialStatus, "pending");
    assert.equal(replacement.fulfillmentStatus, "scheduled");
    assert.equal(
      await prisma.auditEvent.count({
        where: { bookingId: expiring.id, eventType: "booking.expired" },
      }),
      1,
    );

    // Corrección: conflicto de ocupación, permiso y reactivación válida.
    const corrected = await createPending(fixture, 14 * 60);
    await confirm(fixture, corrected.id);
    await transitionBookingAsAdmin({
      bookingId: corrected.id,
      target: "cancelled",
      actorUserId: fixture.owner.id,
      actorRole: "owner",
      reason: "Cancelada por error",
      now: fixture.at(8 * 60),
    });
    const competitor = await createPending(fixture, 14 * 60);
    await confirm(fixture, competitor.id);
    const releasedCorrected = await prisma.staffAllocation.findFirstOrThrow({
      where: { bookingId: corrected.id },
    });
    assert.ok(releasedCorrected.releasedAt);

    await assert.rejects(
      correctBookingStatus({
        bookingId: corrected.id,
        toStatus: "completed",
        actorUserId: fixture.owner.id,
        actorRole: "owner",
        reason: "Se realizó finalmente",
        now: fixture.at(8 * 60 + 1),
      }),
      (error: unknown) => error instanceof BookingError && error.kind === "conflict",
    );
    assert.equal(
      (await prisma.booking.findUniqueOrThrow({ where: { id: corrected.id } })).commercialStatus,
      "cancelled",
    );
    assert.equal(
      await prisma.auditEvent.count({
        where: { bookingId: corrected.id, eventType: "booking.status_corrected" },
      }),
      0,
    );

    await assert.rejects(
      correctBookingStatus({
        bookingId: corrected.id,
        toStatus: "completed",
        actorUserId: fixture.receptionist.id,
        actorRole: "receptionist",
        reason: "Sin permiso específico",
        now: fixture.at(8 * 60 + 2),
      }),
      (error: unknown) => error instanceof PermissionDeniedError,
    );
    await assert.rejects(
      correctBookingStatus({
        bookingId: corrected.id,
        toStatus: "completed",
        actorUserId: fixture.owner.id,
        actorRole: "owner",
        reason: "   ",
        now: fixture.at(8 * 60 + 3),
      }),
      (error: unknown) => error instanceof BookingError && error.kind === "invalid",
    );

    await transitionBookingAsAdmin({
      bookingId: competitor.id,
      target: "cancelled",
      actorUserId: fixture.owner.id,
      actorRole: "owner",
      reason: "Liberar para corregir",
      now: fixture.at(8 * 60 + 4),
    });
    await correctBookingStatus({
      bookingId: corrected.id,
      toStatus: "completed",
      actorUserId: fixture.owner.id,
      actorRole: "owner",
      reason: "Se realizó finalmente",
      now: fixture.at(8 * 60 + 5),
    });
    const restored = await prisma.booking.findUniqueOrThrow({
      where: { id: corrected.id },
    });
    const restoredAllocation = await prisma.staffAllocation.findFirstOrThrow({
      where: { bookingId: corrected.id },
    });
    const restoredEnvelope = await prisma.bookingEnvelope.findUniqueOrThrow({
      where: { bookingId: corrected.id },
    });
    assert.equal(restored.commercialStatus, "confirmed");
    assert.equal(restored.fulfillmentStatus, "completed");
    assert.equal(restoredAllocation.releasedAt, null);
    assert.equal(
      restoredAllocation.occupiedFrom.getTime(),
      fixture.at(14 * 60 - 5).getTime(),
    );
    assert.equal(
      restoredAllocation.occupiedUntil.getTime(),
      fixture.at(14 * 60 + 40).getTime(),
    );
    assert.equal(
      restoredEnvelope.envelopeFrom.getTime(),
      fixture.at(14 * 60 - 5).getTime(),
    );
    assert.equal(
      restoredEnvelope.envelopeUntil.getTime(),
      fixture.at(14 * 60 + 45).getTime(),
    );
    const correctionAudit = await prisma.auditEvent.findFirstOrThrow({
      where: {
        bookingId: corrected.id,
        eventType: "booking.status_corrected",
      },
    });
    assert.equal(correctionAudit.actorType, "admin");
    assert.equal(correctionAudit.actorRole, "owner");
    assert.equal(correctionAudit.reason, "Se realizó finalmente");
    assert.equal(
      (correctionAudit.oldValues as Record<string, unknown>).status,
      "cancelled",
    );
    assert.equal(
      (correctionAudit.newValues as Record<string, unknown>).status,
      "completed",
    );
    assert.equal(correctionAudit.customerVisible, false);

    // Corregir de completada a cancelada vuelve a liberar la ocupación.
    await correctBookingStatus({
      bookingId: corrected.id,
      toStatus: "cancelled",
      actorUserId: fixture.owner.id,
      actorRole: "owner",
      reason: "Estado final equivocado",
      now: fixture.at(8 * 60 + 6),
    });
    const cancelledAgain = await prisma.booking.findUniqueOrThrow({
      where: { id: corrected.id },
    });
    const releasedAgain = await prisma.staffAllocation.findFirstOrThrow({
      where: { bookingId: corrected.id },
    });
    assert.equal(cancelledAgain.commercialStatus, "cancelled");
    assert.equal(cancelledAgain.fulfillmentStatus, "cancelled");
    assert.ok(releasedAgain.releasedAt);
    assert.equal(
      await prisma.auditEvent.count({
        where: { bookingId: corrected.id, eventType: "booking.status_corrected" },
      }),
      2,
    );
  } finally {
    await fixture.cleanup();
  }
});

test("BC-LIFE-01: la política aceptada queda en snapshot y prevalece ante cambios posteriores", async () => {
  const fixture = await setup();
  try {
    const booking = await createPending(fixture, 18 * 60);
    const bookingStartsAt = fixture.at(18 * 60);
    await confirm(fixture, booking.id);
    const stored = await prisma.booking.findUniqueOrThrow({
      where: { id: booking.id },
      include: { items: { where: { order: 1 }, take: 1 } },
    });
    assert.deepEqual(stored.policySnapshot, {
      allowCancellation: true,
      allowRescheduling: true,
      cancellationMinutes: 60,
      reschedulingMinutes: 60,
    });
    assert.deepEqual(stored.items[0]?.policySnapshot, stored.policySnapshot);

    await prisma.businessSettings.update({
      where: { id: 1 },
      data: {
        allowCancellation: false,
        allowRescheduling: false,
        cancellationMinutes: 600,
        reschedulingMinutes: 600,
      },
    });
    const cancelled = await cancelCustomerBooking({
      bookingId: booking.id,
      customerId: fixture.customerId,
      reason: "Cancelación con política histórica",
      actorUserId: fixture.owner.id,
      now: new Date(bookingStartsAt.getTime() - 120 * 60_000),
    });
    assert.equal(cancelled.id, booking.id);
    const afterCancel = await prisma.booking.findUniqueOrThrow({
      where: { id: booking.id },
    });
    assert.equal(afterCancel.commercialStatus, "cancelled");
    assert.equal(afterCancel.fulfillmentStatus, "cancelled");
    assert.equal(afterCancel.cancellationReason, "Cancelación con política histórica");
    assert.deepEqual(afterCancel.policySnapshot, stored.policySnapshot);

    // La política viva actual sí impediría cancelar otra reserva nueva.
    const restricted = await createBooking(
      {
        customerId: fixture.customerId,
        staffId: fixture.staffId,
        serviceId: fixture.serviceId,
        startsAt: fixture.at(19 * 60),
        source: "manual",
        actor: { type: "admin", userId: fixture.owner.id, channel: "panel" },
      },
      fixture.at(7 * 60 + 2),
    );
    await confirm(fixture, restricted.id, 7 * 60 + 3);
    await assert.rejects(
      cancelCustomerBooking({
        bookingId: restricted.id,
        customerId: fixture.customerId,
        reason: "No debería permitirse",
        now: new Date(fixture.at(19 * 60).getTime() - 120 * 60_000),
      }),
      (error: unknown) => error instanceof BookingError && error.kind === "unavailable",
    );
  } finally {
    await fixture.cleanup();
  }
});
