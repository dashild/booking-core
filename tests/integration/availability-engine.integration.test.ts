import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Temporal } from "@js-temporal/polyfill";
import type { Prisma } from "@prisma/client";

import { localTimeToInstant } from "../../src/domain/availability";
import { BookingError, createBooking } from "../../src/domain/bookings";
import { rescheduleCustomerBooking } from "../../src/domain/customer-bookings";
import { getPublicAvailability } from "../../src/domain/public-availability";
import { prisma } from "../../src/lib/prisma";

async function setup(options?: {
  staffServiceOverride?: Partial<{
    priceCents: number | null;
    durationMinutes: number | null;
    bufferBeforeMinutes: number | null;
    bufferAfterMinutes: number | null;
    bookableOnline: boolean | null;
    enabled: boolean;
    policyOverrides: Prisma.InputJsonObject;
  }>;
  serviceOverride?: Partial<{
    bufferAfterMinutes: number;
    bufferBeforeMinutes: number;
    bookableOnline: boolean;
    policyOverrides: Prisma.InputJsonObject;
  }>;
}) {
  const suffix = randomUUID().slice(0, 8);
  const previousSettings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  const previousHours = await prisma.businessHour.findMany();
  await prisma.businessHour.deleteMany();
  await prisma.businessSettings.upsert({
    where: { id: 1 },
    update: {
      timezone: "Europe/Madrid",
      slotMinutes: 15,
      minLeadMinutes: 0,
      maxLeadDays: 365,
      gapMinutes: 5,
      autoConfirm: true,
      allowCancellation: true,
      allowRescheduling: true,
      cancellationMinutes: 60,
      reschedulingMinutes: 60,
      currency: "EUR",
    },
    create: {
      id: 1,
      name: "Engine test",
      timezone: "Europe/Madrid",
      slotMinutes: 15,
      minLeadMinutes: 0,
      maxLeadDays: 365,
      gapMinutes: 5,
      autoConfirm: true,
      allowCancellation: true,
      allowRescheduling: true,
      cancellationMinutes: 60,
      reschedulingMinutes: 60,
      currency: "EUR",
    },
  });
  const date = Temporal.PlainDate.from(
    new Date(Date.now() + 8 * 86_400_000).toISOString().slice(0, 10),
  )
    .add({ days: 1 })
    .toString();
  const dayOfWeek = Temporal.PlainDate.from(date).dayOfWeek % 7;
  await prisma.businessHour.create({
    data: { dayOfWeek, opensMinute: 9 * 60, closesMinute: 15 * 60 },
  });
  const service = await prisma.service.create({
    data: {
      name: `Engine servicio ${suffix}`,
      slug: `engine-${suffix}`,
      priceCents: 2000,
      durationMinutes: 30,
      bufferAfterMinutes: 10,
      ...options?.serviceOverride,
    },
    select: { id: true },
  });
  const staff = await prisma.staff.create({
    data: {
      firstName: "Engine",
      lastName: suffix,
    },
    select: { id: true },
  });
  await prisma.staffService.create({
    data: { staffId: staff.id, serviceId: service.id },
  });
  if (options?.staffServiceOverride) {
    await prisma.staffService.update({
      where: { staffId_serviceId: { staffId: staff.id, serviceId: service.id } },
      data: options.staffServiceOverride,
    });
  }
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
            value: `engine-${suffix}@example.test`,
            isPrimary: true,
          },
        ],
      },
    },
    select: { id: true },
  });
  const cleanup = async () => {
    const bookings = await prisma.booking.findMany({
      where: {
        OR: [
          { customerId: customer.id },
          { items: { some: { staffId: staff.id } } },
        ],
      },
      select: { id: true },
    });
    const bookingIds = bookings.map((row) => row.id);
    if (bookingIds.length > 0) {
      await prisma.booking.deleteMany({ where: { id: { in: bookingIds } } });
    }
    await prisma.hold.deleteMany({ where: { staffId: staff.id } });
    await prisma.staff.deleteMany({ where: { id: staff.id } });
    await prisma.service.deleteMany({ where: { id: service.id } });
    await prisma.customer.deleteMany({ where: { id: customer.id } });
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
  return { suffix, date, serviceId: service.id, staffId: staff.id, customerId: customer.id, cleanup };
}

