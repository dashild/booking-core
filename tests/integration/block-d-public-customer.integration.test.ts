import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Temporal } from "@js-temporal/polyfill";

import { resolveAuditActor } from "../../src/domain/audit";
import { BookingError } from "../../src/domain/booking-error";
import { buildBookingQuote, confirmBookingQuote } from "../../src/domain/booking-quote";
import {
  cancelGroupSessionEnrollment,
  confirmGroupSessionEnrollment,
  createGroupSession,
  enrollGroupSession,
  getCustomerGroupSessionActions,
  getGroupSessionEnrollmentByAccessToken,
  issueGroupSessionEnrollmentAccessToken,
} from "../../src/domain/group-sessions";
import { cancelBookingItem } from "../../src/domain/partial-booking";
import {
  createPublicQuoteBooking,
  getPublicQuoteAvailability,
  listPublicQuoteEligibleStaff,
} from "../../src/domain/public-booking";
import {
  verifyBookingBeneficiaryTokenByRaw,
} from "../../src/domain/public-booking-extensions";
import { resolvePublicCustomer } from "../../src/domain/public-customer";
import {
  cancelCustomerSeriesOccurrences,
  createCustomerSeries,
  createGuestPublicSeries,
  rescheduleCustomerSeriesOccurrences,
} from "../../src/domain/series";
import { localTimeToInstant } from "../../src/domain/time";
import {
  cancelWaitlistEntry,
  convertWaitlistOffer,
  createWaitlistEntry,
  declineWaitlistOffer,
  getWaitlistEntryByAccessToken,
  issueWaitlistEntryAccessToken,
  notifyWaitlistForFreedCapacity,
} from "../../src/domain/waitlist";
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
      onlineBooking: true,
      allowGuests: true,
      publicRegistration: true,
      publicBookingMode: "both",
      allowThirdPartyBookings: true,
      allowPublicSeries: true,
      allowResourceOnlyPublicBooking: true,
      allowCancellation: true,
      allowRescheduling: true,
      cancellationMinutes: 0,
      reschedulingMinutes: 0,
      pendingExpiryMinutes: 30,
      waitlistOfferMinutes: 30,
      seriesMaxOccurrences: 60,
      marginOverflowPolicy: "strict",
    },
    create: {
      id: 1,
      name: "Pruebas bloque D",
      timezone: "Europe/Madrid",
      slotMinutes: 15,
      minLeadMinutes: 0,
      maxLeadDays: 365,
      gapMinutes: 0,
      autoConfirm: true,
      onlineBooking: true,
      allowGuests: true,
      publicBookingMode: "both",
      allowThirdPartyBookings: true,
      allowPublicSeries: true,
      allowResourceOnlyPublicBooking: true,
      allowCancellation: true,
      allowRescheduling: true,
      cancellationMinutes: 0,
      reschedulingMinutes: 0,
      pendingExpiryMinutes: 30,
      waitlistOfferMinutes: 30,
      seriesMaxOccurrences: 60,
      marginOverflowPolicy: "strict",
    },
  });
  for (let day = 0; day < 7; day += 1) {
    await prisma.businessHour.create({
      data: { dayOfWeek: day, opensMinute: 8 * 60, closesMinute: 20 * 60 },
    });
  }
  const date = Temporal.Now.plainDateISO("Europe/Madrid").add({ days: 15 }).toString();
  const serviceA = await prisma.service.create({
    data: {
      name: `D servicio A ${suffix}`,
      slug: `d-serv-a-${suffix}`,
      priceCents: 2000,
      durationMinutes: 30,
      bufferBeforeMinutes: 0,
      bufferAfterMinutes: 0,
      bookableOnline: true,
      active: true,
    },
    select: { id: true },
  });
  const serviceB = await prisma.service.create({
    data: {
      name: `D servicio B ${suffix}`,
      slug: `d-serv-b-${suffix}`,
      priceCents: 1500,
      durationMinutes: 30,
      bufferBeforeMinutes: 0,
      bufferAfterMinutes: 0,
      bookableOnline: true,
      active: true,
    },
    select: { id: true },
  });
  const staff = await prisma.staff.create({
    data: { firstName: "D", lastName: suffix, active: true, publiclyBookable: true },
    select: { id: true },
  });
  await prisma.staffService.createMany({
    data: [
      { staffId: staff.id, serviceId: serviceA.id, enabled: true },
      { staffId: staff.id, serviceId: serviceB.id, enabled: true },
    ],
  });
  const customer1 = await prisma.customer.create({
    data: {
      firstName: "ClienteD1",
      lastName: suffix,
      contacts: {
        create: [
          { type: "phone", value: `+3461${Math.floor(1000000 + Math.random() * 8999999)}`, isPrimary: true },
          { type: "email", value: `d1-${suffix}@example.test`, isPrimary: true },
        ],
      },
    },
    select: { id: true },
  });
  const customer2 = await prisma.customer.create({
    data: {
      firstName: "ClienteD2",
      lastName: suffix,
      contacts: {
        create: [
          { type: "phone", value: `+3462${Math.floor(1000000 + Math.random() * 8999999)}`, isPrimary: true },
          { type: "email", value: `d2-${suffix}@example.test`, isPrimary: true },
        ],
      },
    },
    select: { id: true },
  });
  const customerUser = await prisma.user.create({
    data: {
      id: randomUUID(),
      name: "Cliente D",
      email: `d-user-${suffix}@example.test`,
      emailVerified: true,
      role: "customer",
    },
    select: { id: true },
  });
  const owner = await prisma.user.create({
    data: {
      id: randomUUID(),
      name: "Owner D",
      email: `d-owner-${suffix}@example.test`,
      emailVerified: true,
      role: "owner",
    },
    select: { id: true },
  });
  const actor = await resolveAuditActor(prisma, { actorUserId: owner.id, channel: "panel" });
  const created = {
    packId: null as string | null,
    sessionIds: [] as string[],
    seriesIds: [] as string[],
    entryIds: [] as string[],
    extraCustomerIds: [] as string[],
  };
  const cleanup = async () => {
    if (created.packId) {
      await prisma.booking.updateMany({
        where: { packId: created.packId },
        data: { packId: null },
      });
      await prisma.pack.deleteMany({ where: { id: created.packId } });
    }
    await prisma.waitlistOffer.deleteMany({
      where: { entryId: { in: created.entryIds } },
    });
    await prisma.waitlistEntry.deleteMany({
      where: {
        OR: [
          { customerId: { in: [customer1.id, customer2.id] } },
          { guestEmail: { contains: suffix } },
          { guestName: { contains: suffix } },
        ],
      },
    });
    const allCustomerIds = [customer1.id, customer2.id, ...created.extraCustomerIds];
    await prisma.booking.deleteMany({
      where: { customerId: { in: allCustomerIds } },
    });
    await prisma.series.deleteMany({
      where: { customerId: { in: allCustomerIds } },
    });
    await prisma.waitlistEntry.deleteMany({
      where: { customerId: { in: allCustomerIds } },
    });
    await prisma.groupSessionEnrollment.deleteMany({
      where: { customerId: { in: allCustomerIds } },
    });
    if (created.sessionIds.length > 0) {
      await prisma.groupSession.deleteMany({ where: { id: { in: created.sessionIds } } });
    }
    await prisma.staffService.deleteMany({ where: { staffId: staff.id } });
    await prisma.staff.deleteMany({ where: { id: staff.id } });
    await prisma.service.deleteMany({ where: { id: { in: [serviceA.id, serviceB.id] } } });
    await prisma.customer.deleteMany({
      where: { id: { in: allCustomerIds } },
    });
    await prisma.user.deleteMany({ where: { id: { in: [customerUser.id, owner.id] } } });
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
  return {
    suffix,
    date,
    serviceA: serviceA.id,
    serviceB: serviceB.id,
    staffId: staff.id,
    customer1: customer1.id,
    customer2: customer2.id,
    customerUserId: customerUser.id,
    ownerId: owner.id,
    actor,
    created,
    cleanup,
  };
}

