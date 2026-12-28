import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Temporal } from "@js-temporal/polyfill";

import { dateInTimeZone, localTimeToInstant } from "../../src/domain/availability";
import { BookingError, createBooking } from "../../src/domain/bookings";
import { cancelCustomerBooking } from "../../src/domain/customer-bookings";
import { createGuestBookingArtifacts } from "../../src/domain/guest-access";
import {
  claimNotificationMessages,
  createOutboxMessage,
} from "../../src/domain/notification-outbox";
import {
  deliverPendingNotifications,
  notifyBookingCreated,
  resendNotificationById,
} from "../../src/lib/booking-notifications";
import { prisma } from "../../src/lib/prisma";

function outboxFileCount(dir: string): number {
  try {
    return readdirSync(dir).filter((name) => name.endsWith(".json")).length;
  } catch {
    return 0;
  }
}

async function withEmailOutbox<T>(
  fn: (dir: string) => Promise<T>,
): Promise<T> {
  const previousOutbox = process.env.EMAIL_OUTBOX;
  const previousResend = process.env.RESEND_API_KEY;
  const previousFrom = process.env.EMAIL_FROM;
  const dir = mkdtempSync(join(tmpdir(), "booking-outbox-test-"));
  process.env.EMAIL_OUTBOX = dir;
  delete process.env.RESEND_API_KEY;
  delete process.env.EMAIL_FROM;
  try {
    return await fn(dir);
  } finally {
    if (previousOutbox === undefined) delete process.env.EMAIL_OUTBOX;
    else process.env.EMAIL_OUTBOX = previousOutbox;
    if (previousResend === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = previousResend;
    if (previousFrom === undefined) delete process.env.EMAIL_FROM;
    else process.env.EMAIL_FROM = previousFrom;
    rmSync(dir, { recursive: true, force: true });
  }
}

async function createFixture() {
  const suffix = randomUUID().slice(0, 8);
  const service = await prisma.service.create({
    data: {
      name: `Outbox servicio ${suffix}`,
      slug: `outbox-${suffix}`,
      priceCents: 1800,
      durationMinutes: 30,
      bufferAfterMinutes: 0,
    },
  });
  const staff = await prisma.staff.create({
    data: {
      firstName: "Outbox",
      lastName: suffix,
    },
  });
  await prisma.staffService.create({
    data: { staffId: staff.id, serviceId: service.id, enabled: true },
  });
  const customerEmail = `outbox-${suffix}@example.test`;
  const customer = await prisma.customer.create({
    data: {
      firstName: "Cliente",
      lastName: suffix,
    },
  });
  await prisma.customerContact.createMany({
    data: [
      {
        customerId: customer.id,
        type: "phone",
        value: `+3461${Math.floor(1000000 + Math.random() * 8999999)}`,
        isPrimary: true,
      },
      {
        customerId: customer.id,
        type: "email",
        value: customerEmail,
        isPrimary: true,
      },
    ],
  });
  const startsAt = new Date(Date.now() + 45 * 86_400_000);
  const statusPairs = {
    pending: { commercialStatus: "pending", fulfillmentStatus: "scheduled" },
    confirmed: { commercialStatus: "confirmed", fulfillmentStatus: "scheduled" },
    cancelled: { commercialStatus: "cancelled", fulfillmentStatus: "cancelled" },
  } as const;
  const makeDirectBooking = async (status: "pending" | "confirmed" | "cancelled" = "confirmed") => {
    const endsAt = new Date(startsAt.getTime() + 30 * 60_000);
    const pair = statusPairs[status];
    return prisma.booking.create({
      data: {
        reference: `OUT-${randomUUID().slice(0, 10).toUpperCase()}`,
        customerId: customer.id,
        currency: "EUR",
        policySnapshot: {},
        priceCents: 1800,
        source: "manual",
        commercialStatus: pair.commercialStatus,
        fulfillmentStatus: pair.fulfillmentStatus,
        items: {
          create: {
            serviceId: service.id,
            staffId: staff.id,
            order: 1,
            startsAt,
            endsAt,
            durationMinutes: 30,
            priceCents: 1800,
            currency: "EUR",
            policySnapshot: {},
            fulfillment: pair.fulfillmentStatus,
            serviceNameSnapshot: "Servicio outbox",
            staffNameSnapshot: `Outbox ${suffix}`,
          },
        },
      },
    });
  };
  const cleanup = async () => {
    await prisma.booking.deleteMany({ where: { customerId: customer.id } });
    await prisma.staff.deleteMany({ where: { id: staff.id } });
    await prisma.service.deleteMany({ where: { id: service.id } });
    await prisma.customer.deleteMany({ where: { id: customer.id } });
  };
  return {
    suffix,
    service,
    staff,
    customer,
    customerEmail,
    startsAt,
    makeDirectBooking,
    cleanup,
  };
}

test("outbox atómico: reserva + evento + mensaje pendiente, rollback sin huérfanos y sin tokens", async () => {
  const previousSettings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  const previousHours = await prisma.businessHour.findMany();
  const fixture = await createFixture();
  try {
    await withEmailOutbox(async (dir) => {
      await prisma.businessHour.deleteMany();
      await prisma.businessSettings.upsert({
        where: { id: 1 },
        update: {
          timezone: "Europe/Madrid",
          slotMinutes: 15,
          minLeadMinutes: 0,
          maxLeadDays: 365,
          gapMinutes: 0,
          autoConfirm: true,
        },
        create: {
          id: 1,
          name: "Outbox test",
          timezone: "Europe/Madrid",
          slotMinutes: 15,
          minLeadMinutes: 0,
          maxLeadDays: 365,
          gapMinutes: 0,
          autoConfirm: true,
        },
      });
      const date = dateInTimeZone(new Date(Date.now() + 6 * 86_400_000), "Europe/Madrid");
      const dayOfWeek = Temporal.PlainDate.from(date).dayOfWeek % 7;
      await prisma.businessHour.create({
        data: { dayOfWeek, opensMinute: 3 * 60, closesMinute: 5 * 60 },
      });
      const startsAt = localTimeToInstant(date, 3 * 60, "Europe/Madrid");
      const now = new Date();

      const booking = await createBooking(
        {
          customerId: fixture.customer.id,
          staffId: fixture.staff.id,
          serviceId: fixture.service.id,
          startsAt,
          source: "online",
          actor: { type: "customer", userId: "user-outbox" },
        },
        now,
      );
      const events = await prisma.bookingEvent.findMany({
        where: { bookingId: booking.id },
      });
      const messages = await prisma.notificationMessage.findMany({
        where: { bookingId: booking.id },
      });
      assert.equal(events.length, 1);
      assert.equal(messages.length, 1);
      assert.equal(messages[0].kind, "booking_created");
      assert.equal(messages[0].status, "pending");
      assert.equal(messages[0].version, 1);
      assert.equal(outboxFileCount(dir), 0, "el encolado no envía en línea");

      // El conflicto GiST revierte la reserva completa: sin evento ni outbox huérfanos.
      await assert.rejects(
        createBooking(
          {
            customerId: fixture.customer.id,
            staffId: fixture.staff.id,
            serviceId: fixture.service.id,
            startsAt,
            source: "online",
          },
          now,
        ),
        (error: unknown) =>
          error instanceof BookingError &&
          (error.kind === "conflict" || error.kind === "unavailable"),
      );
      assert.equal(
        await prisma.bookingEvent.count({ where: { bookingId: booking.id } }),
        1,
      );
      assert.equal(
        await prisma.notificationMessage.count({
          where: { bookingId: booking.id },
        }),
        1,
      );

      // Tokens de invitado nunca se guardan en el outbox/mensajes.
      const artifacts = await createGuestBookingArtifacts(booking.id, {
        requireVerification: true,
        method: "link",
      });
      assert.ok(artifacts.accessToken.length >= 20);
      assert.ok(artifacts.verification?.method === "link");
      const verificationToken =
        artifacts.verification?.method === "link"
          ? artifacts.verification.token
          : "";
      const stored = await prisma.notificationMessage.findMany({
        where: { bookingId: booking.id },
      });
      const serialized = JSON.stringify(stored);
      assert.equal(serialized.includes(artifacts.accessToken), false);
      assert.equal(serialized.includes(verificationToken), false);
      assert.equal(serialized.includes("token="), false);
      assert.equal(/\/reserva\/[A-Za-z0-9_-]{20,}/.test(serialized), false);

      // El guard del outbox rechaza cualquier contenido con token/OTP.
      await assert.rejects(
        prisma.$transaction((tx) =>
          createOutboxMessage(tx, {
            bookingId: booking.id,
            kind: "booking_modified",
            dedupeKey: `${booking.id}:secret-guard-${randomUUID()}`,
            recipient: fixture.customerEmail,
            subject: "Prueba",
            text: `Gestiona tu reserva: https://example.test/reserva/${"a".repeat(32)}`,
          }),
        ),
        /token|secreto/i,
      );
    });
  } finally {
    await fixture.cleanup();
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
  }
});

test("dos workers concurrentes no duplican: claim SKIP LOCKED + lease", async () => {
  const fixture = await createFixture();
  try {
    await withEmailOutbox(async (dir) => {
      const booking = await fixture.makeDirectBooking("confirmed");
      const now = new Date();
      const message = await prisma.notificationMessage.create({
        data: {
          bookingId: booking.id,
          kind: "booking_created",
          dedupeKey: `${booking.id}:concurrent-${randomUUID()}`,
          recipient: fixture.customerEmail,
          subject: "Prueba concurrente",
          text: "Contenido concurrente",
          scheduledFor: new Date(now.getTime() - 1_000),
        },
      });
      const [first, second] = await Promise.all([
        deliverPendingNotifications(50, {
          now,
          workerId: "worker-a",
          leaseMs: 30_000,
        }),
        deliverPendingNotifications(50, {
          now,
          workerId: "worker-b",
          leaseMs: 30_000,
        }),
      ]);
      assert.equal(first + second, 1);
      assert.equal(outboxFileCount(dir), 1);
      const saved = await prisma.notificationMessage.findUniqueOrThrow({
        where: { id: message.id },
      });
      assert.equal(saved.status, "sent");
      assert.equal(saved.attempts, 1);
      // Un segundo pase no reenvía un mensaje ya enviado.
      assert.equal(
        await deliverPendingNotifications(50, { now, workerId: "worker-c" }),
        0,
      );
      assert.equal(outboxFileCount(dir), 1);
    });
  } finally {
    await fixture.cleanup();
  }
});

test("crash del worker: el lease expira y otro worker reintenta sin perder el mensaje", async () => {
  const fixture = await createFixture();
  try {
    await withEmailOutbox(async (dir) => {
      const booking = await fixture.makeDirectBooking("confirmed");
      const now = new Date();
      const message = await prisma.notificationMessage.create({
        data: {
          bookingId: booking.id,
          kind: "booking_created",
          dedupeKey: `${booking.id}:crash-${randomUUID()}`,
          recipient: fixture.customerEmail,
          subject: "Prueba crash",
          text: "Contenido crash",
          scheduledFor: new Date(now.getTime() - 1_000),
        },
      });
      const crashedClaim = await prisma.$transaction((tx) =>
        claimNotificationMessages(tx, {
          limit: 5,
          workerId: "worker-crashed",
          now,
          leaseMs: 1_000,
          notificationId: message.id,
        }),
      );
      assert.equal(crashedClaim.length, 1);
      assert.equal(crashedClaim[0].attempts, 1);
      assert.equal(outboxFileCount(dir), 0);

      // Mientras el lease está activo, otro worker no puede reclamarlo.
      assert.equal(
        await deliverPendingNotifications(50, {
          now: new Date(now.getTime() + 500),
          workerId: "worker-b",
        }),
        0,
      );
      assert.equal(outboxFileCount(dir), 0);

      // Al expirar el lease, el mensaje se reintenta (at-least-once).
      assert.equal(
        await deliverPendingNotifications(50, {
          now: new Date(now.getTime() + 2_000),
          workerId: "worker-b",
        }),
        1,
      );
      const saved = await prisma.notificationMessage.findUniqueOrThrow({
        where: { id: message.id },
      });
      assert.equal(saved.status, "sent");
      assert.equal(saved.attempts, 2);
      assert.equal(outboxFileCount(dir), 1);
    });
  } finally {
    await fixture.cleanup();
  }
});

test("supersesión: mensajes obsoletos no se entregan y el reenvío de un obsoleto se rechaza", async () => {
  const previousSettings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  const fixture = await createFixture();
  try {
    await withEmailOutbox(async (dir) => {
      await prisma.businessSettings.upsert({
        where: { id: 1 },
        update: { allowCancellation: true, cancellationMinutes: 60 },
        create: {
          id: 1,
          name: "Outbox test",
          allowCancellation: true,
          cancellationMinutes: 60,
        },
      });
      const booking = await fixture.makeDirectBooking("confirmed");
      const now = new Date();
      const created = await notifyBookingCreated(booking.id, now);
      assert.ok(created);
      const reminder = await prisma.notificationMessage.create({
        data: {
          bookingId: booking.id,
          kind: "booking_reminder",
          dedupeKey: `${booking.id}:reminder:old`,
          recipient: fixture.customerEmail,
          subject: "Recordatorio obsoleto",
          text: "Recordatorio obsoleto",
          scheduledFor: new Date(now.getTime() + 3_600_000),
        },
      });

      await cancelCustomerBooking({
        bookingId: booking.id,
        customerId: fixture.customer.id,
        reason: "Cambio de planes",
        actorUserId: "user-outbox",
        now,
      });

      const messages = await prisma.notificationMessage.findMany({
        where: { bookingId: booking.id },
        orderBy: { version: "asc" },
      });
      const createdRow = messages.find((message) => message.id === created);
      const reminderRow = messages.find((message) => message.id === reminder.id);
      const cancelledRow = messages.find(
        (message) => message.kind === "booking_cancelled",
      );
      assert.ok(createdRow && reminderRow && cancelledRow);
      assert.equal(createdRow.status, "superseded");
      assert.equal(createdRow.supersededByVersion, cancelledRow.version);
      assert.ok(createdRow.supersededAt);
      assert.equal(reminderRow.status, "superseded");
      assert.equal(cancelledRow.status, "pending");
      assert.equal(cancelledRow.version, 2);

      const delivered = await deliverPendingNotifications(50, { now });
      assert.equal(delivered, 1);
      assert.equal(outboxFileCount(dir), 1);
      const sent = await prisma.notificationMessage.findMany({
        where: { bookingId: booking.id, status: "sent" },
      });
      assert.equal(sent.length, 1);
      assert.equal(sent[0].kind, "booking_cancelled");

      const resendSuperseded = await resendNotificationById(createdRow.id);
      assert.equal(resendSuperseded.ok, false);
      assert.match(resendSuperseded.message, /reemplazada/i);
    });
  } finally {
    await fixture.cleanup();
    if (previousSettings) {
      const { id, createdAt, updatedAt, ...restore } = previousSettings;
      void id;
      void createdAt;
      void updatedAt;
      await prisma.businessSettings.update({
        where: { id: 1 },
        data: restore as never,
      });
    }
  }
});

test("backoff, DLQ y reenvío manual seguro", async () => {
  const previousSettings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  const fixture = await createFixture();
  const previousOutbox = process.env.EMAIL_OUTBOX;
  const previousResend = process.env.RESEND_API_KEY;
  const previousFrom = process.env.EMAIL_FROM;
  try {
    await prisma.businessSettings.upsert({
      where: { id: 1 },
      update: { email: "" },
      create: { id: 1, name: "Outbox test", email: "" },
    });
    delete process.env.EMAIL_OUTBOX;
    delete process.env.RESEND_API_KEY;
    delete process.env.EMAIL_FROM;
    const booking = await fixture.makeDirectBooking("confirmed");
    const now = new Date();
    const message = await prisma.notificationMessage.create({
      data: {
        bookingId: booking.id,
        kind: "booking_created",
        dedupeKey: `${booking.id}:dlq-${randomUUID()}`,
        recipient: fixture.customerEmail,
        subject: "Prueba DLQ",
        text: "Contenido DLQ",
        scheduledFor: new Date(now.getTime() - 1_000),
        maxAttempts: 2,
      },
    });

    // Primer fallo: backoff de 1 minuto, aún reintentable.
    const first = await deliverPendingNotifications(50, { now });
    assert.equal(first, 0);
    const afterFirst = await prisma.notificationMessage.findUniqueOrThrow({
      where: { id: message.id },
    });
    assert.equal(afterFirst.status, "failed");
    assert.equal(afterFirst.attempts, 1);
    assert.equal(
      afterFirst.scheduledFor.getTime(),
      now.getTime() + 60_000,
    );
    // Antes del backoff no se reclama.
    assert.equal(
      await deliverPendingNotifications(50, {
        now: new Date(now.getTime() + 30_000),
      }),
      0,
    );

    // Segundo fallo: DLQ definitiva.
    const second = await deliverPendingNotifications(50, {
      now: new Date(now.getTime() + 60_000),
    });
    assert.equal(second, 0);
    const dead = await prisma.notificationMessage.findUniqueOrThrow({
      where: { id: message.id },
    });
    assert.equal(dead.status, "dead_letter");
    assert.equal(dead.attempts, 2);
    assert.ok(dead.deadLetteredAt);
    // La DLQ no se reintenta automáticamente.
    assert.equal(outboxFileCount(join(tmpdir(), "nonexistent-outbox")), 0);
    assert.equal(
      await deliverPendingNotifications(50, {
        now: new Date(now.getTime() + 10 * 60_000),
      }),
      0,
    );

    // Reenvío manual: pasa por el outbox, intenta entregar y deja sent.
    const dir = mkdtempSync(join(tmpdir(), "booking-outbox-resend-"));
    process.env.EMAIL_OUTBOX = dir;
    const resent = await resendNotificationById(message.id);
    assert.equal(resent.ok, true);
    const saved = await prisma.notificationMessage.findUniqueOrThrow({
      where: { id: message.id },
    });
    assert.equal(saved.status, "sent");
    assert.equal(saved.attempts, 1);
    assert.equal(saved.lastError, null);
    assert.equal(outboxFileCount(dir), 1);
    rmSync(dir, { recursive: true, force: true });
  } finally {
    await fixture.cleanup();
    if (previousOutbox === undefined) delete process.env.EMAIL_OUTBOX;
    else process.env.EMAIL_OUTBOX = previousOutbox;
    if (previousResend === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = previousResend;
    if (previousFrom === undefined) delete process.env.EMAIL_FROM;
    else process.env.EMAIL_FROM = previousFrom;
    if (previousSettings) {
      const { id, createdAt, updatedAt, ...restore } = previousSettings;
      void id;
      void createdAt;
      void updatedAt;
      await prisma.businessSettings.update({
        where: { id: 1 },
        data: restore as never,
      });
    }
  }
});
