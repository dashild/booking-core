import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Temporal } from "@js-temporal/polyfill";

import { resolveAuditActor } from "../../src/domain/audit";
import { BookingError } from "../../src/domain/booking-error";
import {
  buildBookingQuote,
  changeBookingTerms,
  confirmBookingQuote,
  rescheduleQuoteBooking,
} from "../../src/domain/booking-quote";
import { cancelBookingAsAdmin } from "../../src/domain/booking-lifecycle";
import { cancelBookingItem, releaseInternalHole } from "../../src/domain/partial-booking";
import { createResourceOnlyBooking } from "../../src/domain/resources";
import { localTimeToInstant } from "../../src/domain/time";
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
      gapMinutes: 0,
      autoConfirm: true,
      allowCancellation: true,
      allowRescheduling: true,
      cancellationMinutes: 0,
      reschedulingMinutes: 0,
      currency: "EUR",
    },
    create: {
      id: 1,
      name: "H3 booking test",
      timezone: "Europe/Madrid",
      slotMinutes: 15,
      minLeadMinutes: 0,
      maxLeadDays: 365,
      gapMinutes: 0,
      autoConfirm: true,
    },
  });
  const date = Temporal.PlainDate.from(
    new Date(Date.now() + 12 * 86_400_000).toISOString().slice(0, 10),
  ).toString();
  for (let day = 0; day < 7; day += 1) {
    await prisma.businessHour.create({
      data: { dayOfWeek: day, opensMinute: 8 * 60, closesMinute: 20 * 60 },
    });
  }
  const makeService = (label: string, durationMinutes: number, priceCents: number) =>
    prisma.service.create({
      data: {
        name: `H3 ${label} ${suffix}`,
        slug: `h3-${label.toLowerCase()}-${suffix}`,
        priceCents,
        durationMinutes,
        bufferAfterMinutes: 0,
        bufferBeforeMinutes: 0,
      },
      select: { id: true },
    });
  const serviceA = await makeService("A", 30, 1000);
  const serviceB = await makeService("B", 60, 2500);
  const serviceC = await makeService("C", 60, 4000);
  const serviceD = await makeService("D", 240, 5000);
  const serviceE = await makeService("E", 45, 3000);
  const serviceF = await makeService("F", 30, 2000);
  const staff = await prisma.staff.create({
    data: {
      firstName: "H3",
      lastName: suffix,
    },
    select: { id: true },
  });
  await prisma.staffService.createMany({
    data: [
      { staffId: staff.id, serviceId: serviceA.id },
      { staffId: staff.id, serviceId: serviceB.id },
      { staffId: staff.id, serviceId: serviceC.id },
    ],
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
            value: `h3b-${suffix}@example.test`,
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
      name: "Owner h3",
      email: `owner-h3b-${suffix}@example.test`,
      emailVerified: true,
      role: "owner",
    },
    select: { id: true },
  });
  const actor = await resolveAuditActor(prisma, { actorUserId: owner.id, channel: "panel" });
  const cleanup = async () => {
    const bookings = await prisma.booking.findMany({
      where: {
        OR: [
          { items: { some: { staffId: staff.id } } },
          { customerId: customer.id },
        ],
      },
      select: { id: true },
    });
    if (bookings.length > 0) {
      await prisma.booking.deleteMany({
        where: { id: { in: bookings.map((row) => row.id) } },
      });
    }
    await prisma.waitlistOffer.deleteMany();
    await prisma.waitlistEntry.deleteMany();
    await prisma.groupSession.deleteMany({ where: { serviceId: { in: [serviceA.id] } } });
    await prisma.pack.deleteMany({ where: { slug: { contains: suffix } } });
    const resourceIds = (
      await prisma.resource.findMany({ where: { slug: { contains: suffix } }, select: { id: true } })
    ).map((row) => row.id);
    const groupIds = (
      await prisma.resourceGroup.findMany({ where: { slug: { contains: suffix } }, select: { id: true } })
    ).map((row) => row.id);
    await prisma.serviceResourceRequirement.deleteMany({
      where: {
        OR: [
          ...(resourceIds.length > 0 ? [{ resourceId: { in: resourceIds } }] : []),
          ...(groupIds.length > 0 ? [{ groupId: { in: groupIds } }] : []),
          { serviceId: { in: [serviceA.id, serviceB.id, serviceC.id, serviceD.id, serviceE.id, serviceF.id] } },
        ],
      },
    });
    if (resourceIds.length > 0) {
      await prisma.resourceBlock.deleteMany({ where: { resourceId: { in: resourceIds } } });
      await prisma.resourceGroupMember.deleteMany({ where: { resourceId: { in: resourceIds } } });
      await prisma.resourceExclusiveAllocation.deleteMany({ where: { resourceId: { in: resourceIds } } });
      await prisma.resourceSharedUsage.deleteMany({ where: { resourceId: { in: resourceIds } } });
    }
    await prisma.resourceGroupMember.deleteMany({ where: { groupId: { in: groupIds } } });
    await prisma.resourceGroup.deleteMany({ where: { id: { in: groupIds } } });
    await prisma.resource.deleteMany({ where: { slug: { contains: suffix } } });
    await prisma.staff.deleteMany({ where: { id: staff.id } });
    await prisma.service.deleteMany({
      where: { id: { in: [serviceA.id, serviceB.id, serviceC.id, serviceD.id, serviceE.id, serviceF.id] } },
    });
    await prisma.customer.deleteMany({ where: { id: customer.id } });
    await prisma.user.deleteMany({ where: { id: owner.id } });
    await prisma.businessHour.deleteMany();
    if (previousHours.length > 0) await prisma.businessHour.createMany({ data: previousHours });
    if (previousSettings) {
      const { id, createdAt, updatedAt, ...restore } = previousSettings;
      void id;
      void createdAt;
      void updatedAt;
      await prisma.businessSettings.update({ where: { id: 1 }, data: restore as never });
    } else {
      await prisma.businessSettings.deleteMany({ where: { id: 1 } });
    }
  };
  return { suffix, date, serviceA, serviceB, serviceC, serviceD, serviceE, serviceF, staffId: staff.id, customerId: customer.id, owner, actor, cleanup };
}

