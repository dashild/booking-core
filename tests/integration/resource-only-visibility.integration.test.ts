import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { Prisma } from "@prisma/client";
import { Temporal } from "@js-temporal/polyfill";

import { loadGuestBookingView } from "../../src/components/public/guest-booking-view";
import { dateInTimeZone, localTimeToInstant } from "../../src/domain/availability";
import { getPublicResourceOnlyAvailability } from "../../src/domain/public-availability";
import { createResourceOnlyBooking } from "../../src/domain/resources";
import { prisma } from "../../src/lib/prisma";

test("BC-RES-01: disponibilidad y reserva resource-only, setting público y visibilidad configurable", async () => {
  const previousSettings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  const previousHours = await prisma.businessHour.findMany();
  const suffix = randomUUID().slice(0, 8);
  const ids = { service: "", resource: "", customer: "" };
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
        allowResourceOnlyPublicBooking: true,
      },
      create: {
        id: 1,
        name: "Prueba resource-only",
        timezone: "Europe/Madrid",
        slotMinutes: 15,
        minLeadMinutes: 0,
        maxLeadDays: 365,
        gapMinutes: 0,
        autoConfirm: true,
        onlineBooking: true,
        allowResourceOnlyPublicBooking: true,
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
        name: `Servicio solo recurso ${suffix}`,
        slug: `resource-only-${suffix}`,
        priceCents: 1800,
        durationMinutes: 30,
        active: true,
        bookableOnline: true,
      },
    });
    ids.service = service.id;
    const resource = await prisma.resource.create({
      data: {
        name: `Sala visible ${suffix}`,
        slug: `sala-visible-${suffix}`,
        kind: "exclusive",
        capacity: 1,
        active: true,
        visibleToCustomer: true,
      },
    });
    ids.resource = resource.id;
    await prisma.serviceResourceRequirement.create({
      data: { serviceId: service.id, resourceId: resource.id, quantity: 1 },
    });
    const customer = await prisma.customer.create({
      data: {
        firstName: "Cliente recurso",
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

    const slots = await getPublicResourceOnlyAvailability({
      date,
      serviceId: service.id,
    });
    assert.equal(slots.length > 0, true, "Debe haber franjas resource-only");
    assert.equal(slots[0]!.staffId, "resource");

    await prisma.businessSettings.update({
      where: { id: 1 },
      data: { allowResourceOnlyPublicBooking: false },
    });
    assert.equal(
      (
        await getPublicResourceOnlyAvailability({
          date,
          serviceId: service.id,
        })
      ).length,
      0,
    );
    await prisma.businessSettings.update({
      where: { id: 1 },
      data: { allowResourceOnlyPublicBooking: true },
    });

    const booking = await createResourceOnlyBooking({
      customerId: customer.id,
      serviceId: service.id,
      startsAt,
      source: "online",
    });
    assert.equal(booking.priceCents, 1800);
    const item = await prisma.bookingItem.findFirstOrThrow({
      where: { bookingId: booking.id },
    });
    assert.equal(item.staffId, null);
    const allocation = await prisma.resourceExclusiveAllocation.findFirstOrThrow({
      where: { bookingId: booking.id, resourceId: resource.id },
    });
    assert.equal(allocation.releasedAt, null);

    const visibleView = await loadGuestBookingView({
      id: booking.id,
      reference: booking.reference,
      commercialStatus: booking.commercialStatus,
      fulfillmentStatus: booking.fulfillmentStatus,
      priceCents: booking.priceCents,
      currency: booking.currency,
    });
    assert.deepEqual(visibleView.items[0]?.resourceNames, [resource.name]);

    await prisma.resource.update({
      where: { id: resource.id },
      data: { visibleToCustomer: false },
    });
    const hiddenView = await loadGuestBookingView({
      id: booking.id,
      reference: booking.reference,
      commercialStatus: booking.commercialStatus,
      fulfillmentStatus: booking.fulfillmentStatus,
      priceCents: booking.priceCents,
      currency: booking.currency,
    });
    assert.deepEqual(hiddenView.items[0]?.resourceNames, []);
  } finally {
    if (ids.customer) {
      await prisma.booking.deleteMany({ where: { customerId: ids.customer } });
    }
    if (ids.service) {
      await prisma.serviceResourceRequirement.deleteMany({
        where: { serviceId: ids.service },
      });
      await prisma.service.deleteMany({ where: { id: ids.service } });
    }
    if (ids.resource) {
      await prisma.resourceBlock.deleteMany({ where: { resourceId: ids.resource } });
      await prisma.resource.deleteMany({ where: { id: ids.resource } });
    }
    if (ids.customer) {
      await prisma.customer.deleteMany({ where: { id: ids.customer } });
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
        data: restore as unknown as Prisma.BusinessSettingsUncheckedUpdateInput,
      });
    }
  }
});