test("BC-D público: cotización/confirmación multiservicio y pack, disponibilidad y tercero atómico", async () => {
  const f = await setup();
  try {
    const startsAt = localTimeToInstant(f.date, 10 * 60, "Europe/Madrid");
    const staffEligible = await listPublicQuoteEligibleStaff(prisma, {
      items: [
        { serviceId: f.serviceA, quantity: 1 },
        { serviceId: f.serviceB, quantity: 1 },
      ],
    });
    assert.equal(staffEligible.some((member) => member.id === f.staffId), true);
    const slots = await getPublicQuoteAvailability({
      date: f.date,
      staffIds: [f.staffId],
      selection: {
        items: [
          { serviceId: f.serviceA, quantity: 1 },
          { serviceId: f.serviceB, quantity: 1 },
        ],
      },
    });
    assert.equal(
      slots.some((slot) => slot.startsAt.getTime() === startsAt.getTime()),
      true,
    );

    const booking = await createPublicQuoteBooking({
      request: {
        customerId: f.customer1,
        staffId: f.staffId,
        items: [
          { serviceId: f.serviceA, quantity: 1 },
          { serviceId: f.serviceB, quantity: 1 },
        ],
        startsAt: startsAt.toISOString(),
        source: "online",
      },
      actor: { type: "customer", userId: f.customerUserId, channel: "web" },
      allowGuests: true,
      allowRegistered: true,
    });
    assert.equal(booking.source, "online");
    assert.equal(booking.priceCents, 3500);
    const items = await prisma.bookingItem.findMany({
      where: { bookingId: booking.id },
      orderBy: [{ order: "asc" }],
    });
    assert.equal(items.length, 2);
    assert.equal(items[0]!.startsAt.getTime(), startsAt.getTime());
    assert.equal(items[1]!.startsAt.getTime() > items[0]!.startsAt.getTime(), true);

    // Pack fijo con prorrateo exacto y dos items.
    const pack = await prisma.pack.create({
      data: {
        name: `Pack D ${f.suffix}`,
        slug: `pack-d-${f.suffix}`,
        pricingMode: "fixed",
        fixedPriceCents: 2500,
        divisible: false,
        active: true,
        items: {
          create: [
            { serviceId: f.serviceA, quantity: 1, order: 1 },
            { serviceId: f.serviceB, quantity: 1, order: 2 },
          ],
        },
      },
      select: { id: true },
    });
    f.created.packId = pack.id;
    const packStart = localTimeToInstant(f.date, 12 * 60, "Europe/Madrid");
    const packBooking = await createPublicQuoteBooking({
      request: {
        customerId: f.customer1,
        staffId: f.staffId,
        packId: pack.id,
        startsAt: packStart.toISOString(),
        source: "online",
      },
      actor: { type: "customer", userId: f.customerUserId, channel: "web" },
      allowGuests: true,
      allowRegistered: true,
    });
    assert.equal(packBooking.priceCents, 2500);
    assert.equal(packBooking.packId, pack.id);
    const packItems = await prisma.bookingItem.findMany({
      where: { bookingId: packBooking.id },
    });
    assert.equal(packItems.length, 2);
    assert.equal(
      packItems.reduce((sum, item) => sum + item.priceCents, 0),
      2500,
    );

    // Verificación pendiente forzada para invitado con verificación requerida.
    const pendingStart = localTimeToInstant(f.date, 14 * 60, "Europe/Madrid");
    const pendingBooking = await createPublicQuoteBooking({
      request: {
        customerId: f.customer2,
        staffId: f.staffId,
        items: [{ serviceId: f.serviceA, quantity: 1 }],
        startsAt: pendingStart.toISOString(),
        source: "online",
      },
      actor: { type: "customer", userId: null, channel: "public" },
      allowGuests: true,
      allowRegistered: true,
      guestVerificationRequired: true,
    });
    assert.equal(pendingBooking.commercialStatus, "pending");

    // Cliente bloqueado online no puede reservar.
    await prisma.customer.update({
      where: { id: f.customer2 },
      data: { onlineBookingBlocked: true },
    });
    await assert.rejects(
      () =>
        createPublicQuoteBooking({
          request: {
            customerId: f.customer2,
            staffId: f.staffId,
            items: [{ serviceId: f.serviceA, quantity: 1 }],
            startsAt: localTimeToInstant(f.date, 15 * 60, "Europe/Madrid").toISOString(),
            source: "online",
          },
          actor: { type: "customer", userId: null, channel: "public" },
          allowGuests: true,
          allowRegistered: true,
        }),
      (error: unknown) => error instanceof BookingError,
    );
    await prisma.customer.update({
      where: { id: f.customer2 },
      data: { onlineBookingBlocked: false },
    });

    // Tercero: reserva + beneficiario atómicos; no se crea Customer para el beneficiario.
    const beforeCustomers = await prisma.customer.count();
    const thirdStart = localTimeToInstant(f.date, 16 * 60, "Europe/Madrid");
    const thirdBooking = (await createPublicQuoteBooking({
      request: {
        customerId: f.customer1,
        staffId: f.staffId,
        items: [{ serviceId: f.serviceB, quantity: 1 }],
        startsAt: thirdStart.toISOString(),
        source: "online",
      },
      actor: { type: "customer", userId: f.customerUserId, channel: "web" },
      allowGuests: true,
      allowRegistered: true,
      beneficiary: {
        firstName: "Beneficiaria",
        lastName: f.suffix,
        email: `benef-${f.suffix}@example.test`,
      },
    })) as typeof pendingBooking & { beneficiaryToken?: string };
    assert.ok(thirdBooking.beneficiaryToken);
    assert.equal(await prisma.customer.count(), beforeCustomers);
    const beneficiary = await prisma.bookingBeneficiary.findUniqueOrThrow({
      where: { bookingId: thirdBooking.id },
    });
    assert.equal(beneficiary.email, `benef-${f.suffix}@example.test`);
    assert.equal(beneficiary.verifiedAt, null);
    assert.ok(beneficiary.accessTokenHash);
    const verified = await verifyBookingBeneficiaryTokenByRaw({
      token: thirdBooking.beneficiaryToken!,
    });
    assert.equal(verified.bookingId, thirdBooking.id);
    await assert.rejects(() =>
      verifyBookingBeneficiaryTokenByRaw({ token: thirdBooking.beneficiaryToken! }),
    );

    // Tercero sin correo rechazado antes de crear la reserva.
    const bookingsBeforeInvalid = await prisma.booking.count();
    await assert.rejects(
      () =>
        createPublicQuoteBooking({
          request: {
            customerId: f.customer1,
            staffId: f.staffId,
            items: [{ serviceId: f.serviceA, quantity: 1 }],
            startsAt: localTimeToInstant(f.date, 17 * 60, "Europe/Madrid").toISOString(),
            source: "online",
          },
          actor: { type: "customer", userId: f.customerUserId, channel: "web" },
          allowGuests: true,
          allowRegistered: true,
          beneficiary: {
            firstName: "Sin",
            lastName: "Correo",
            phone: "+34600111222",
          },
        }),
    );
    assert.equal(await prisma.booking.count(), bookingsBeforeInvalid);
  } finally {
    await f.cleanup();
  }
});

