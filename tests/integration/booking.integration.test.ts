import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Temporal } from "@js-temporal/polyfill";
import type { Prisma } from "@prisma/client";

import { BookingError, createBooking } from "../../src/domain/bookings";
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