test("BC-FND-03: disponibilidad usa valores efectivos StaffService, márgenes Bpre/Bpost/G y allocations/envelope", async () => {
  const fixture = await setup({
    staffServiceOverride: {
      priceCents: 3333,
      durationMinutes: 60,
      bufferBeforeMinutes: 10,
      bufferAfterMinutes: 15,
      bookableOnline: true,
      policyOverrides: { reschedulingMinutes: 999_999 },
    },
  });
  try {
    const slots = await getPublicAvailability({
      date: fixture.date,
      serviceId: fixture.serviceId,
      now: new Date(),
    });
    assert.ok(slots.length > 0);
    // Primer slot válido: 09:15 (09:00 no cabe porque Bpre=10 saldría a 08:50).
    assert.equal(
      slots[0].startsAt.getTime(),
      localTimeToInstant(fixture.date, 9 * 60 + 15, "Europe/Madrid").getTime(),
    );
    assert.equal(
      slots[0].startsAt.getTime() - slots[0].occupiedFrom.getTime(),
      10 * 60_000,
    );
    assert.equal(
      slots[0].occupiedUntil.getTime() - slots[0].endsAt.getTime(),
      (15 + 5) * 60_000,
    );

    const start = localTimeToInstant(fixture.date, 10 * 60, "Europe/Madrid");
    assert.ok(slots.some((slot) => slot.startsAt.getTime() === start.getTime()));
    const now = new Date();
    const booking = await createBooking(
      {
        customerId: fixture.customerId,
        staffId: fixture.staffId,
        serviceId: fixture.serviceId,
        startsAt: start,
        source: "online",
        actor: { type: "customer", userId: "engine-user" },
      },
      now,
    );
    assert.equal(booking.priceCents, 3333);
    const item = await prisma.bookingItem.findFirstOrThrow({
      where: { bookingId: booking.id },
    });
    assert.equal(item.priceCents, 3333);
    assert.equal(item.durationMinutes, 60);
    assert.equal(item.bufferBeforeMinutes, 10);
    assert.equal(item.bufferAfterMinutes, 15);
    assert.equal(item.gapMinutes, 5);
    assert.equal(item.startsAt.getTime(), start.getTime());
    assert.equal(item.endsAt.getTime(), start.getTime() + 60 * 60_000);
    const allocation = await prisma.staffAllocation.findFirstOrThrow({
      where: { bookingId: booking.id, releasedAt: null },
    });
    assert.equal(allocation.occupiedFrom.getTime(), start.getTime() - 10 * 60_000);
    assert.equal(
      allocation.occupiedUntil.getTime(),
      item.endsAt.getTime() + 15 * 60_000,
    );
    const envelope = await prisma.bookingEnvelope.findUniqueOrThrow({
      where: { bookingId: booking.id },
    });
    assert.equal(envelope.envelopeFrom.getTime(), start.getTime() - 10 * 60_000);
    assert.equal(
      envelope.envelopeUntil.getTime(),
      start.getTime() + (60 + 15 + 5) * 60_000,
    );

    // La política efectiva del StaffService (override más restrictivo) bloquea reprogramar.
    await assert.rejects(
      rescheduleCustomerBooking({
        bookingId: booking.id,
        customerId: fixture.customerId,
        startsAt: localTimeToInstant(fixture.date, 11 * 60, "Europe/Madrid"),
        now,
      }),
      (error: unknown) =>
        error instanceof BookingError && /plazo mínimo/.test(error.message),
    );

    // bookableOnline=false en StaffService oculta la disponibilidad pública.
    await prisma.staffService.update({
      where: { staffId_serviceId: { staffId: fixture.staffId, serviceId: fixture.serviceId } },
      data: { bookableOnline: false },
    });
    assert.equal(
      (
        await getPublicAvailability({
          date: fixture.date,
          serviceId: fixture.serviceId,
          now,
        })
      ).length,
      0,
    );
    await prisma.staffService.update({
      where: { staffId_serviceId: { staffId: fixture.staffId, serviceId: fixture.serviceId } },
      data: { bookableOnline: true, enabled: false },
    });
    assert.equal(
      (
        await getPublicAvailability({
          date: fixture.date,
          serviceId: fixture.serviceId,
          now,
        })
      ).length,
      0,
    );
  } finally {
    await fixture.cleanup();
  }
});