test("BC-D cliente: cancelación parcial, sesión tokenizada y lista de espera de invitado", async () => {
  const f = await setup();
  try {
    const startsAt = localTimeToInstant(f.date, 10 * 60, "Europe/Madrid");
    const quote = await buildBookingQuote(prisma, {
      customerId: f.customer1,
      staffId: f.staffId,
      items: [
        { serviceId: f.serviceA, quantity: 1 },
        { serviceId: f.serviceB, quantity: 1 },
      ],
      startsAt: startsAt.toISOString(),
      source: "online",
    });
    const booking = await confirmBookingQuote({
      quote,
      actor: f.actor,
    });
    const items = await prisma.bookingItem.findMany({
      where: { bookingId: booking.id },
      orderBy: [{ order: "asc" }],
    });
    // Otro cliente no puede cancelar el item (IDOR).
    await assert.rejects(
      () =>
        cancelBookingItem({
          bookingId: booking.id,
          itemId: items[1]!.id,
          customerId: f.customer2,
          reason: "Intento ajeno",
        }),
      (error: unknown) => error instanceof BookingError,
    );
    const partial = await cancelBookingItem({
      bookingId: booking.id,
      itemId: items[1]!.id,
      customerId: f.customer1,
      actorUserId: f.customerUserId,
      reason: "Cancelo el segundo servicio",
    });
    assert.equal(partial.remainingItems, 1);
    const remaining = await prisma.bookingItem.findMany({
      where: { bookingId: booking.id, fulfillment: { not: "cancelled" } },
    });
    assert.equal(remaining.length, 1);
    assert.equal(remaining[0]!.id, items[0]!.id);
    const after = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    assert.equal(after.priceCents, items[0]!.priceCents);

    // Sesión grupal: token de invitado, confirmación y cancelación parcial según política.
    const sessionStart = localTimeToInstant(f.date, 18 * 60, "Europe/Madrid");
    const session = await createGroupSession({
      name: `Sesión D ${f.suffix}`,
      serviceId: f.serviceA,
      staffId: f.staffId,
      startsAt: sessionStart,
      endsAt: new Date(sessionStart.getTime() + 60 * 60_000),
      capacityMax: 5,
      priceMode: "per_place",
      priceCents: 1000,
      visibility: "open",
      actorUserId: f.ownerId,
    });
    f.created.sessionIds.push(session.id);
    await prisma.businessSettings.update({ where: { id: 1 }, data: { autoConfirm: false } });
    const enrollment = await enrollGroupSession({
      sessionId: session.id,
      customerId: f.customer1,
      seatsCount: 2,
      requireOpen: true,
      actor: { type: "customer", userId: f.customerUserId, role: "customer", channel: "web" },
    });
    assert.equal(enrollment.status, "pending");
    const access = await issueGroupSessionEnrollmentAccessToken(enrollment.id);
    const loaded = await getGroupSessionEnrollmentByAccessToken(access.token);
    assert.equal(loaded?.id, enrollment.id);
    assert.equal(await getGroupSessionEnrollmentByAccessToken("x".repeat(30)), null);
    await confirmGroupSessionEnrollment({
      enrollmentId: enrollment.id,
      customerId: f.customer1,
    });
    await assert.rejects(() =>
      confirmGroupSessionEnrollment({
        enrollmentId: enrollment.id,
        customerId: f.customer2,
      }),
    );
    const policy = await getCustomerGroupSessionActions(session);
    assert.equal(policy.canCancel, true);
    await assert.rejects(
      () =>
        cancelGroupSessionEnrollment({
          enrollmentId: enrollment.id,
          customerId: f.customer2,
          seatsCount: 1,
        }),
      (error: unknown) => error instanceof BookingError,
    );
    const cancelledSeats = await cancelGroupSessionEnrollment({
      enrollmentId: enrollment.id,
      customerId: f.customer1,
      actorUserId: f.customerUserId,
      seatsCount: 1,
      reason: "Una plaza menos",
    });
    assert.equal(cancelledSeats.releasedSeats, 1);
    assert.equal(cancelledSeats.enrollment.totalPriceCents, 1000);
    await prisma.businessSettings.update({ where: { id: 1 }, data: { allowCancellation: false } });
    const blockedPolicy = await getCustomerGroupSessionActions(session);
    assert.equal(blockedPolicy.canCancel, false);
    await assert.rejects(() =>
      cancelGroupSessionEnrollment({
        enrollmentId: enrollment.id,
        customerId: f.customer1,
        seatsCount: 1,
      }),
    );
    await prisma.businessSettings.update({ where: { id: 1 }, data: { allowCancellation: true } });

    // Lista de espera de invitado con token y conversión explícita.
    const guest = await createWaitlistEntry({
      guestName: `Invitado D ${f.suffix}`,
      guestPhone: "+34600999888",
      guestEmail: `wait-${f.suffix}@example.test`,
      targetType: "service",
      serviceId: f.serviceA,
      staffId: f.staffId,
      partySize: 1,
    });
    f.created.entryIds.push(guest.id);
    const waitAccess = await issueWaitlistEntryAccessToken(guest.id);
    const loadedEntry = await getWaitlistEntryByAccessToken(waitAccess.token);
    assert.equal(loadedEntry?.id, guest.id);
    assert.equal(await getWaitlistEntryByAccessToken("y".repeat(30)), null);

    // Liberar hueco detecta FIFO para el invitado sin crear hold.
    const offers = await prisma.$transaction((tx) =>
      notifyWaitlistForFreedCapacity(tx, {
        staffId: f.staffId,
        serviceId: f.serviceA,
        startsAt: localTimeToInstant(f.date, 19 * 60, "Europe/Madrid"),
        endsAt: localTimeToInstant(f.date, 19 * 60 + 30, "Europe/Madrid"),
        now: new Date(),
      }),
    );
    const offer = offers.find((row) => row.entryId === guest.id);
    assert.ok(offer);
    const guestCustomer = await resolvePublicCustomer({
      userId: null,
      firstName: "Invitado",
      lastName: `D ${f.suffix}`,
      phone: "+34600999888",
      email: `wait-${f.suffix}@example.test`,
      channel: "public",
    });
    f.created.extraCustomerIds.push(guestCustomer.customerId);
    // El invitado no reutiliza otra ficha; el correo/teléfono no crean una ficha nueva de reserva aquí.
    await prisma.customer.update({
      where: { id: guestCustomer.customerId },
      data: { active: true },
    });
    const converted = await convertWaitlistOffer({
      offerId: offer!.id,
      actor: { type: "customer", userId: null, channel: "public" },
      customerId: guestCustomer.customerId,
    });
    assert.ok(converted.bookingId);
    const convertedEntry = await prisma.waitlistEntry.findUniqueOrThrow({
      where: { id: guest.id },
    });
    assert.equal(convertedEntry.status, "converted");
    const accepted = await prisma.waitlistOffer.findUniqueOrThrow({ where: { id: offer!.id } });
    assert.equal(accepted.status, "accepted");

    // Declinar y cancelar entradas de invitado.
    const guest2 = await createWaitlistEntry({
      guestName: `Invitado D2 ${f.suffix}`,
      guestPhone: "+34600999777",
      guestEmail: `wait2-${f.suffix}@example.test`,
      targetType: "service",
      serviceId: f.serviceA,
      partySize: 1,
    });
    f.created.entryIds.push(guest2.id);
    const offers2 = await prisma.$transaction((tx) =>
      notifyWaitlistForFreedCapacity(tx, {
        staffId: f.staffId,
        serviceId: f.serviceA,
        startsAt: localTimeToInstant(f.date, 19 * 60 + 30, "Europe/Madrid"),
        endsAt: localTimeToInstant(f.date, 20 * 60, "Europe/Madrid"),
        now: new Date(),
      }),
    );
    const offer2 = offers2.find((row) => row.entryId === guest2.id);
    assert.ok(offer2);
    await declineWaitlistOffer({ offerId: offer2!.id });
    const declined = await prisma.waitlistOffer.findUniqueOrThrow({ where: { id: offer2!.id } });
    assert.equal(declined.status, "declined");
    await cancelWaitlistEntry({ entryId: guest2.id });
    const cancelledEntry = await prisma.waitlistEntry.findUniqueOrThrow({ where: { id: guest2.id } });
    assert.equal(cancelledEntry.status, "cancelled");
  } finally {
    await f.cleanup();
  }
});

