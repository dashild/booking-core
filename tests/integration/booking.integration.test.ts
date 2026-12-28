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
  rescheduleBookingAsAdmin,
  rescheduleCustomerBooking,
} from "../../src/domain/customer-bookings";
import {
  InvitationError,
  acceptCustomerInvitation,
  getPendingInvitation,
  inviteCustomerAccount,
  linkCustomerAccount,
  resendCustomerInvitation,
  unlinkCustomerAccount,
} from "../../src/domain/customer-invitations";
import { resendNotificationById } from "../../src/lib/booking-notifications";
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
        bufferAfterMinutes: 0,
      },
    });
    serviceId = service.id;
    const staff = await prisma.staff.create({
      data: {
        firstName: "Profesional",
        lastName: suffix,
      },
    });
    staffId = staff.id;
    await prisma.staffService.create({
      data: { staffId, serviceId },
    });
    const customer = await prisma.customer.create({
      data: {
        firstName: "Cliente",
        lastName: suffix,
        contacts: {
          create: [
            {
              type: "phone",
              value: `+3460${Math.floor(1000000 + Math.random() * 8999999)}`,
              isPrimary: true,
            },
          ],
        },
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

    const saved = await prisma.booking.findMany({
      where: { items: { some: { staffId } } },
      include: { items: { orderBy: { order: "asc" } } },
    });
    assert.equal(saved.length, 1);
    assert.equal(saved[0].items[0]!.startsAt.toISOString(), startsAt.toISOString());
    assert.equal(
      saved[0].items[0]!.endsAt.getTime() - saved[0].items[0]!.startsAt.getTime(),
      30 * 60_000,
    );
    assert.equal(saved[0].commercialStatus, "confirmed");
    assert.equal(saved[0].fulfillmentStatus, "scheduled");

    // El GiST de StaffAllocation respalda la exclusión en base de datos.
    const overlapBooking = await prisma.booking.create({
      data: {
        reference: `OVERLAP-${suffix}`,
        customerId,
        priceCents: 1500,
        currency: "EUR",
        policySnapshot: {},
        source: "manual",
      },
      select: { id: true },
    });
    const overlapItem = await prisma.bookingItem.create({
      data: {
        bookingId: overlapBooking.id,
        serviceId,
        staffId,
        order: 1,
        startsAt: new Date(startsAt.getTime() + 15 * 60_000),
        endsAt: new Date(startsAt.getTime() + 45 * 60_000),
        durationMinutes: 30,
        priceCents: 1500,
        currency: "EUR",
        serviceNameSnapshot: service.name,
        staffNameSnapshot: "Profesional",
        policySnapshot: {},
      },
      select: { id: true },
    });
    await assert.rejects(
      prisma.staffAllocation.create({
        data: {
          bookingId: overlapBooking.id,
          bookingItemId: overlapItem.id,
          staffId,
          occupiedFrom: new Date(startsAt.getTime() + 15 * 60_000),
          occupiedUntil: new Date(startsAt.getTime() + 45 * 60_000),
        },
      }),
      /StaffAllocation_staff_no_overlap/,
    );
  } finally {
    if (staffId || customerId) {
      await prisma.booking.deleteMany({
        where: {
          OR: [
            ...(staffId ? [{ items: { some: { staffId } } }] : []),
            ...(customerId ? [{ customerId }] : []),
          ],
        },
      });
    }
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
        bufferAfterMinutes: 0,
      },
    });
    serviceId = service.id;
    const staff = await prisma.staff.create({
      data: {
        firstName: "Profesional",
        lastName: suffix,
      },
    });
    staffId = staff.id;
    await prisma.staffService.create({
      data: { staffId, serviceId },
    });
    const customerEmail = `cliente-${suffix}@example.test`;
    const customer = await prisma.customer.create({
      data: {
        firstName: "Cliente",
        lastName: suffix,
        contacts: {
          create: [
            {
              type: "phone",
              value: `+3461${Math.floor(1000000 + Math.random() * 8999999)}`,
              isPrimary: true,
            },
            { type: "email", value: customerEmail, isPrimary: true },
          ],
        },
      },
    });
    customerId = customer.id;
    const other = await prisma.customer.create({
      data: {
        firstName: "Otro",
        lastName: suffix,
        contacts: {
          create: [
            {
              type: "phone",
              value: `+3462${Math.floor(1000000 + Math.random() * 8999999)}`,
              isPrimary: true,
            },
            {
              type: "email",
              value: `otro-${suffix}@example.test`,
              isPrimary: true,
            },
          ],
        },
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

    await prisma.notificationMessage.create({
      data: {
        bookingId: booking.id,
        kind: "booking_reminder",
        dedupeKey: `${booking.id}:reminder:old`,
        recipient: customerEmail,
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
      include: {
        events: { orderBy: { createdAt: "asc" } },
        notifications: true,
        items: { orderBy: { order: "asc" } },
      },
    });
    assert.equal(moved.items[0]!.startsAt.toISOString(), movedAt.toISOString());
    assert.equal(
      moved.items[0]!.endsAt.getTime() - moved.items[0]!.startsAt.getTime(),
      30 * 60_000,
    );
    assert.ok(moved.events.some((event) => event.type === "modified"));
    assert.ok(
      moved.notifications.some((notification) => notification.kind === "booking_modified"),
    );
    assert.equal(
      moved.notifications.filter(
        (notification) =>
          notification.kind === "booking_reminder" &&
          ["pending", "failed"].includes(notification.status),
      ).length,
      0,
    );

    // La política aceptada en la reserva queda en snapshot: cambiar la
    // configuración actual no altera sus condiciones históricas.
    await prisma.businessSettings.update({
      where: { id: 1 },
      data: { cancellationMinutes: 10 * 24 * 60, allowCancellation: false },
    });

    await prisma.notificationMessage.create({
      data: {
        bookingId: booking.id,
        kind: "booking_reminder",
        dedupeKey: `${booking.id}:reminder:second`,
        recipient: customerEmail,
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
    await prisma.businessSettings.update({
      where: { id: 1 },
      data: { cancellationMinutes: 60, allowCancellation: true },
    });
    const cancelled = await prisma.booking.findUniqueOrThrow({
      where: { id: booking.id },
      include: { events: { orderBy: { createdAt: "asc" } }, notifications: true },
    });
    assert.equal(cancelled.commercialStatus, "cancelled");
    assert.equal(cancelled.fulfillmentStatus, "cancelled");
    assert.equal(cancelled.cancellationReason, "Me surgió un imprevisto");
    const cancelledEvent = cancelled.events.find((event) => event.type === "cancelled");
    assert.ok(cancelledEvent);
    assert.equal(cancelledEvent.reason, "Me surgió un imprevisto");
    assert.equal(cancelledEvent.actor, "customer");
    assert.ok(
      cancelled.notifications.some((notification) => notification.kind === "booking_cancelled"),
    );
    assert.equal(
      cancelled.notifications.filter(
        (notification) =>
          notification.kind === "booking_reminder" &&
          ["pending", "failed"].includes(notification.status),
      ).length,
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

    const failedNotification = await prisma.notificationMessage.create({
      data: {
        bookingId: booking.id,
        kind: "booking_confirmed",
        dedupeKey: `${booking.id}:manual-resend-test`,
        recipient: customerEmail,
        subject: "Reserva confirmada · reenvío",
        text: "Contenido de prueba para reenvío manual.",
        status: "failed",
        attempts: 5,
        lastError: "Fallo de prueba",
      },
    });
    const resend = await resendNotificationById(failedNotification.id);
    assert.equal(resend.ok, true);
    const resent = await prisma.notificationMessage.findUniqueOrThrow({
      where: { id: failedNotification.id },
    });
    assert.equal(resent.status, "sent");
    assert.equal(resent.attempts, 1);
    assert.equal(resent.lastError, null);
    assert.equal((await resendNotificationById("missing-notification")).ok, false);
  } finally {
    if (staffId) {
      await prisma.booking.deleteMany({
        where: { items: { some: { staffId } } },
      });
    }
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

test("BC-SEC-03: la verificación de correo no vincula fichas legacy ajenas por coincidencia de email", async () => {
  const suffix = randomUUID().slice(0, 8);
  const userId = `user-customer-${suffix}`;
  const linkedUserId = `user-linked-${suffix}`;
  const actorId = `user-owner-${suffix}`;
  const customerIds: string[] = [];
  try {
    await prisma.user.create({
      data: {
        id: actorId,
        name: "Owner",
        email: `owner-${suffix}@example.test`,
        emailVerified: true,
        role: "owner",
      },
    });
    const email = `link-${suffix}@example.test`;
    await prisma.user.create({
      data: {
        id: userId,
        name: "Cuenta Nueva",
        email,
        emailVerified: true,
        role: "customer",
      },
    });
    const legacy = await prisma.customer.create({
      data: {
        firstName: "Legacy",
        lastName: suffix,
        contacts: {
          create: [
            {
              type: "phone",
              value: `+3463${Math.floor(1000000 + Math.random() * 8999999)}`,
              isPrimary: true,
            },
            { type: "email", value: email, isPrimary: true },
          ],
        },
      },
    });
    customerIds.push(legacy.id);
    // Antes habría auto-vinculado la ficha legacy por coincidencia de email.
    assert.equal(await linkCustomerForVerifiedUser(userId), null);
    const untouched = await prisma.customer.findUniqueOrThrow({
      where: { id: legacy.id },
    });
    assert.equal(untouched.userId, null);
    assert.equal(untouched.identityStatus, "unverified");
    assert.equal(
      await prisma.customerAccountLink.count({ where: { userId } }),
      0,
    );

    // Un usuario con su propia ficha creada en flujo de registro sí la verifica,
    // pero nunca absorbe otras fichas legacy con el mismo correo.
    await prisma.user.create({
      data: {
        id: linkedUserId,
        name: "Cuenta Propia",
        email: `propia-${suffix}@example.test`,
        emailVerified: true,
        role: "customer",
      },
    });
    const own = await prisma.customer.create({
      data: {
        firstName: "Propia",
        lastName: suffix,
        userId: linkedUserId,
        contacts: {
          create: [
            {
              type: "phone",
              value: `+3464${Math.floor(1000000 + Math.random() * 8999999)}`,
              isPrimary: true,
            },
            {
              type: "email",
              value: `propia-${suffix}@example.test`,
              isPrimary: true,
            },
          ],
        },
      },
    });
    customerIds.push(own.id);
    const verified = await linkCustomerForVerifiedUser(linkedUserId);
    assert.deepEqual(verified, { id: own.id });
    const verifiedRow = await prisma.customer.findUniqueOrThrow({
      where: { id: own.id },
    });
    assert.equal(verifiedRow.identityStatus, "verified");
    const ownLink = await prisma.customerAccountLink.findFirstOrThrow({
      where: { customerId: own.id, userId: linkedUserId },
    });
    assert.equal(ownLink.status, "verified");
    assert.equal(ownLink.method, "registration");
    // La ficha legacy con el mismo email original sigue sin vincular.
    assert.equal(
      (await prisma.customer.findUniqueOrThrow({ where: { id: legacy.id } })).userId,
      null,
    );
    const emailContact = await prisma.customerContact.findFirst({
      where: { customerId: own.id, type: "email" },
    });
    assert.ok(emailContact?.verifiedAt);
  } finally {
    if (customerIds.length > 0) {
      await prisma.customerAccountLink.deleteMany({
        where: { customerId: { in: customerIds } },
      });
      await prisma.customerIdentityVerification.deleteMany({
        where: { customerId: { in: customerIds } },
      });
      await prisma.customerMerge.deleteMany({
        where: {
          OR: [
            { sourceCustomerId: { in: customerIds } },
            { targetCustomerId: { in: customerIds } },
          ],
        },
      });
      await prisma.customer.deleteMany({ where: { id: { in: customerIds } } });
    }
    await prisma.user.deleteMany({
      where: { id: { in: [userId, linkedUserId, actorId] } },
    });
  }
});

test("el panel reprograma una reserva validando disponibilidad y auditoría aunque el cliente no pueda", async () => {
  const previousSettings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  const previousHours = await prisma.businessHour.findMany();
  const previousOutbox = process.env.EMAIL_OUTBOX;
  const outbox = mkdtempSync(join(tmpdir(), "booking-admin-outbox-"));
  process.env.EMAIL_OUTBOX = outbox;
  const suffix = randomUUID().slice(0, 8);
  let staffId = "";
  let serviceId = "";
  let customerId = "";
  const userIds: string[] = [];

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
        allowRescheduling: false,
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
        allowRescheduling: false,
        cancellationMinutes: 60,
        reschedulingMinutes: 60,
      },
    });
    const date = dateInTimeZone(new Date(Date.now() + 6 * 86_400_000), "Europe/Madrid");
    const dayOfWeek = Temporal.PlainDate.from(date).dayOfWeek % 7;
    await prisma.businessHour.create({
      data: { dayOfWeek, opensMinute: 3 * 60, closesMinute: 5 * 60 },
    });
    const service = await prisma.service.create({
      data: {
        name: `Servicio admin ${suffix}`,
        slug: `admin-reschedule-${suffix}`,
        priceCents: 2000,
        durationMinutes: 30,
        bufferAfterMinutes: 0,
      },
    });
    serviceId = service.id;
    const staff = await prisma.staff.create({
      data: {
        firstName: "Admin",
        lastName: suffix,
      },
    });
    staffId = staff.id;
    await prisma.staffService.create({
      data: { staffId, serviceId },
    });
    const customerEmail = `admin-cliente-${suffix}@example.test`;
    const customer = await prisma.customer.create({
      data: {
        firstName: "Cliente",
        lastName: suffix,
        contacts: {
          create: [
            {
              type: "phone",
              value: `+3467${Math.floor(1000000 + Math.random() * 8999999)}`,
              isPrimary: true,
            },
            { type: "email", value: customerEmail, isPrimary: true },
          ],
        },
      },
    });
    customerId = customer.id;
    const adminUser = await prisma.user.create({
      data: {
        id: randomUUID(),
        name: "Admin reprograma",
        email: `admin-reschedule-${suffix}@example.test`,
        emailVerified: true,
        role: "owner",
      },
      select: { id: true },
    });
    userIds.push(adminUser.id);
    const customerUser = await prisma.user.create({
      data: {
        id: randomUUID(),
        name: "Cliente sin permiso de panel",
        email: `customer-reschedule-${suffix}@example.test`,
        emailVerified: true,
        role: "customer",
      },
      select: { id: true },
    });
    userIds.push(customerUser.id);

    const now = new Date();
    const startsAt = localTimeToInstant(date, 3 * 60, "Europe/Madrid");
    const movedAt = localTimeToInstant(date, 3 * 60 + 30, "Europe/Madrid");
    const booking = await createBooking(
      { customerId, staffId, serviceId, startsAt, source: "online" },
      now,
    );
    await prisma.notificationMessage.create({
      data: {
        bookingId: booking.id,
        kind: "booking_reminder",
        dedupeKey: `${booking.id}:reminder:admin-old`,
        recipient: customerEmail,
        subject: "Recordatorio antiguo",
        text: "Recordatorio antiguo",
        scheduledFor: new Date(startsAt.getTime() - 30 * 60_000),
      },
    });

    await assert.rejects(
      rescheduleBookingAsAdmin({
        bookingId: booking.id,
        startsAt: movedAt,
        actorUserId: customerUser.id,
        now,
      }),
      /No tienes permiso/,
    );
    const moved = await rescheduleBookingAsAdmin({
      bookingId: booking.id,
      startsAt: movedAt,
      actorUserId: adminUser.id,
      now,
    });
    assert.equal(moved.priceCents, 2000);
    const movedItem = await prisma.bookingItem.findFirstOrThrow({
      where: { bookingId: booking.id, fulfillment: { not: "cancelled" } },
      orderBy: { order: "asc" },
    });
    assert.equal(movedItem.startsAt.getTime(), movedAt.getTime());
    const saved = await prisma.booking.findUniqueOrThrow({
      where: { id: booking.id },
      include: { events: true, notifications: true, items: true },
    });
    assert.equal(
      saved.items[0]!.endsAt.getTime() - saved.items[0]!.startsAt.getTime(),
      30 * 60_000,
    );
    const modified = saved.events.find((event) => event.type === "modified");
    assert.ok(modified);
    assert.equal(modified.actor, "admin");
    assert.equal(modified.reason, "Reprogramada por el negocio");
    assert.ok(saved.notifications.some((entry) => entry.kind === "booking_modified"));
    assert.equal(
      saved.notifications.filter(
        (entry) =>
          entry.kind === "booking_reminder" &&
          ["pending", "failed"].includes(entry.status),
      ).length,
      0,
    );

    // Availability collision is rejected (another booking occupies 04:00).
    const occupiedAt = localTimeToInstant(date, 4 * 60, "Europe/Madrid");
    await createBooking({
      customerId,
      staffId,
      serviceId,
      startsAt: occupiedAt,
      source: "manual",
    }, now);
    await assert.rejects(
      rescheduleBookingAsAdmin({
        bookingId: booking.id,
        startsAt: occupiedAt,
        actorUserId: adminUser.id,
        now,
      }),
      /ya no está disponible/,
    );
  } finally {
    if (staffId) {
      await prisma.booking.deleteMany({
        where: { items: { some: { staffId } } },
      });
    }
    if (staffId) await prisma.staff.deleteMany({ where: { id: staffId } });
    if (serviceId) await prisma.service.deleteMany({ where: { id: serviceId } });
    if (customerId) await prisma.customer.deleteMany({ where: { id: customerId } });
    if (userIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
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

test("invitación de cliente: crear acceso, activar con token, vincular y desvincular", async () => {
  const suffix = randomUUID().slice(0, 8);
  const customerIds: string[] = [];
  const userIds: string[] = [];
  const actorId = `owner-invite-${suffix}`;
  try {
    await prisma.user.create({
      data: {
        id: actorId,
        name: "Owner Invitaciones",
        email: `owner-invite-${suffix}@example.test`,
        emailVerified: true,
        role: "owner",
      },
    });

    const customerEmail = `invitado-${suffix}@example.test`;
    const customer = await prisma.customer.create({
      data: {
        firstName: "Invitado",
        lastName: suffix,
        contacts: {
          create: [
            {
              type: "phone",
              value: `+3468${Math.floor(1000000 + Math.random() * 8999999)}`,
              isPrimary: true,
            },
            { type: "email", value: customerEmail, isPrimary: true },
          ],
        },
      },
    });
    customerIds.push(customer.id);

    const invited = await inviteCustomerAccount(prisma, customer.id, actorId);
    userIds.push(invited.userId);
    const linkedCustomer = await prisma.customer.findUniqueOrThrow({
      where: { id: customer.id },
    });
    assert.equal(linkedCustomer.userId, invited.userId);
    const pending = await getPendingInvitation(invited.token);
    assert.equal(pending?.user.email, customerEmail);
    assert.equal(pending?.user.emailVerified, false);

    await assert.rejects(
      inviteCustomerAccount(prisma, customer.id, actorId),
      /ya tiene una cuenta web/,
    );

    const resent = await resendCustomerInvitation(prisma, customer.id, actorId);
    assert.equal(resent.mode, "invitation");

    await assert.rejects(
      acceptCustomerInvitation({
        rawToken: invited.token,
        passwordHash: "hash-obsoleto",
      }),
      /no es válido o ha caducado/,
    );

    const token = resent.mode === "invitation" ? resent.token : "";
    await acceptCustomerInvitation({
      rawToken: token,
      passwordHash: "hash-de-prueba",
    });
    const activated = await prisma.user.findUniqueOrThrow({
      where: { id: invited.userId },
      include: { accounts: true },
    });
    assert.equal(activated.emailVerified, true);
    assert.equal(activated.accounts.length, 1);
    assert.equal(activated.accounts[0].providerId, "credential");
    assert.equal(activated.accounts[0].password, "hash-de-prueba");
    const invitedCustomer = await prisma.customer.findUniqueOrThrow({
      where: { id: customer.id },
    });
    assert.equal(invitedCustomer.identityStatus, "verified");
    const acceptedLink = await prisma.customerAccountLink.findFirstOrThrow({
      where: { customerId: customer.id, userId: invited.userId },
    });
    assert.equal(acceptedLink.status, "verified");
    assert.equal(acceptedLink.method, "invitation");
    const verifiedContact = await prisma.customerContact.findFirst({
      where: { customerId: customer.id, type: "email", value: customerEmail },
    });
    assert.ok(verifiedContact?.verifiedAt);
    assert.equal(await getPendingInvitation(token), null);
    await assert.rejects(
      acceptCustomerInvitation({ rawToken: token, passwordHash: "otro" }),
      (error: unknown) =>
        error instanceof InvitationError && /no es válido o ha caducado/.test(error.message),
    );

    const unlinked = await unlinkCustomerAccount(prisma, customer.id, actorId);
    assert.equal(unlinked.removedPendingUser, false);
    const afterUnlink = await prisma.customer.findUniqueOrThrow({
      where: { id: customer.id },
    });
    assert.equal(afterUnlink.userId, null);
    assert.ok(await prisma.user.findUnique({ where: { id: invited.userId } }));
    const revokedLink = await prisma.customerAccountLink.findUniqueOrThrow({
      where: { id: acceptedLink.id },
    });
    assert.equal(revokedLink.status, "revoked");
    assert.equal(revokedLink.revokedByUserId, actorId);

    const second = await prisma.customer.create({
      data: {
        firstName: "Segundo",
        lastName: suffix,
        contacts: {
          create: [
            {
              type: "phone",
              value: `+3469${Math.floor(1000000 + Math.random() * 8999999)}`,
              isPrimary: true,
            },
            { type: "email", value: customerEmail, isPrimary: true },
          ],
        },
      },
    });
    customerIds.push(second.id);
    // Un contacto legacy sin verificar no acredita titularidad para el vínculo manual.
    await assert.rejects(
      linkCustomerAccount(
        prisma,
        second.id,
        customerEmail.toUpperCase(),
        actorId,
      ),
      /no está verificado/,
    );
    await prisma.customerContact.updateMany({
      where: {
        customerId: second.id,
        type: "email",
        value: customerEmail,
      },
      data: { verifiedAt: new Date(), verificationSource: "test" },
    });
    const linked = await linkCustomerAccount(
      prisma,
      second.id,
      customerEmail.toUpperCase(),
      actorId,
    );
    assert.equal(linked.userId, invited.userId);
    assert.equal(linked.verified, true);
    await assert.rejects(
      linkCustomerAccount(prisma, customer.id, customerEmail, actorId),
      /ya está vinculada a otro cliente/,
    );

    // An unverified invitation-only user is deleted when unlinked.
    const pendingCustomer = await prisma.customer.create({
      data: {
        firstName: "Pendiente",
        lastName: suffix,
        contacts: {
          create: [
            {
              type: "phone",
              value: `+3463${Math.floor(1000000 + Math.random() * 8999999)}`,
              isPrimary: true,
            },
            {
              type: "email",
              value: `pendiente-${suffix}@example.test`,
              isPrimary: true,
            },
          ],
        },
      },
    });
    customerIds.push(pendingCustomer.id);
    const pendingInvite = await inviteCustomerAccount(prisma, pendingCustomer.id, actorId);
    userIds.push(pendingInvite.userId);
    const removed = await unlinkCustomerAccount(
      prisma,
      pendingCustomer.id,
      actorId,
    );
    assert.equal(removed.removedPendingUser, true);
    assert.equal(
      await prisma.user.findUnique({ where: { id: pendingInvite.userId } }),
      null,
    );
  } finally {
    if (userIds.length > 0) {
      await prisma.verification.deleteMany({
        where: { value: { in: userIds } },
      });
      await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
    }
    if (customerIds.length > 0) {
      await prisma.customerAccountLink.deleteMany({
        where: { customerId: { in: customerIds } },
      });
      await prisma.customerIdentityVerification.deleteMany({
        where: { customerId: { in: customerIds } },
      });
      await prisma.customerMerge.deleteMany({
        where: {
          OR: [
            { sourceCustomerId: { in: customerIds } },
            { targetCustomerId: { in: customerIds } },
          ],
        },
      });
      await prisma.customer.deleteMany({ where: { id: { in: customerIds } } });
    }
    if (userIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await prisma.user.deleteMany({ where: { id: actorId } });
  }
});

test("reserva online rechaza profesional con publiclyBookable=false y permite con true", async () => {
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
        onlineBooking: true,
      },
      create: {
        id: 1,
        name: "Prueba publiclyBookable",
        timezone: "Europe/Madrid",
        slotMinutes: 15,
        minLeadMinutes: 0,
        maxLeadDays: 365,
        gapMinutes: 0,
        autoConfirm: true,
        onlineBooking: true,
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
        name: `Servicio no publico ${suffix}`,
        slug: `publicly-bookable-${suffix}`,
        priceCents: 1500,
        durationMinutes: 30,
        bufferAfterMinutes: 0,
        bookableOnline: true,
      },
      select: { id: true },
    });
    serviceId = service.id;
    const staff = await prisma.staff.create({
      data: {
        firstName: "Solo",
        lastName: `Interno ${suffix}`,
        publiclyBookable: false,
      },
      select: { id: true },
    });
    staffId = staff.id;
    await prisma.staffService.create({
      data: { staffId, serviceId },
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
          ],
        },
      },
      select: { id: true },
    });
    customerId = customer.id;

    await assert.rejects(
      createBooking({
        customerId,
        staffId,
        serviceId,
        startsAt,
        source: "online",
      }),
      (error: unknown) =>
        error instanceof BookingError &&
        /no está disponible para reservas online/.test(error.message),
    );
    assert.equal(
      await prisma.booking.count({
        where: { customerId, items: { some: { staffId } } },
      }),
      0,
    );

    await prisma.staff.update({
      where: { id: staffId },
      data: { publiclyBookable: true },
    });
    const booking = await createBooking({
      customerId,
      staffId,
      serviceId,
      startsAt,
      source: "online",
    });
    assert.equal(booking.source, "online");
    assert.equal(
      await prisma.booking.count({
        where: { customerId, items: { some: { staffId } } },
      }),
      1,
    );
  } finally {
    if (staffId || customerId) {
      await prisma.booking.deleteMany({
        where: {
          OR: [
            ...(staffId ? [{ items: { some: { staffId } } }] : []),
            ...(customerId ? [{ customerId }] : []),
          ],
        },
      });
    }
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