test("BC-FND-03: holds activos bloquean, los vencidos no y se expiran de forma perezosa", async () => {
  const fixture = await setup();
  try {
    const now = new Date();
    const blockedStart = localTimeToInstant(fixture.date, 12 * 60, "Europe/Madrid");
    await prisma.hold.create({
      data: {
        staffId: fixture.staffId,
        customerId: fixture.customerId,
        kind: "general",
        startsAt: blockedStart,
        endsAt: new Date(blockedStart.getTime() + 45 * 60_000),
        expiresAt: new Date(now.getTime() + 60 * 60_000),
        status: "active",
      },
    });
    assert.ok(
      !(
        await getPublicAvailability({
          date: fixture.date,
          serviceId: fixture.serviceId,
          now,
        })
      ).some((slot) => slot.startsAt.getTime() === blockedStart.getTime()),
    );
    await assert.rejects(
      createBooking(
        {
          customerId: fixture.customerId,
          staffId: fixture.staffId,
          serviceId: fixture.serviceId,
          startsAt: blockedStart,
          source: "online",
        },
        now,
      ),
      (error: unknown) => error instanceof BookingError && error.kind === "unavailable",
    );

    const expiredStart = localTimeToInstant(fixture.date, 13 * 60, "Europe/Madrid");
    const expiredHold = await prisma.hold.create({
      data: {
        staffId: fixture.staffId,
        customerId: fixture.customerId,
        kind: "verification",
        startsAt: expiredStart,
        endsAt: new Date(expiredStart.getTime() + 45 * 60_000),
        expiresAt: new Date(now.getTime() - 60_000),
        status: "active",
      },
      select: { id: true },
    });
    const slots = await getPublicAvailability({
      date: fixture.date,
      serviceId: fixture.serviceId,
      now,
    });
    assert.ok(slots.some((slot) => slot.startsAt.getTime() === expiredStart.getTime()));
    const booking = await createBooking(
      {
        customerId: fixture.customerId,
        staffId: fixture.staffId,
        serviceId: fixture.serviceId,
        startsAt: expiredStart,
        source: "online",
      },
      now,
    );
    const bookingItem = await prisma.bookingItem.findFirstOrThrow({
      where: { bookingId: booking.id },
    });
    assert.equal(bookingItem.startsAt.getTime(), expiredStart.getTime());
    const savedHold = await prisma.hold.findUniqueOrThrow({
      where: { id: expiredHold.id },
      select: { status: true },
    });
    assert.equal(savedHold.status, "expired");
  } finally {
    await fixture.cleanup();
  }
});

test("BC-FND-03: creación idempotente devuelve la misma reserva y rechaza reutilizar la clave con otros datos", async () => {
  const fixture = await setup();
  try {
    const now = new Date();
    const start = localTimeToInstant(fixture.date, 10 * 60, "Europe/Madrid");
    const key = `idem-${fixture.suffix}`;
    const input = {
      customerId: fixture.customerId,
      staffId: fixture.staffId,
      serviceId: fixture.serviceId,
      startsAt: start,
      source: "online" as const,
      idempotencyKey: key,
      actor: { type: "customer" as const, userId: "engine-user" },
    };
    const first = await createBooking(input, now);
    const second = await createBooking(input, now);
    assert.equal(second.id, first.id);
    assert.equal(
      await prisma.booking.count({
        where: { items: { some: { staffId: fixture.staffId } } },
      }),
      1,
    );
    assert.equal(
      await prisma.bookingEvent.count({ where: { bookingId: first.id, type: "created" } }),
      1,
    );
    assert.equal(
      await prisma.notificationMessage.count({
        where: { bookingId: first.id, kind: "booking_created" },
      }),
      1,
    );
    assert.equal(
      (
        await prisma.idempotencyRecord.findUniqueOrThrow({
          where: { scope_key: { scope: "booking.create", key } },
          select: { requestHash: true },
        })
      ).requestHash.length,
      64,
    );

    await assert.rejects(
      createBooking(
        {
          ...input,
          startsAt: localTimeToInstant(fixture.date, 11 * 60, "Europe/Madrid"),
        },
        now,
      ),
      (error: unknown) =>
        error instanceof BookingError &&
        error.kind === "conflict" &&
        /datos distintos/.test(error.message),
    );
    assert.equal(
      await prisma.booking.count({
        where: { items: { some: { staffId: fixture.staffId } } },
      }),
      1,
    );
  } finally {
    await prisma.idempotencyRecord.deleteMany({
      where: { key: `idem-${fixture.suffix}` },
    });
    await fixture.cleanup();
  }
});
