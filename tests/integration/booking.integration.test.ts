import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Temporal } from "@js-temporal/polyfill";
import type { Prisma } from "@prisma/client";

import { linkCustomerForVerifiedUser } from "../../src/domain/customer-accounts";
import {
  BookingError,
  createBooking,
} from "../../src/domain/bookings";
import {
  cancelCustomerBooking,
  rescheduleCustomerBooking,
} from "../../src/domain/customer-bookings";
import { dateInTimeZone, localTimeToInstant } from "../../src/domain/availability";
import { prisma } from "../../src/lib/prisma";

test("reservas concurrentes: solo una ocupa la franja y la exclusión GiST actúa como respaldo", async () => {
  const previousSettings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  const previousHours = await prisma.businessHour.findMany();
  const suffix = randomUUID().slice(0, 8);
  let staffId = "";
  let serviceId = "";
  let customerId = "";

  try {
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
        name: "Prueba de integración",
        timezone: "Europe/Madrid",
        slotMinutes: 15,
        minLeadMinutes: 0,
        maxLeadDays: 365,
        gapMinutes: 0,
        autoConfirm: true,
      },
    });

    const date = dateInTimeZone(new Date(Date.now() + 3 * 86_400_000), "Europe/Madrid");
    const dayOfWeek = Temporal.PlainDate.from(date).dayOfWeek % 7;
    await prisma.businessHour.create({
      data: { dayOfWeek, opensMinute: 3 * 60, closesMinute: 4 * 60 },
    });
    const startsAt = localTimeToInstant(date, 3 * 60, "Europe/Madrid");

    const service = await prisma.service.create({
      data: {
        name: `Servicio concurrencia ${suffix}`,
        slug: `integration-${suffix}`,
        priceCents: 1500,
        durationMinutes: 30,
        bufferMinutes: 0,
      },
    });
    serviceId = service.id;
    const staff = await prisma.staff.create({
      data: {
        firstName: "Profesional",
        lastName: suffix,
        services: { connect: { id: service.id } },
      },
    });
    staffId = staff.id;
    const customer = await prisma.customer.create({
      data: {
        firstName: "Cliente",
        lastName: suffix,
        phone: `+3460${Math.floor(1000000 + Math.random() * 8999999)}`,
      },
    });
    customerId = customer.id;

    const attempts = await Promise.all(
      Array.from({ length: 5 }, () =>
        createBooking({
          customerId,
          staffId,
          serviceId,
          startsAt,
          source: "manual",
        }).then(
          (booking) => ({ ok: true as const, booking }),
          (error: unknown) => ({ ok: false as const, error }),
        ),
      ),
    );
    assert.equal(attempts.filter((entry) => entry.ok).length, 1);
    const failures = attempts.filter((entry) => !entry.ok);
    assert.equal(failures.length, 4);
    assert.ok(failures.every((entry) => entry.error instanceof BookingError));

    const saved = await prisma.booking.findMany({ where: { staffId } });
    assert.equal(saved.length, 1);
    assert.equal(saved[0].startsAt.toISOString(), startsAt.toISOString());
    assert.equal(saved[0].endsAt.getTime() - saved[0].startsAt.getTime(), 30 * 60_000);
    assert.equal(saved[0].status, "confirmed");

    await assert.rejects(
      prisma.booking.create({
        data: {
          reference: `OVERLAP-${suffix}`,
          customerId,
          staffId,
          serviceId,
          startsAt: new Date(startsAt.getTime() + 15 * 60_000),
          endsAt: new Date(startsAt.getTime() + 45 * 60_000),
          occupiedUntil: new Date(startsAt.getTime() + 45 * 60_000),
          durationMinutes: 30,
          priceCents: 1500,
          source: "manual",
        },
      }),
      /Booking_staff_no_overlap|Booking_valid_values/,
    );
  } finally {
    await prisma.booking.deleteMany({ where: { staffId: staffId || undefined } });
    if (staffId) await prisma.staff.deleteMany({ where: { id: staffId } });
    if (serviceId) await prisma.service.deleteMany({ where: { id: serviceId } });
    if (customerId) await prisma.customer.deleteMany({ where: { id: customerId } });
    await prisma.businessHour.deleteMany();
    if (previousHours.length > 0) await prisma.businessHour.createMany({ data: previousHours });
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
    await prisma.$disconnect();
  }
});