test("BC-D cliente: series recurrentes con propiedad, política y reprogramación", async () => {
  const f = await setup();
  try {
    await prisma.customer.update({
      where: { id: f.customer1 },
      data: { userId: f.customerUserId },
    });
    const series = await createCustomerSeries({
      customerUserId: f.customerUserId,
      customerId: f.customer1,
      serviceId: f.serviceA,
      staffId: f.staffId,
      frequency: "weekly",
      startDate: f.date,
      count: 2,
      timeOfDayMinute: 10 * 60,
      source: "online",
    });
    assert.equal(series.bookingIds.length, 2);
    f.created.seriesIds.push(series.series.id);

    // Otro usuario/cliente no puede gestionar la serie.
    await assert.rejects(() =>
      cancelCustomerSeriesOccurrences({
        seriesId: series.series.id,
        customerId: f.customer2,
        customerUserId: f.customerUserId,
        mode: "this",
        bookingId: series.bookingIds[0]!,
        reason: "Ajeno",
      }),
    );
    const bookings = await prisma.booking.findMany({
      where: { seriesId: series.series.id },
      include: {
        items: { orderBy: [{ order: "asc" }], select: { startsAt: true } },
      },
      orderBy: { occurrenceKey: "asc" },
    });
    assert.equal(bookings.length, 2);
    const [first, second] = bookings as [(typeof bookings)[number], (typeof bookings)[number]];
    const cancelThis = await cancelCustomerSeriesOccurrences({
      seriesId: series.series.id,
      customerId: f.customer1,
      customerUserId: f.customerUserId,
      mode: "this",
      bookingId: first.id,
      reason: "Cancelo esta ocurrencia",
    });
    assert.equal(cancelThis.cancelledBookingIds.length, 1);
    const cancelledRow = await prisma.booking.findUniqueOrThrow({ where: { id: first.id } });
    assert.equal(cancelledRow.commercialStatus, "cancelled");

    // Reprogramar la segunda ocurrencia con política permitida.
    const nextStart = localTimeToInstant(
      Temporal.PlainDate.from(f.date).add({ days: 1 }).toString(),
      11 * 60,
      "Europe/Madrid",
    );
    const moved = await rescheduleCustomerSeriesOccurrences({
      seriesId: series.series.id,
      customerId: f.customer1,
      customerUserId: f.customerUserId,
      mode: "this",
      bookingId: second.id,
      startsAt: nextStart,
    });
    assert.equal(moved.movedBookingIds.length, 1);
    const movedItem = await prisma.bookingItem.findFirstOrThrow({
      where: { bookingId: second.id },
      orderBy: [{ order: "asc" }],
    });
    assert.equal(movedItem.startsAt.getTime(), nextStart.getTime());

    // Política congelada en la serie: una serie creada sin reprogramación no se mueve.
    await prisma.businessSettings.update({ where: { id: 1 }, data: { allowRescheduling: false } });
    const noRescheduleSeries = await createCustomerSeries({
      customerUserId: f.customerUserId,
      customerId: f.customer1,
      serviceId: f.serviceB,
      staffId: f.staffId,
      frequency: "weekly",
      startDate: f.date,
      count: 1,
      timeOfDayMinute: 13 * 60,
      source: "online",
    });
    await assert.rejects(() =>
      rescheduleCustomerSeriesOccurrences({
        seriesId: noRescheduleSeries.series.id,
        customerId: f.customer1,
        customerUserId: f.customerUserId,
        mode: "this",
        bookingId: noRescheduleSeries.bookingIds[0]!,
        startsAt: localTimeToInstant(
          Temporal.PlainDate.from(f.date).add({ days: 1 }).toString(),
          14 * 60,
          "Europe/Madrid",
        ),
      }),
    );
    await prisma.businessSettings.update({ where: { id: 1 }, data: { allowRescheduling: true } });
    // Un cliente sin userId no puede llamar a la serie pública.
    await prisma.customer.update({
      where: { id: f.customer2 },
      data: { userId: null },
    });
    await assert.rejects(() =>
      createCustomerSeries({
        customerUserId: f.customerUserId,
        customerId: f.customer2,
        serviceId: f.serviceA,
        staffId: f.staffId,
        frequency: "weekly",
        startDate: f.date,
        count: 2,
        timeOfDayMinute: 12 * 60,
        source: "online",
      }),
    );
  } finally {
    await f.cleanup();
  }
});

