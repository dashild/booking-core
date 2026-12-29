import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { Prisma } from "@prisma/client";
import { Temporal } from "@js-temporal/polyfill";

import { dateInTimeZone, localTimeToInstant } from "../../src/domain/availability";
import { createBooking } from "../../src/domain/bookings";
import { getPublicAvailability } from "../../src/domain/public-availability";
import { prisma } from "../../src/lib/prisma";

test("BC-CAT-01: reserva y disponibilidad aplican variante con precio 0 y duración propia", async () => {
  const previousSettings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  const previousHours = await prisma.businessHour.findMany();
  const suffix = randomUUID().slice(0, 8);
  const ids = {
    service: "",
    otherService: "",
    variant: "",
    otherVariant: "",
    staff: "",
    customer: "",
  };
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
        name: "Prueba variante",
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
        name: `Servicio variante ${suffix}`,
        slug: `service-variant-${suffix}`,
        priceCents: 2500,
        durationMinutes: 45,
        active: true,
        bookableOnline: true,
      },
    });
    ids.service = service.id;
    const otherService = await prisma.service.create({
      data: {
        name: `Servicio variante B ${suffix}`,
        slug: `service-variant-b-${suffix}`,
        priceCents: 1000,
        durationMinutes: 30,
        active: true,
        bookableOnline: true,
      },
    });
    ids.otherService = otherService.id;
    const variant = await prisma.serviceVariant.create({
      data: {
        serviceId: service.id,
        name: `Variante gratis ${suffix}`,
        slug: `gratis-${suffix}`,
        priceCents: 0,
        durationMinutes: 20,
        active: true,
      },
    });
    ids.variant = variant.id;
    const otherVariant = await prisma.serviceVariant.create({
      data: {
        serviceId: otherService.id,
        name: `Variante ajena ${suffix}`,
        slug: `ajena-${suffix}`,
        active: true,
      },
    });
    ids.otherVariant = otherVariant.id;
    const staff = await prisma.staff.create({
      data: {
        firstName: "Profesional variante",
        lastName: suffix,
        active: true,
        publiclyBookable: true,
      },
    });
    ids.staff = staff.id;
    await prisma.staffService.create({
      data: {
        staffId: staff.id,
        serviceId: service.id,
        enabled: true,
        priceCents: null,
        durationMinutes: null,
      },
    });
    await prisma.staffService.create({
      data: { staffId: staff.id, serviceId: otherService.id, enabled: true },
    });
    const customer = await prisma.customer.create({
      data: {
        firstName: "Cliente variante",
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
    ids.customer = customer.id;

    const slots = await getPublicAvailability({
      date,
      serviceId: service.id,
      variantId: variant.id,
      staffId: staff.id,
    });
    assert.equal(slots.length > 0, true, "La variante debe tener disponibilidad pública");
    assert.equal(
      await getPublicAvailability({
        date,
        serviceId: service.id,
        variantId: otherVariant.id,
        staffId: staff.id,
      }).then((rows) => rows.length),
      0,
    );

    const booking = await createBooking({
      customerId: customer.id,
      staffId: staff.id,
      serviceId: service.id,
      variantId: variant.id,
      startsAt,
      source: "manual",
    });
    assert.equal(booking.priceCents, 0);
    const item = await prisma.bookingItem.findFirstOrThrow({
      where: { bookingId: booking.id },
    });
    assert.equal(item.variantId, variant.id);
    assert.equal(item.durationMinutes, 20);
    assert.equal(item.priceCents, 0);
    assert.match(item.serviceNameSnapshot ?? "", new RegExp(variant.name));

    await assert.rejects(
      createBooking({
        customerId: customer.id,
        staffId: staff.id,
        serviceId: service.id,
        variantId: otherVariant.id,
        startsAt,
        source: "manual",
      }),
      /variante no está disponible/i,
    );
  } finally {
    if (ids.customer) {
      await prisma.booking.deleteMany({
        where: {
          OR: [
            { customerId: ids.customer },
            ...(ids.staff ? [{ items: { some: { staffId: ids.staff } } }] : []),
          ],
        },
      });
    }
    if (ids.staff) await prisma.staff.deleteMany({ where: { id: ids.staff } });
    if (ids.service) await prisma.service.deleteMany({ where: { id: ids.service } });
    if (ids.otherService) await prisma.service.deleteMany({ where: { id: ids.otherService } });
    if (ids.customer) await prisma.customer.deleteMany({ where: { id: ids.customer } });
    await prisma.businessHour.deleteMany();
    if (previousHours.length > 0) await prisma.businessHour.createMany({ data: previousHours });
    if (previousSettings) {
      const { id, createdAt, updatedAt, ...restore } = previousSettings;
      void id;
      void createdAt;
      void updatedAt;
      await prisma.businessSettings.update({
        where: { id: 1 },
        data: restore as unknown as Prisma.BusinessSettingsUncheckedUpdateInput,
      });
    }
  }
});
