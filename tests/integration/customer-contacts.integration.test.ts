import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Temporal } from "@js-temporal/polyfill";
import type { Prisma } from "@prisma/client";

import { dateInTimeZone, localTimeToInstant } from "../../src/domain/availability";
import { BookingError, createBooking } from "../../src/domain/bookings";
import {
  CustomerBlockError,
  blockCustomerOnline,
  createCustomerWithContacts,
  detectCustomerDuplicates,
  syncPrimaryContacts,
  unblockCustomerOnline,
} from "../../src/domain/customer-contacts";
import { prisma } from "../../src/lib/prisma";

test("contactos compartidos: dos clientes pueden compartir teléfono y el primario se mantiene normalizado", async () => {
  const suffix = randomUUID().slice(0, 8);
  const sharedPhone = `+3460${Math.floor(1000000 + Math.random() * 8999999)}`;
  const customerIds: string[] = [];
  try {
    const first = await createCustomerWithContacts(prisma, {
      firstName: "Ana",
      lastName: suffix,
      phone: sharedPhone,
      email: `Ana-${suffix}@Example.TEST`,
    });
    customerIds.push(first.id);
    const second = await createCustomerWithContacts(prisma, {
      firstName: "Luis",
      lastName: suffix,
      phone: sharedPhone,
      email: null,
    });
    customerIds.push(second.id);
    assert.notEqual(first.id, second.id);

    const contacts = await prisma.customerContact.findMany({
      where: { customerId: { in: customerIds } },
      orderBy: [{ type: "asc" }, { value: "asc" }],
    });
    assert.equal(contacts.length, 3);
    const shared = contacts.filter((contact) => contact.type === "phone");
    assert.equal(shared.length, 2);
    assert.ok(shared.every((contact) => contact.value === sharedPhone && contact.isPrimary));
    const email = contacts.find((contact) => contact.type === "email");
    assert.equal(email?.value, `ana-${suffix}@example.test`);
    assert.equal(email?.isPrimary, true);

    const duplicates = await detectCustomerDuplicates({
      phone: sharedPhone,
      excludeCustomerId: first.id,
    });
    assert.deepEqual(duplicates, [{ customerId: second.id, reasons: ["phone"] }]);

    // El trigger de base de datos mantiene al primario sincronizado aunque se
    // escriba directamente con Prisma.
    const newPhone = `+3461${Math.floor(1000000 + Math.random() * 8999999)}`;
    await prisma.customer.update({
      where: { id: first.id },
      data: { phone: newPhone, email: `nuevo-${suffix}@example.test` },
    });
    const updated = await prisma.customerContact.findMany({
      where: { customerId: first.id, type: "phone" },
    });
    assert.equal(updated.length, 2);
    assert.equal(updated.find((contact) => contact.isPrimary)?.value, newPhone);
    assert.equal(updated.find((contact) => !contact.isPrimary)?.value, sharedPhone);

    await assert.rejects(
      prisma.customerContact.create({
        data: {
          customerId: first.id,
          type: "phone",
          value: newPhone,
          isPrimary: false,
        },
      }),
    );

    await syncPrimaryContacts(prisma, first.id, { phone: sharedPhone });
    const restored = await prisma.customerContact.findFirstOrThrow({
      where: { customerId: first.id, type: "phone", isPrimary: true },
    });
    assert.equal(restored.value, sharedPhone);
  } finally {
    await prisma.customer.deleteMany({ where: { id: { in: customerIds } } });
  }
});