test("BC-D invitado: serie pública creada con cliente invitado y gestión por token", async () => {
  const f = await setup();
  try {
    const guest = await resolvePublicCustomer({
      userId: null,
      firstName: "Serie",
      lastName: f.suffix,
      phone: "+34600123123",
      email: `serie-${f.suffix}@example.test`,
      channel: "public",
    });
    f.created.extraCustomerIds.push(guest.customerId);
    const created = await createGuestPublicSeries({
      customerId: guest.customerId,
      serviceId: f.serviceA,
      staffId: f.staffId,
      frequency: "weekly",
      startDate: f.date,
      count: 2,
      timeOfDayMinute: 11 * 60,
      source: "online",
    });
    assert.equal(created.bookingIds.length, 2);
    await assert.rejects(() =>
      cancelCustomerSeriesOccurrences({
        seriesId: created.series.id,
        customerId: f.customer2,
        customerUserId: null,
        mode: "this",
        bookingId: created.bookingIds[0]!,
        reason: "Ajeno",
      }),
    );
    const cancelled = await cancelCustomerSeriesOccurrences({
      seriesId: created.series.id,
      customerId: guest.customerId,
      customerUserId: null,
      mode: "this",
      bookingId: created.bookingIds[0]!,
      reason: "Cancelación invitada",
    });
    assert.equal(cancelled.cancelledBookingIds.length, 1);
    const row = await prisma.booking.findUniqueOrThrow({ where: { id: created.bookingIds[0]! } });
    assert.equal(row.commercialStatus, "cancelled");
    await prisma.businessSettings.update({ where: { id: 1 }, data: { allowPublicSeries: false } });
    await assert.rejects(() =>
      createGuestPublicSeries({
        customerId: guest.customerId,
        serviceId: f.serviceA,
        staffId: f.staffId,
        frequency: "weekly",
        startDate: f.date,
        count: 1,
        timeOfDayMinute: 12 * 60,
        source: "online",
      }),
    );
  } finally {
    await f.cleanup();
  }
});