test("H3 packs y multi-item: suma exacta, prorrateo fijo, cancelación parcial y huecos", async () => {
  const f = await setup();
  try {
    const packSum = await prisma.pack.create({
      data: {
        name: `Pack sum ${f.suffix}`,
        slug: `pack-sum-${f.suffix}`,
        pricingMode: "sum",
        divisible: true,
        items: {
          create: [
            { serviceId: f.serviceA.id, quantity: 2, order: 1 },
            { serviceId: f.serviceB.id, quantity: 1, order: 2 },
          ],
        },
      },
      select: { id: true },
    });
    const quote = await buildBookingQuote(prisma, {
      customerId: f.customerId,
      staffId: f.staffId,
      packId: packSum.id,
      startsAt: localTimeToInstant(f.date, 600, "Europe/Madrid").toISOString(),
      source: "manual",
    });
    assert.equal(quote.lines.length, 3);
    assert.equal(quote.priceCents, 4500);
    assert.equal(quote.lines[0]!.priceCents, 1000);
    assert.equal(quote.lines[1]!.priceCents, 1000);
    assert.equal(quote.lines[2]!.priceCents, 2500);
    const booking = await confirmBookingQuote({ quote, actor: f.actor });
    const items = await prisma.bookingItem.findMany({
      where: { bookingId: booking.id },
      orderBy: { order: "asc" },
    });
    assert.equal(items.length, 3);
    assert.equal(items[0]!.startsAt.toISOString(), localTimeToInstant(f.date, 600, "Europe/Madrid").toISOString());
    assert.equal(items[1]!.startsAt.toISOString(), localTimeToInstant(f.date, 630, "Europe/Madrid").toISOString());
    assert.equal(items[2]!.startsAt.toISOString(), localTimeToInstant(f.date, 660, "Europe/Madrid").toISOString());
    assert.equal(items[2]!.endsAt.toISOString(), localTimeToInstant(f.date, 720, "Europe/Madrid").toISOString());
    assert.equal(booking.packId, packSum.id);

    // Cancelar item intermedio crea hueco interno y conserva horas del resto.
    const cancelled = await cancelBookingItem({
      bookingId: booking.id,
      order: 2,
      actorUserId: f.owner.id,
      reason: "El cliente no quiere el segundo servicio",
    });
    assert.equal(cancelled.remainingItems, 2);
    assert.ok(cancelled.gap);
    const remaining = await prisma.bookingItem.findMany({
      where: { bookingId: booking.id, fulfillment: { not: "cancelled" } },
      orderBy: { order: "asc" },
    });
    assert.equal(remaining.length, 2);
    assert.equal(remaining[0]!.order, 1);
    assert.equal(remaining[1]!.order, 3);
    assert.equal(remaining[1]!.startsAt.toISOString(), items[2]!.startsAt.toISOString());
    const afterPartial = await prisma.booking.findUniqueOrThrow({
      where: { id: booking.id },
      include: { envelope: true },
    });
    assert.equal(afterPartial.priceCents, 3500);
    assert.equal(remaining[1]!.endsAt.toISOString(), items[2]!.endsAt.toISOString());
    assert.equal(
      afterPartial.envelope!.envelopeUntil.toISOString(),
      items[2]!.endsAt.toISOString(),
    );

    // Un hueco interno no es ofrecible automáticamente.
    const gapQuote = await buildBookingQuote(prisma, {
      customerId: f.customerId,
      staffId: f.staffId,
      items: [{ serviceId: f.serviceA.id, quantity: 1 }],
      startsAt: localTimeToInstant(f.date, 630, "Europe/Madrid").toISOString(),
      source: "manual",
    });
    await assert.rejects(
      () => confirmBookingQuote({ quote: gapQuote, actor: f.actor }),
      (error: unknown) => error instanceof BookingError && error.kind === "conflict",
    );
    // Con un bloqueo compatible en el tramo, la liberación no es posible.
    const gapBlock = await prisma.manualBlock.create({
      data: {
        staffId: f.staffId,
        startsAt: localTimeToInstant(f.date, 630, "Europe/Madrid"),
        endsAt: localTimeToInstant(f.date, 660, "Europe/Madrid"),
        reason: "Bloqueo sobre hueco",
      },
      select: { id: true },
    });
    await assert.rejects(
      () =>
        releaseInternalHole({
          bookingId: booking.id,
          gapId: cancelled.gap!.id,
          actorUserId: f.owner.id,
          reason: "Liberar hueco",
          confirm: true,
        }),
      (error: unknown) => error instanceof BookingError && error.kind === "conflict",
    );
    await prisma.manualBlock.delete({ where: { id: gapBlock.id } });
    const released = await releaseInternalHole({
      bookingId: booking.id,
      gapId: cancelled.gap!.id,
      actorUserId: f.owner.id,
      reason: "Hueco compatible",
      confirm: true,
    });
    assert.ok(released.releasedAt);
    // Liberado el hueco, la franja vuelve a ser ofrecible.
    const afterReleaseQuote = await buildBookingQuote(prisma, {
      customerId: f.customerId,
      staffId: f.staffId,
      items: [{ serviceId: f.serviceA.id, quantity: 1 }],
      startsAt: localTimeToInstant(f.date, 630, "Europe/Madrid").toISOString(),
      source: "manual",
    });
    const afterRelease = await confirmBookingQuote({ quote: afterReleaseQuote, actor: f.actor });
    assert.ok(afterRelease.id);

    // Pack indivisible: cancelar parte falla y no altera nada.
    const packFixed = await prisma.pack.create({
      data: {
        name: `Pack fixed ${f.suffix}`,
        slug: `pack-fixed-${f.suffix}`,
        pricingMode: "fixed",
        fixedPriceCents: 4501,
        divisible: false,
        items: {
          create: [
            { serviceId: f.serviceA.id, quantity: 2, order: 1 },
            { serviceId: f.serviceB.id, quantity: 1, order: 2 },
          ],
        },
      },
      select: { id: true },
    });
    const fixedQuote = await buildBookingQuote(prisma, {
      customerId: f.customerId,
      staffId: f.staffId,
      packId: packFixed.id,
      startsAt: localTimeToInstant(f.date, 780, "Europe/Madrid").toISOString(),
      source: "manual",
    });
    assert.equal(fixedQuote.priceCents, 4501);
    assert.equal(
      fixedQuote.lines.reduce((sum, line) => sum + line.priceCents, 0),
      4501,
    );
    assert.ok(fixedQuote.lines.every((line) => Number.isInteger(line.priceCents)));
    const fixedBooking = await confirmBookingQuote({ quote: fixedQuote, actor: f.actor });
    await assert.rejects(() =>
      cancelBookingItem({
        bookingId: fixedBooking.id,
        order: 1,
        actorUserId: f.owner.id,
        reason: "Intento de pack indivisible",
      }),
    );
    await assert.rejects(() =>
      cancelBookingItem({
        bookingId: fixedBooking.id,
        order: 1,
        actorUserId: f.owner.id,
        reason: "Item individual de pack indivisible",
      }),
    );
    const stillThree = await prisma.bookingItem.count({
      where: { bookingId: fixedBooking.id, fulfillment: { not: "cancelled" } },
    });
    assert.equal(stillThree, 3);

    // Cambio de precio del catálogo no afecta a la cotización confirmada.
    await prisma.service.update({ where: { id: f.serviceA.id }, data: { priceCents: 9999 } });
    const historical = await prisma.bookingItem.findMany({
      where: { bookingId: fixedBooking.id },
      orderBy: { order: "asc" },
    });
    assert.equal(historical[0]!.priceCents, fixedQuote.lines[0]!.priceCents);
    await prisma.service.update({ where: { id: f.serviceA.id }, data: { priceCents: 1000 } });

    // Reprogramar multi-item conserva items y revalida la secuencia.
    const rescheduled = await rescheduleQuoteBooking({
      bookingId: fixedBooking.id,
      startsAt: localTimeToInstant(f.date, 840, "Europe/Madrid"),
      actor: f.actor,
    });
    assert.equal(rescheduled.priceCents, fixedQuote.priceCents);
    const movedItems = await prisma.bookingItem.findMany({
      where: { bookingId: fixedBooking.id },
      orderBy: { order: "asc" },
    });
    assert.equal(movedItems.length, 3);
    assert.equal(movedItems[0]!.startsAt.toISOString(), localTimeToInstant(f.date, 840, "Europe/Madrid").toISOString());
  } finally {
    await f.cleanup();
  }
});