test("el cliente reprograma y cancela solo sus reservas con auditoría y sin recordatorios antiguos", async () => {
  const previousSettings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  const previousHours = await prisma.businessHour.findMany();
  const previousOutbox = process.env.EMAIL_OUTBOX;
  const outbox = mkdtempSync(join(tmpdir(), "booking-customer-outbox-"));
  process.env.EMAIL_OUTBOX = outbox;
  const suffix = randomUUID().slice(0, 8);
  let staffId = "";
  let serviceId = "";
  let customerId = "";
  let otherCustomerId = "";

  try {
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
        allowCancellation: true,
        allowRescheduling: true,
        cancellationMinutes: 60,
        reschedulingMinutes: 60,
      },
      create: {
        id: 1,
        name: "Prueba de integración",
        timezone: "Europe/Madrid",
        slotMinutes: 15,
        minLeadMinutes: 0,
        maxLeadDays: 365,
        gapMinutes: 0,
        autoConfirm: true,
        allowCancellation: true,
        allowRescheduling: true,
        cancellationMinutes: 60,
        reschedulingMinutes: 60,
      },
    });
    const date = dateInTimeZone(new Date(Date.now() + 5 * 86_400_000), "Europe/Madrid");
    const dayOfWeek = Temporal.PlainDate.from(date).dayOfWeek % 7;
    await prisma.businessHour.create({
      data: { dayOfWeek, opensMinute: 3 * 60, closesMinute: 5 * 60 },
    });

    const service = await prisma.service.create({
      data: {
        name: `Servicio cliente ${suffix}`,
        slug: `customer-${suffix}`,
        priceCents: 1800,
        durationMinutes: 30,
        bufferMinutes: 0,
      },
    });
    serviceId = service.id;
    const staff = await prisma.staff.create({
      data: {
        firstName: "Profesional",
        lastName: suffix,
        services: { connect: { id: service.id } },
      },
    });
    staffId = staff.id;
    const customer = await prisma.customer.create({
      data: {
        firstName: "Cliente",
        lastName: suffix,
        phone: `+3461${Math.floor(1000000 + Math.random() * 8999999)}`,
        email: `cliente-${suffix}@example.test`,
      },
    });
    customerId = customer.id;
    const other = await prisma.customer.create({
      data: {
        firstName: "Otro",
        lastName: suffix,
        phone: `+3462${Math.floor(1000000 + Math.random() * 8999999)}`,
        email: `otro-${suffix}@example.test`,
      },
    });
    otherCustomerId = other.id;

    const now = new Date();
    const startsAt = localTimeToInstant(date, 3 * 60, "Europe/Madrid");
    const movedAt = localTimeToInstant(date, 3 * 60 + 30, "Europe/Madrid");
    const booking = await createBooking(
      {
        customerId,
        staffId,
        serviceId,
        startsAt,
        source: "online",
        actor: { type: "customer", userId: "user-customer" },
      },
      now,
    );

    const createdEvents = await prisma.bookingEvent.findMany({ where: { bookingId: booking.id } });
    assert.equal(createdEvents.length, 1);
    assert.equal(createdEvents[0].type, "created");
    assert.equal(createdEvents[0].actor, "customer");

    await prisma.bookingNotification.create({
      data: {
        bookingId: booking.id,
        kind: "booking_reminder",
        dedupeKey: `${booking.id}:reminder:old`,
        recipient: customer.email!,
        subject: "Recordatorio antiguo",
        text: "Recordatorio antiguo",
        scheduledFor: new Date(startsAt.getTime() - 30 * 60_000),
      },
    });

    await assert.rejects(
      cancelCustomerBooking({ bookingId: booking.id, customerId: otherCustomerId, now }),
      /Reserva no encontrada/,
    );
    await assert.rejects(
      rescheduleCustomerBooking({
        bookingId: booking.id,
        customerId: otherCustomerId,
        startsAt: movedAt,
        now,
      }),
      /Reserva no encontrada/,
    );

    await rescheduleCustomerBooking({
      bookingId: booking.id,
      customerId,
      startsAt: movedAt,
      actorUserId: "user-customer",
      now,
    });
    const moved = await prisma.booking.findUniqueOrThrow({
      where: { id: booking.id },
      include: { events: { orderBy: { createdAt: "asc" } }, notifications: true },
    });
    assert.equal(moved.startsAt.toISOString(), movedAt.toISOString());
    assert.equal(moved.endsAt.getTime() - moved.startsAt.getTime(), 30 * 60_000);
    assert.ok(moved.events.some((event) => event.type === "modified"));
    assert.ok(
      moved.notifications.some((notification) => notification.kind === "booking_modified"),
    );
    assert.equal(
      moved.notifications.filter((notification) => notification.kind === "booking_reminder").length,
      0,
    );

    await prisma.businessSettings.update({
      where: { id: 1 },
      data: { cancellationMinutes: 10 * 24 * 60 },
    });
    await assert.rejects(
      cancelCustomerBooking({ bookingId: booking.id, customerId, now }),
      (error: unknown) => error instanceof BookingError && /plazo mínimo/.test(error.message),
    );
    await prisma.businessSettings.update({
      where: { id: 1 },
      data: { cancellationMinutes: 60 },
    });

    await prisma.bookingNotification.create({
      data: {
        bookingId: booking.id,
        kind: "booking_reminder",
        dedupeKey: `${booking.id}:reminder:second`,
        recipient: customer.email!,
        subject: "Recordatorio antiguo",
        text: "Recordatorio antiguo",
        scheduledFor: new Date(movedAt.getTime() - 30 * 60_000),
      },
    });

    await cancelCustomerBooking({
      bookingId: booking.id,
      customerId,
      reason: "Me surgió un imprevisto",
      actorUserId: "user-customer",
      now,
    });
    const cancelled = await prisma.booking.findUniqueOrThrow({
      where: { id: booking.id },
      include: { events: { orderBy: { createdAt: "asc" } }, notifications: true },
    });
    assert.equal(cancelled.status, "cancelled");
    assert.equal(cancelled.cancellationReason, "Me surgió un imprevisto");
    const cancelledEvent = cancelled.events.find((event) => event.type === "cancelled");
    assert.ok(cancelledEvent);
    assert.equal(cancelledEvent.reason, "Me surgió un imprevisto");
    assert.equal(cancelledEvent.actor, "customer");
    assert.ok(
      cancelled.notifications.some((notification) => notification.kind === "booking_cancelled"),
    );
    assert.equal(
      cancelled.notifications.filter((notification) => notification.kind === "booking_reminder").length,
      0,
    );

    await assert.rejects(
      rescheduleCustomerBooking({
        bookingId: booking.id,
        customerId,
        startsAt: localTimeToInstant(date, 4 * 60, "Europe/Madrid"),
        now,
      }),
      /ya no se puede reprogramar/,
    );
  } finally {
    if (staffId) await prisma.booking.deleteMany({ where: { staffId } });
    if (staffId) await prisma.staff.deleteMany({ where: { id: staffId } });
    if (serviceId) await prisma.service.deleteMany({ where: { id: serviceId } });
    if (customerId) await prisma.customer.deleteMany({ where: { id: customerId } });
    if (otherCustomerId) await prisma.customer.deleteMany({ where: { id: otherCustomerId } });
    await prisma.businessHour.deleteMany();
    if (previousHours.length > 0) await prisma.businessHour.createMany({ data: previousHours });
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
    if (previousOutbox === undefined) delete process.env.EMAIL_OUTBOX;
    else process.env.EMAIL_OUTBOX = previousOutbox;
    rmSync(outbox, { recursive: true, force: true });
  }
});

