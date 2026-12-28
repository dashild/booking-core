import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { Prisma } from "@prisma/client";

import {
  deliverPendingNotifications,
  notifyBookingCreated,
  processDueBookingReminders,
  resendNotificationById,
} from "../../src/lib/booking-notifications";
import { prisma } from "../../src/lib/prisma";

test("notificaciones: deduplicación, reintentos, aviso al negocio, reenvío y recordatorio", async () => {
  const previousSettings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  const previousFetch = globalThis.fetch;
  const previousResendKey = process.env.RESEND_API_KEY;
  const previousEmailFrom = process.env.EMAIL_FROM;
  const previousOutbox = process.env.EMAIL_OUTBOX;
  const suffix = randomUUID().slice(0, 8);
  const customerEmail = `notif-${suffix}@example.test`;
  const alertEmail = `alertas-${suffix}@example.test`;
  const createdBookings: string[] = [];
  let staffId = "";
  let serviceId = "";
  let customerId = "";

  const sent: Array<{ to: string; subject: string; status: number }> = [];
  let failingRecipient = "";

  try {
    await prisma.businessSettings.upsert({
      where: { id: 1 },
      update: { email: alertEmail },
      create: { id: 1, name: "Negocio de prueba", email: alertEmail },
    });
    process.env.RESEND_API_KEY = "re_test_key";
    process.env.EMAIL_FROM = "Norte <no-reply@example.test>";
    delete process.env.EMAIL_OUTBOX;

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.includes("api.resend.com")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          to?: string | string[];
          subject?: string;
        };
        const to = Array.isArray(body.to) ? body.to[0] : body.to ?? "";
        const status = to === failingRecipient ? 500 : 200;
        sent.push({ to, subject: body.subject ?? "", status });
        return new Response(JSON.stringify({ id: `mail-${sent.length}` }), { status });
      }
      return previousFetch(input, init);
    }) as typeof fetch;

    const service = await prisma.service.create({
      data: {
        name: `Notif servicio ${suffix}`,
        slug: `notif-${suffix}`,
        priceCents: 1500,
        durationMinutes: 30,
        bufferAfterMinutes: 0,
      },
    });
    serviceId = service.id;
    const staff = await prisma.staff.create({
      data: {
        firstName: "Notif",
        lastName: suffix,
      },
    });
    staffId = staff.id;
    await prisma.staffService.create({
      data: { staffId: staff.id, serviceId: service.id, enabled: true },
    });
    const customer = await prisma.customer.create({
      data: {
        firstName: "Cliente",
        lastName: suffix,
      },
    });
    await prisma.customerContact.create({
      data: {
        customerId: customer.id,
        type: "phone",
        value: `+3462${Math.floor(1000000 + Math.random() * 8999999)}`,
        isPrimary: true,
      },
    });
    await prisma.customerContact.create({
      data: {
        customerId: customer.id,
        type: "email",
        value: customerEmail,
        isPrimary: true,
      },
    });
    customerId = customer.id;

    const now = new Date();
    const referenceFor = (kind: string) => `NT-${kind}-${suffix}`;
    const statusPairs = {
      pending: { commercialStatus: "pending", fulfillmentStatus: "scheduled" },
      confirmed: { commercialStatus: "confirmed", fulfillmentStatus: "scheduled" },
      cancelled: { commercialStatus: "cancelled", fulfillmentStatus: "cancelled" },
    } as const;
    const createBooking = async (input: {
      kind: string;
      startsAt: Date;
      status: keyof typeof statusPairs;
    }) => {
      const endsAt = new Date(input.startsAt.getTime() + 30 * 60_000);
      const pair = statusPairs[input.status];
      const booking = await prisma.booking.create({
        data: {
          reference: referenceFor(input.kind),
          customerId,
          currency: "EUR",
          policySnapshot: {},
          priceCents: 1500,
          source: "manual",
          commercialStatus: pair.commercialStatus,
          fulfillmentStatus: pair.fulfillmentStatus,
          items: {
            create: {
              serviceId,
              staffId,
              order: 1,
              startsAt: input.startsAt,
              endsAt,
              durationMinutes: 30,
              priceCents: 1500,
              currency: "EUR",
              policySnapshot: {},
              fulfillment: pair.fulfillmentStatus,
              ...(input.status === "cancelled"
                ? { cancelledAt: endsAt }
                : {}),
              serviceNameSnapshot: "Servicio notif",
              staffNameSnapshot: `Notif ${suffix}`,
            },
          },
        },
      });
      createdBookings.push(booking.id);
      return booking;
    };

    // Dedupe: una segunda notificación del mismo tipo no crea ni envía otra.
    const futureBooking = await createBooking({
      kind: "base",
      startsAt: new Date(now.getTime() + 5 * 86_400_000),
      status: "confirmed",
    });
    const firstId = await notifyBookingCreated(futureBooking.id, now);
    assert.ok(firstId);
    const duplicateId = await notifyBookingCreated(futureBooking.id, now);
    assert.equal(duplicateId, null);
    const createdCount = await prisma.notificationMessage.count({
      where: { bookingId: futureBooking.id, kind: "booking_created" },
    });
    assert.equal(createdCount, 1);
    // El encolado no envía en línea; el worker entrega después.
    assert.equal(
      sent.filter((mail) => mail.to === customerEmail && mail.subject.includes("Reserva")).length,
      0,
    );
    const firstDelivery = await deliverPendingNotifications(50, { now });
    assert.equal(firstDelivery, 1);
    assert.equal(
      sent.filter((mail) => mail.to === customerEmail && mail.subject.includes("Reserva")).length,
      1,
    );

    // Reintentos: al agotar el 5.º intento se envía un aviso al email del negocio.
    const retryNotification = await prisma.notificationMessage.create({
      data: {
        bookingId: futureBooking.id,
        kind: "booking_confirmed",
        dedupeKey: `${futureBooking.id}:retry-test-${suffix}`,
        recipient: customerEmail,
        subject: `Reintento ${suffix}`,
        text: "Contenido de reintento",
        status: "failed",
        attempts: 4,
        lastError: "Fallo previo",
        scheduledFor: new Date(now.getTime() - 60_000),
      },
    });
    failingRecipient = customerEmail;
    await deliverPendingNotifications(50, { now: new Date(now.getTime() + 1_000) });
    const exhausted = await prisma.notificationMessage.findUniqueOrThrow({
      where: { id: retryNotification.id },
    });
    assert.equal(exhausted.status, "dead_letter");
    assert.ok(exhausted.deadLetteredAt);
    assert.equal(exhausted.attempts, 5);
    assert.match(exhausted.lastError ?? "", /HTTP 500/);
    const alertsAfterExhaust = sent.filter(
      (mail) => mail.to === alertEmail && mail.subject.includes("No se pudo enviar"),
    );
    assert.equal(alertsAfterExhaust.length, 1);

    // Ya no se reintenta automáticamente al superar los 5 intentos.
    await deliverPendingNotifications(50, { now: new Date(now.getTime() + 2_000) });
    const alertsAfterSecondPass = sent.filter(
      (mail) => mail.to === alertEmail && mail.subject.includes("No se pudo enviar"),
    );
    assert.equal(alertsAfterSecondPass.length, 1);

    // El reenvío manual reinicia el presupuesto de intentos y entrega.
    failingRecipient = "";
    const resent = await resendNotificationById(retryNotification.id);
    assert.equal(resent.ok, true);
    const resentRow = await prisma.notificationMessage.findUniqueOrThrow({
      where: { id: retryNotification.id },
    });
    assert.equal(resentRow.status, "sent");
    assert.equal(resentRow.attempts, 1);
    assert.equal(resentRow.lastError, null);

    // Recordatorio: solo reservas confirmadas dentro de la ventana de 30 min,
    // y una única vez aunque el cron se ejecute de nuevo.
    const reminderNow = new Date(now.getTime() + 10 * 86_400_000);
    const dueStartsAt = new Date(reminderNow.getTime() + 20 * 60_000);
    const dueBooking = await createBooking({
      kind: "due",
      startsAt: dueStartsAt,
      status: "confirmed",
    });
    const lateBooking = await createBooking({
      kind: "late",
      startsAt: new Date(reminderNow.getTime() + 60 * 60_000),
      status: "confirmed",
    });
    const cancelledBooking = await createBooking({
      kind: "cancelled",
      startsAt: new Date(reminderNow.getTime() + 10 * 60_000),
      status: "cancelled",
    });
    const firstRun = await processDueBookingReminders(reminderNow);
    assert.equal(firstRun.remindersQueued, 1);
    const secondRun = await processDueBookingReminders(reminderNow);
    assert.equal(secondRun.remindersQueued, 0);

    const queuedReminder = await prisma.notificationMessage.findFirstOrThrow({
      where: { bookingId: dueBooking.id, kind: "booking_reminder" },
    });
    assert.equal(
      queuedReminder.dedupeKey,
      `${dueBooking.id}:reminder:${dueStartsAt.toISOString()}`,
    );
    assert.equal(queuedReminder.status, "pending");
    await deliverPendingNotifications(50, { now: reminderNow });
    const dueReminder = await prisma.notificationMessage.findMany({
      where: { bookingId: dueBooking.id, kind: "booking_reminder" },
    });
    assert.equal(dueReminder.length, 1);
    assert.equal(dueReminder[0].status, "sent");
    assert.equal(
      await prisma.notificationMessage.count({
        where: { bookingId: { in: [lateBooking.id, cancelledBooking.id] }, kind: "booking_reminder" },
      }),
      0,
    );
  } finally {
    globalThis.fetch = previousFetch;
    if (previousResendKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = previousResendKey;
    if (previousEmailFrom === undefined) delete process.env.EMAIL_FROM;
    else process.env.EMAIL_FROM = previousEmailFrom;
    if (previousOutbox === undefined) delete process.env.EMAIL_OUTBOX;
    else process.env.EMAIL_OUTBOX = previousOutbox;
    if (createdBookings.length > 0) {
      await prisma.booking.deleteMany({ where: { id: { in: createdBookings } } });
    }
    if (staffId) await prisma.staff.deleteMany({ where: { id: staffId } });
    if (serviceId) await prisma.service.deleteMany({ where: { id: serviceId } });
    if (customerId) await prisma.customer.deleteMany({ where: { id: customerId } });
    if (previousSettings) {
      const { id, createdAt, updatedAt, ...restore } = previousSettings;
      void id;
      void createdAt;
      void updatedAt;
      await prisma.businessSettings.update({
        where: { id: 1 },
        data: restore as Prisma.BusinessSettingsUncheckedUpdateInput,
      });
    } else {
      await prisma.businessSettings.deleteMany({ where: { id: 1 } });
    }
  }
});