test("bloqueo online: impide nuevas reservas online, conserva historial y permite manual y admin", async () => {
  const previousSettings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  const previousHours = await prisma.businessHour.findMany();
  const suffix = randomUUID().slice(0, 8);
  let customerId = "";
  let serviceId = "";
  let staffId = "";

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
        allowGuests: true,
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
        onlineBooking: true,
        allowGuests: true,
      },
    });
    const date = dateInTimeZone(new Date(Date.now() + 5 * 86_400_000), "Europe/Madrid");
    const dayOfWeek = Temporal.PlainDate.from(date).dayOfWeek % 7;
    await prisma.businessHour.create({
      data: { dayOfWeek, opensMinute: 3 * 60, closesMinute: 6 * 60 },
    });
    const service = await prisma.service.create({
      data: {
        name: `Servicio bloqueo ${suffix}`,
        slug: `block-${suffix}`,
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
    const phone = `+3462${Math.floor(1000000 + Math.random() * 8999999)}`;
    const customer = await createCustomerWithContacts(prisma, {
      firstName: "Cliente",
      lastName: suffix,
      phone,
      email: `bloqueo-${suffix}@example.test`,
    });
    customerId = customer.id;

    const first = await createBooking(
      {
        customerId,
        staffId,
        serviceId,
        startsAt: localTimeToInstant(date, 3 * 60, "Europe/Madrid"),
        source: "online",
      },
      new Date(),
    );
    assert.equal(first.status, "confirmed");

    const until = new Date(Date.now() + 2 * 86_400_000);
    await blockCustomerOnline({
      customerId,
      reason: "Impago repetido",
      until,
      actorUserId: "owner-1",
    });
    await assert.rejects(
      blockCustomerOnline({ customerId: "missing", reason: "Prueba" }),
      (error: unknown) => error instanceof CustomerBlockError,
    );
    await assert.rejects(
      blockCustomerOnline({ customerId, reason: "   " }),
      (error: unknown) => error instanceof CustomerBlockError,
    );

    await assert.rejects(
      createBooking(
        {
          customerId,
          staffId,
          serviceId,
          startsAt: localTimeToInstant(date, 5 * 60, "Europe/Madrid"),
          source: "online",
        },
        new Date(),
      ),
      (error: unknown) => error instanceof BookingError,
    );

    // El panel/administración puede seguir creando reservas manuales.
    const manual = await createBooking(
      {
        customerId,
        staffId,
        serviceId,
        startsAt: localTimeToInstant(date, 4 * 60, "Europe/Madrid"),
        source: "manual",
      },
      new Date(),
    );
    assert.equal(manual.source, "manual");

    const blocked = await prisma.customer.findUniqueOrThrow({
      where: { id: customerId },
      include: { blockEvents: { orderBy: { createdAt: "asc" } } },
    });
    assert.equal(blocked.active, true);
    assert.equal(blocked.onlineBookingBlocked, true);
    assert.equal(blocked.onlineBookingBlockReason, "Impago repetido");
    assert.equal(blocked.onlineBookingBlockedById, "owner-1");
    assert.equal(blocked.blockEvents.length, 1);
    assert.equal(blocked.blockEvents[0]?.action, "blocked");
    const savedBookings = await prisma.booking.findMany({ where: { staffId } });
    assert.equal(savedBookings.length, 2);

    await unblockCustomerOnline({
      customerId,
      reason: "Revisado",
      actorUserId: "owner-2",
    });
    const unblocked = await prisma.customer.findUniqueOrThrow({
      where: { id: customerId },
      include: { blockEvents: { orderBy: { createdAt: "asc" } } },
    });
    assert.equal(unblocked.onlineBookingBlocked, false);
    assert.equal(unblocked.onlineBookingBlockedUntil, null);
    assert.deepEqual(
      unblocked.blockEvents.map((event) => [event.action, event.actorUserId, event.reason]),
      [
        ["blocked", "owner-1", "Impago repetido"],
        ["unblocked", "owner-2", "Revisado"],
      ],
    );

    const again = await createBooking(
      {
        customerId,
        staffId,
        serviceId,
        startsAt: localTimeToInstant(date, 5 * 60, "Europe/Madrid"),
        source: "online",
      },
      new Date(),
    );
    assert.equal(again.status, "confirmed");
  } finally {
    if (staffId) {
      const bookings = await prisma.booking.findMany({
        where: { staffId },
        select: { id: true },
      });
      if (bookings.length > 0) {
        await prisma.booking.deleteMany({ where: { id: { in: bookings.map((b) => b.id) } } });
      }
      await prisma.staff.deleteMany({ where: { id: staffId } });
    }
    if (serviceId) await prisma.service.deleteMany({ where: { id: serviceId } });
    if (customerId) {
      await prisma.customerBlockEvent.deleteMany({ where: { customerId } });
      await prisma.customer.deleteMany({ where: { id: customerId } });
    }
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
        data: restore as Prisma.BusinessSettingsUncheckedUpdateInput,
      });
    } else {
      await prisma.businessSettings.deleteMany({ where: { id: 1 } });
    }
  }
});