test("la vinculación automática solo usa un email verificado con una única coincidencia", async () => {
  const suffix = randomUUID().slice(0, 8);
  const userId = `user-customer-${suffix}`;
  const ambiguousUserId = `user-ambiguous-${suffix}`;
  let customerId = "";
  const ambiguousCustomerIds: string[] = [];
  try {
    const email = `link-${suffix}@example.test`;
    await prisma.user.create({
      data: {
        id: userId,
        name: "Cliente Vinculado",
        email,
        emailVerified: true,
        role: "customer",
      },
    });
    const customer = await prisma.customer.create({
      data: {
        firstName: "Cliente",
        lastName: suffix,
        phone: `+3463${Math.floor(1000000 + Math.random() * 8999999)}`,
        email: `LINK-${suffix.toUpperCase()}@EXAMPLE.TEST`,
      },
    });
    customerId = customer.id;
    const linked = await linkCustomerForVerifiedUser(userId);
    assert.deepEqual(linked, { id: customer.id });
    const saved = await prisma.customer.findUniqueOrThrow({ where: { id: customer.id } });
    assert.equal(saved.userId, userId);

    const ambiguousEmail = `ambiguous-${suffix}@example.test`;
    await prisma.user.create({
      data: {
        id: ambiguousUserId,
        name: "Cliente Ambiguo",
        email: ambiguousEmail,
        emailVerified: true,
        role: "customer",
      },
    });
    for (const index of [1, 2]) {
      const duplicate = await prisma.customer.create({
        data: {
          firstName: "Duplicado",
          lastName: `${suffix}-${index}`,
          phone: `+3464${index}${Math.floor(100000 + Math.random() * 899999)}`,
          email: ambiguousEmail,
        },
      });
      ambiguousCustomerIds.push(duplicate.id);
    }
    assert.equal(await linkCustomerForVerifiedUser(ambiguousUserId), null);
    const candidates = await prisma.customer.findMany({
      where: { id: { in: ambiguousCustomerIds } },
      select: { userId: true },
    });
    assert.ok(candidates.every((entry) => entry.userId === null));
  } finally {
    if (customerId) await prisma.customer.deleteMany({ where: { id: customerId } });
    if (ambiguousCustomerIds.length > 0) {
      await prisma.customer.deleteMany({ where: { id: { in: ambiguousCustomerIds } } });
    }
    await prisma.user.deleteMany({ where: { id: { in: [userId, ambiguousUserId] } } });
  }
});