test("H3 recursos: exclusivo (GiST), shared por máximo simultáneo, grupo y resource-only", async () => {
  const f = await setup();
  try {
    const exclusive = await prisma.resource.create({
      data: { name: `Cabina ${f.suffix}`, slug: `cabina-${f.suffix}`, kind: "exclusive", capacity: 1 },
      select: { id: true },
    });
    await prisma.serviceResourceRequirement.create({
      data: { serviceId: f.serviceC.id, resourceId: exclusive.id, quantity: 1 },
    });
    const shared = await prisma.resource.create({
      data: { name: `Lavadora ${f.suffix}`, slug: `lavadora-${f.suffix}`, kind: "shared", capacity: 2 },
      select: { id: true },
    });
    await prisma.serviceResourceRequirement.create({
      data: { serviceId: f.serviceD.id, resourceId: shared.id, quantity: 1 },
    });
    const at = (minute: number) => localTimeToInstant(f.date, minute, "Europe/Madrid");

    // Exclusivo: dos reservas solapadas no caben; GiST lo respalda en BD.
    const q1 = await buildBookingQuote(prisma, {
      customerId: f.customerId,
      staffId: f.staffId,
      items: [{ serviceId: f.serviceC.id, quantity: 1 }],
      startsAt: at(600).toISOString(),
      source: "manual",
    });
    const b1 = await confirmBookingQuote({ quote: q1, actor: f.actor });
    const alloc = await prisma.resourceExclusiveAllocation.findFirstOrThrow({
      where: { bookingId: b1.id, resourceId: exclusive.id },
    });
    await assert.rejects(
      prisma.resourceExclusiveAllocation.create({
        data: {
          resourceId: exclusive.id,
          bookingId: b1.id,
          occupiedFrom: at(630),
          occupiedUntil: at(660),
        },
      }),
      /ResourceExclusiveAllocation_resource_no_overlap/,
    );
    const q2 = await buildBookingQuote(prisma, {
      customerId: f.customerId,
      staffId: f.staffId,
      items: [{ serviceId: f.serviceC.id, quantity: 1 }],
      startsAt: at(630).toISOString(),
      source: "manual",
    });
    await assert.rejects(
      () => confirmBookingQuote({ quote: q2, actor: f.actor }),
      (error: unknown) => error instanceof BookingError,
    );
    // Tras liberar el exclusivo, la franja está disponible.
    await cancelBookingAsAdmin({ bookingId: b1.id, actorUserId: f.owner.id, reason: "Liberar" });
    const releasedAlloc = await prisma.resourceExclusiveAllocation.findUniqueOrThrow({ where: { id: alloc.id } });
    assert.ok(releasedAlloc.releasedAt);
    const b2 = await confirmBookingQuote({ quote: q2, actor: f.actor });
    assert.ok(b2.id);

    // Shared C=2: usos consecutivos no simultáneos más uno que cubre ambos caben.
    // bD1 10:00-14:00? servicio D dura 240 min: bD1 08:00-12:00, bD2 12:00-16:00,
    // bD3 10:00-14:00 cubre parte de ambos -> pico real 2 (nunca suma 3).
    const makeD = (minute: number) =>
      createResourceOnlyBooking({
        customerId: f.customerId,
        serviceId: f.serviceD.id,
        startsAt: at(minute),
        source: "manual",
        actor: f.actor,
      });
    const bD1 = await makeD(480); // 08:00-12:00
    const bD2 = await makeD(720); // 12:00-16:00
    const bD3 = await makeD(600); // 10:00-14:00 (pico 2)
    assert.ok(bD1.id && bD2.id && bD3.id);
    await assert.rejects(
      () => makeD(600),
      (error: unknown) => error instanceof BookingError && error.kind === "unavailable",
    );
    // Un uso en otro tramo libre entra aunque el rango global envuelva reservas previas.
    const bD4 = await makeD(960); // 16:00-20:00
    assert.ok(bD4.id);

    // Resource-only puro: sin profesional, ocupación por recurso exclusivo y horario propio.
    const resourceExclusive = await prisma.resource.create({
      data: { name: `Sala ${f.suffix}`, slug: `sala-${f.suffix}`, kind: "exclusive", capacity: 1 },
      select: { id: true },
    });
    await prisma.serviceResourceRequirement.create({
      data: { serviceId: f.serviceE.id, resourceId: resourceExclusive.id, quantity: 1 },
    });
    const resourceOnly = await createResourceOnlyBooking({
      customerId: f.customerId,
      serviceId: f.serviceE.id,
      startsAt: at(540), // 09:00-09:45
      source: "manual",
      actor: f.actor,
    });
    const resourceOnlyItem = await prisma.bookingItem.findFirstOrThrow({
      where: { bookingId: resourceOnly.id },
    });
    assert.equal(resourceOnlyItem.staffId, null);
    const resourceOnlyEnvelope = await prisma.bookingEnvelope.findUniqueOrThrow({
      where: { bookingId: resourceOnly.id },
    });
    assert.equal(resourceOnlyEnvelope.staffId, null);
    const roAlloc = await prisma.resourceExclusiveAllocation.findFirstOrThrow({
      where: { bookingId: resourceOnly.id, resourceId: resourceExclusive.id },
    });
    assert.ok(roAlloc.id);
    await assert.rejects(
      () =>
        createResourceOnlyBooking({
          customerId: f.customerId,
          serviceId: f.serviceE.id,
          startsAt: at(555),
          source: "manual",
          actor: f.actor,
        }),
      (error: unknown) => error instanceof BookingError,
    );
    await cancelBookingAsAdmin({ bookingId: resourceOnly.id, actorUserId: f.owner.id, reason: "Liberar sala" });
    const roReleased = await prisma.resourceExclusiveAllocation.findUniqueOrThrow({ where: { id: roAlloc.id } });
    assert.ok(roReleased.releasedAt);
    const secondResourceOnly = await createResourceOnlyBooking({
      customerId: f.customerId,
      serviceId: f.serviceE.id,
      startsAt: at(555),
      source: "manual",
      actor: f.actor,
    });
    assert.ok(secondResourceOnly.id);

    // Grupo de recursos exclusivos: auto-selección determinista del libre.
    const group = await prisma.resourceGroup.create({
      data: { name: `Grupo ${f.suffix}`, slug: `grupo-${f.suffix}` },
      select: { id: true },
    });
    const rg1 = await prisma.resource.create({
      data: { name: `G1 ${f.suffix}`, slug: `g1-${f.suffix}`, kind: "exclusive", capacity: 1, displayOrder: 1 },
      select: { id: true },
    });
    const rg2 = await prisma.resource.create({
      data: { name: `G2 ${f.suffix}`, slug: `g2-${f.suffix}`, kind: "exclusive", capacity: 1, displayOrder: 2 },
      select: { id: true },
    });
    await prisma.resourceGroupMember.createMany({
      data: [
        { groupId: group.id, resourceId: rg1.id },
        { groupId: group.id, resourceId: rg2.id },
      ],
    });
    await prisma.serviceResourceRequirement.create({
      data: { serviceId: f.serviceF.id, groupId: group.id, quantity: 1 },
    });
    const groupBooking1 = await createResourceOnlyBooking({
      customerId: f.customerId,
      serviceId: f.serviceF.id,
      startsAt: at(1020),
      source: "manual",
      actor: f.actor,
    });
    const groupBooking2 = await createResourceOnlyBooking({
      customerId: f.customerId,
      serviceId: f.serviceF.id,
      startsAt: at(1020),
      source: "manual",
      actor: f.actor,
    });
    const usedResources = await prisma.resourceExclusiveAllocation.findMany({
      where: { bookingId: { in: [groupBooking1.id, groupBooking2.id] }, releasedAt: null },
      select: { resourceId: true },
    });
    assert.equal(new Set(usedResources.map((row) => row.resourceId)).size, 2);
    await assert.rejects(
      () =>
        createResourceOnlyBooking({
          customerId: f.customerId,
          serviceId: f.serviceF.id,
          startsAt: at(1020),
          source: "manual",
          actor: f.actor,
        }),
      (error: unknown) => error instanceof BookingError && error.kind === "unavailable",
    );
  } finally {
    await f.cleanup();
  }
});

test("H3 condiciones: cambio de profesional, variante y hora con recotización atómica y revalidación", async () => {
  const f = await setup();
  let staff2Id = "";
  try {
    const variant = await prisma.serviceVariant.create({
      data: {
        serviceId: f.serviceA.id,
        name: "Larga",
        slug: "larga",
        groupKey: "duracion",
        priceCents: 1500,
        durationMinutes: 60,
      },
      select: { id: true },
    });
    const staff2 = await prisma.staff.create({
      data: {
        firstName: "Segundo",
        lastName: f.suffix,
      },
      select: { id: true },
    });
    staff2Id = staff2.id;
    await prisma.staffService.createMany({
      data: [
        { staffId: staff2.id, serviceId: f.serviceA.id },
        { staffId: staff2.id, serviceId: f.serviceB.id },
      ],
    });
    const at = (minute: number) => localTimeToInstant(f.date, minute, "Europe/Madrid");
    const quote = await buildBookingQuote(prisma, {
      customerId: f.customerId,
      staffId: f.staffId,
      items: [{ serviceId: f.serviceA.id, quantity: 1 }],
      startsAt: at(600).toISOString(),
      source: "manual",
    });
    const booking = await confirmBookingQuote({ quote, actor: f.actor });
    const changed = await changeBookingTerms({
      bookingId: booking.id,
      actor: f.actor,
      staffId: staff2.id,
      items: [{ serviceId: f.serviceA.id, variantId: variant.id, quantity: 1 }],
      startsAt: at(720),
    });
    assert.equal(changed.priceCents, 1500);
    assert.equal(changed.version, 2);
    const items = await prisma.bookingItem.findMany({
      where: { bookingId: booking.id },
      orderBy: { order: "asc" },
    });
    assert.equal(items.length, 1);
    assert.equal(items[0]!.variantId, variant.id);
    assert.equal(items[0]!.staffId, staff2.id);
    assert.equal(items[0]!.durationMinutes, 60);
    assert.equal(items[0]!.startsAt.toISOString(), at(720).toISOString());
    assert.equal(items[0]!.endsAt.toISOString(), at(780).toISOString());
    const activeAllocations = await prisma.staffAllocation.findMany({
      where: { bookingId: booking.id, releasedAt: null },
    });
    assert.equal(activeAllocations.length, 1);
    assert.equal(activeAllocations[0]!.staffId, staff2.id);
    assert.equal(activeAllocations[0]!.occupiedFrom.toISOString(), at(720).toISOString());
    const oldAllocations = await prisma.staffAllocation.count({
      where: { bookingId: booking.id, staffId: f.staffId },
    });
    assert.equal(oldAllocations, 0);
    const audit = await prisma.auditEvent.count({
      where: { bookingId: booking.id, eventType: "booking.terms_changed" },
    });
    assert.equal(audit, 1);

    // Conflicto con otra reserva en el nuevo horario: rollback íntegro.
    const conflictQuote = await buildBookingQuote(prisma, {
      customerId: f.customerId,
      staffId: staff2.id,
      items: [{ serviceId: f.serviceA.id, quantity: 1 }],
      startsAt: at(840).toISOString(),
      source: "manual",
    });
    const blocker = await confirmBookingQuote({ quote: conflictQuote, actor: f.actor });
    await assert.rejects(
      () =>
        changeBookingTerms({
          bookingId: booking.id,
          actor: f.actor,
          staffId: staff2.id,
          items: [{ serviceId: f.serviceB.id, quantity: 1 }],
          startsAt: at(840),
        }),
      (error: unknown) => error instanceof BookingError && error.kind === "conflict",
    );
    const afterConflict = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    const afterItems = await prisma.bookingItem.findMany({ where: { bookingId: booking.id } });
    assert.equal(afterItems.length, 1);
    assert.equal(afterItems[0]!.staffId, staff2.id);
    assert.equal(afterItems[0]!.serviceId, f.serviceA.id);
    assert.equal(afterConflict.priceCents, 1500);
    assert.equal(afterItems[0]!.startsAt.toISOString(), at(720).toISOString());
    assert.equal(afterItems[0]!.variantId, variant.id);
    assert.ok(blocker.id);

    // Cambio a pack/servicio y liberación del hueco antiguo a lista de espera.
    const waiting = await prisma.waitlistEntry.create({
      data: {
        customerId: f.customerId,
        targetType: "service",
        serviceId: f.serviceA.id,
        staffId: staff2.id,
        partySize: 1,
        status: "waiting",
        updatedAt: new Date(),
      },
    });
    const moved = await changeBookingTerms({
      bookingId: booking.id,
      actor: f.actor,
      items: [{ serviceId: f.serviceB.id, quantity: 1 }],
      startsAt: at(960),
    });
    assert.equal(moved.priceCents, 2500);
    const movedItems = await prisma.bookingItem.findMany({
      where: { bookingId: booking.id },
      orderBy: { order: "asc" },
    });
    assert.equal(movedItems.length, 1);
    assert.equal(movedItems[0]!.serviceId, f.serviceB.id);
    assert.equal(movedItems[0]!.durationMinutes, 60);
    const offer = await prisma.waitlistOffer.findFirst({
      where: { entryId: waiting.id, status: "active" },
    });
    assert.ok(offer);
  } finally {
    await f.cleanup();
    if (staff2Id) {
      await prisma.staff.deleteMany({ where: { id: staff2Id } });
    }
  }
});
