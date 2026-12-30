import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Temporal } from "@js-temporal/polyfill";

import { AUDIT_EVENT_TYPES, resolveAuditActor } from "../../src/domain/audit";
import { PermissionDeniedError } from "../../src/domain/rbac";
import { BookingError } from "../../src/domain/booking-error";
import { buildBookingQuote, confirmBookingQuote } from "../../src/domain/booking-quote";
import { cancelBookingAsAdmin } from "../../src/domain/booking-lifecycle";
import {
  cancelGroupSessionEnrollment,
  confirmGroupSessionEnrollment,
  createGroupSession,
  enrollGroupSession,
  expireExpiredGroupSessionEnrollments,
  getGroupSessionOccupancy,
  markGroupSessionSeatAttendance,
  updateGroupSession,
} from "../../src/domain/group-sessions";
import { createResourceOnlyBooking } from "../../src/domain/resources";
import { localTimeToInstant } from "../../src/domain/time";
import {
  cancelWaitlistEntry,
  convertWaitlistOffer,
  createWaitlistEntry,
  declineWaitlistOffer,
  expireExpiredWaitlistOffers,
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
      autoConfirm: false,
      allowCancellation: true,
      allowRescheduling: true,
      cancellationMinutes: 0,
      reschedulingMinutes: 0,
      pendingExpiryMinutes: 30,
      waitlistOfferMinutes: 30,
      seriesMaxOccurrences: 60,
    },
    create: {
      id: 1,
      name: "H3 sessions test",
      timezone: "Europe/Madrid",
      slotMinutes: 15,
      minLeadMinutes: 0,
      maxLeadDays: 365,
      gapMinutes: 0,
      autoConfirm: false,
      pendingExpiryMinutes: 30,
      waitlistOfferMinutes: 30,
      seriesMaxOccurrences: 60,
    },
  });
  const date = Temporal.PlainDate.from(
    new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10),
  ).toString();
  for (let day = 0; day < 7; day += 1) {
    await prisma.businessHour.create({
      data: { dayOfWeek: day, opensMinute: 8 * 60, closesMinute: 20 * 60 },
    });
  }
  const service = await prisma.service.create({
    data: {
      name: `Sesión servicio ${suffix}`,
      slug: `session-${suffix}`,
      priceCents: 2000,
      durationMinutes: 30,
      bufferBeforeMinutes: 0,
      bufferAfterMinutes: 0,
    },
    select: { id: true },
  });
  const staff = await prisma.staff.create({
    data: {
      firstName: "Session",
      lastName: suffix,
    },
    select: { id: true },
  });
  await prisma.staffService.create({
    data: { staffId: staff.id, serviceId: service.id, enabled: true },
  });
  const makeCustomer = (label: string) =>
    prisma.customer.create({
      data: {
        firstName: label,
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
              value: `${label.toLowerCase()}-${suffix}@example.test`,
              isPrimary: true,
            },
          ],
        },
      },
      select: { id: true },
    });
  const customer1 = await makeCustomer("Uno");
  const customer2 = await makeCustomer("Dos");
  const customer3 = await makeCustomer("Tres");
  const owner = await prisma.user.create({
    data: {
      id: randomUUID(),
      name: "Owner sessions",
      email: `owner-sess-${suffix}@example.test`,
      emailVerified: true,
      role: "owner",
    },
    select: { id: true },
  });
  const actor = await resolveAuditActor(prisma, { actorUserId: owner.id, channel: "panel" });
  const cleanup = async () => {
    const enrollments = await prisma.groupSessionEnrollment.findMany({
      where: {
        customerId: { in: [customer1.id, customer2.id, customer3.id] },
      },
      select: { sessionId: true },
    });
    const sessionIds = [...new Set(enrollments.map((row) => row.sessionId))];
    await prisma.waitlistOffer.deleteMany({
      where: { entry: { customerId: { in: [customer1.id, customer2.id, customer3.id] } } },
    });
    await prisma.waitlistEntry.deleteMany({
      where: {
        OR: [
          { customerId: { in: [customer1.id, customer2.id, customer3.id] } },
          { serviceId: service.id },
          { resource: { slug: { contains: suffix } } },
        ],
      },
    });
    await prisma.groupSession.deleteMany({ where: { id: { in: sessionIds } } });
    await prisma.groupSession.deleteMany({ where: { name: { contains: suffix } } });
    const bookings = await prisma.booking.findMany({
      where: { customerId: { in: [customer1.id, customer2.id, customer3.id] } },
      select: { id: true },
    });
    if (bookings.length > 0) {
      await prisma.booking.deleteMany({ where: { id: { in: bookings.map((row) => row.id) } } });
    }
    const resources = await prisma.resource.findMany({
      where: { slug: { contains: suffix } },
      select: { id: true },
    });
    if (resources.length > 0) {
      const ids = resources.map((row) => row.id);
      await prisma.serviceResourceRequirement.deleteMany({ where: { resourceId: { in: ids } } });
      await prisma.resourceExclusiveAllocation.deleteMany({ where: { resourceId: { in: ids } } });
      await prisma.resourceBlock.deleteMany({ where: { resourceId: { in: ids } } });
      await prisma.resource.deleteMany({ where: { id: { in: ids } } });
    }
    await prisma.staff.deleteMany({ where: { id: staff.id } });
    await prisma.service.deleteMany({
      where: { OR: [{ id: service.id }, { slug: { contains: suffix } }] },
    });
    await prisma.customer.deleteMany({
      where: { id: { in: [customer1.id, customer2.id, customer3.id] } },
    });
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
  return {
    suffix,
    date,
    serviceId: service.id,
    staffId: staff.id,
    customer1: customer1.id,
    customer2: customer2.id,
    customer3: customer3.id,
    owner,
    actor,
    cleanup,
  };
}

test("H3 sesiones grupales: cupo, mínimo solo aviso, holds expirables, precio y asistencia", async () => {
  const f = await setup();
  try {
    const t0 = new Date();
    const startsAt = localTimeToInstant(f.date, 18 * 60, "Europe/Madrid");
    const endsAt = localTimeToInstant(f.date, 19 * 60, "Europe/Madrid");
    const session = await createGroupSession({
      name: `Sesión ${f.suffix}`,
      serviceId: f.serviceId,
      staffId: f.staffId,
      startsAt,
      endsAt,
      capacityMin: 2,
      capacityMax: 3,
      priceMode: "per_place",
      priceCents: 1500,
      visibility: "open",
      actorUserId: f.owner.id,
    });
    const earlier = new Date(t0.getTime() - 5 * 60_000);
    const enrollment1 = await enrollGroupSession({
      sessionId: session.id,
      customerId: f.customer1,
      seatsCount: 2,
      participantNames: ["Persona A", null],
      now: earlier,
      actorUserId: f.owner.id,
    });
    assert.equal(enrollment1.status, "pending");
    assert.equal(enrollment1.totalPriceCents, 3000);
    assert.equal(enrollment1.seats.length, 2);
    assert.deepEqual(enrollment1.seats.map((seat) => seat.seatNumber), [1, 2]);
    assert.equal(enrollment1.seats[0]!.participantName, "Persona A");

    await assert.rejects(
      () =>
        enrollGroupSession({
          sessionId: session.id,
          customerId: f.customer2,
          seatsCount: 2,
          now: t0,
          actorUserId: f.owner.id,
        }),
      (error: unknown) => error instanceof BookingError && error.kind === "unavailable",
    );
    const enrollment2 = await enrollGroupSession({
      sessionId: session.id,
      customerId: f.customer2,
      seatsCount: 1,
      now: t0,
      actorUserId: f.owner.id,
      idempotencyKey: `enroll-${f.suffix}`,
    });
    assert.equal(enrollment2.status, "pending");
    // Idempotencia: repetir devuelve la misma inscripción sin duplicar plazas.
    const replay = await enrollGroupSession({
      sessionId: session.id,
      customerId: f.customer2,
      seatsCount: 1,
      now: t0,
      actorUserId: f.owner.id,
      idempotencyKey: `enroll-${f.suffix}`,
    });
    assert.equal(replay.id, enrollment2.id);
    assert.equal(await prisma.groupSessionSeat.count({ where: { sessionId: session.id } }), 3);

    let occupancy = await getGroupSessionOccupancy({ sessionId: session.id });
    assert.equal(occupancy?.occupied, 3);
    assert.equal(occupancy?.available, 0);
    assert.equal(occupancy?.belowMinimum, false);

    // Expiración perezosa: libera solo la inscripción más antigua.
    const expiredCount = await expireExpiredGroupSessionEnrollments(
      prisma,
      new Date(t0.getTime() + 29.5 * 60_000),
    );
    assert.equal(expiredCount, 1);
    const expiredEnrollment = await prisma.groupSessionEnrollment.findUniqueOrThrow({
      where: { id: enrollment1.id },
      include: { seats: true },
    });
    assert.equal(expiredEnrollment.status, "cancelled");
    assert.ok(expiredEnrollment.seats.every((seat) => seat.status === "cancelled"));
    occupancy = await getGroupSessionOccupancy({ sessionId: session.id });
    assert.equal(occupancy?.occupied, 1);
    // El mínimo es solo aviso operativo: no cancela automáticamente.
    assert.equal(occupancy?.belowMinimum, true);
    assert.ok(occupancy?.warning);
    const stillActive = await prisma.groupSession.findUniqueOrThrow({ where: { id: session.id } });
    assert.equal(stillActive.active, true);

    // Lista de espera de sesión: oferta FIFO sin bloquear plaza ni crear asientos.
    const sessionWait = await createWaitlistEntry({
      customerId: f.customer3,
      targetType: "group_session",
      sessionId: session.id,
      partySize: 1,
      now: t0,
    });
    const offers = await prisma.$transaction((tx) =>
      notifyWaitlistForFreedCapacity(tx, {
        sessionId: session.id,
        startsAt,
        endsAt,
        now: t0,
      }),
    );
    assert.equal(offers.length, 1);
    assert.equal(offers[0]!.entryId, sessionWait.id);
    assert.equal(await prisma.groupSessionSeat.count({ where: { sessionId: session.id } }), 3);
    const afterOffer = await prisma.waitlistEntry.findUniqueOrThrow({ where: { id: sessionWait.id } });
    assert.equal(afterOffer.status, "offered");
    assert.ok(afterOffer.offerExpiresAt);
    await expireExpiredWaitlistOffers(prisma, new Date(t0.getTime() + 31 * 60_000));
    const expiredEntry = await prisma.waitlistEntry.findUniqueOrThrow({ where: { id: sessionWait.id } });
    assert.equal(expiredEntry.status, "waiting");
    const expiredOffer = await prisma.waitlistOffer.findUniqueOrThrow({ where: { id: offers[0]!.id } });
    assert.equal(expiredOffer.status, "expired");

    // Confirmación y asistencia/no-show por plaza (solo desde booked y tras inicio).
    await confirmGroupSessionEnrollment({
      enrollmentId: enrollment2.id,
      actorUserId: f.owner.id,
      now: t0,
    });
    const bookedSeat = await prisma.groupSessionSeat.findFirstOrThrow({
      where: { enrollmentId: enrollment2.id },
    });
    assert.equal(bookedSeat.status, "booked");
    await assert.rejects(() =>
      markGroupSessionSeatAttendance({
        seatId: bookedSeat.id,
        status: "attended",
        actorUserId: f.owner.id,
        now: new Date(startsAt.getTime() - 60_000),
      }),
    );
    const attended = await markGroupSessionSeatAttendance({
      seatId: bookedSeat.id,
      status: "attended",
      actorUserId: f.owner.id,
      now: new Date(startsAt.getTime() + 60_000),
    });
    assert.equal(attended.status, "attended");

    const enrollment3 = await enrollGroupSession({
      sessionId: session.id,
      customerId: f.customer3,
      seatsCount: 2,
      now: t0,
      actorUserId: f.owner.id,
    });
    await confirmGroupSessionEnrollment({
      enrollmentId: enrollment3.id,
      actorUserId: f.owner.id,
      now: t0,
    });
    // Cancelación parcial: per_place reduce importe por plaza y conserva el resto.
    const partial = await cancelGroupSessionEnrollment({
      enrollmentId: enrollment3.id,
      seatsCount: 1,
      actorUserId: f.owner.id,
      reason: "Una plaza menos",
    });
    assert.equal(partial.releasedSeats, 1);
    assert.equal(partial.priceMode, "per_place");
    assert.equal(partial.enrollment.totalPriceCents, 1500);
    assert.equal(partial.enrollment.status, "confirmed");
    const seats3 = await prisma.groupSessionSeat.findMany({
      where: { enrollmentId: enrollment3.id, status: "booked" },
      orderBy: { seatNumber: "asc" },
    });
    assert.equal(seats3.length, 1);
    const noShow = await markGroupSessionSeatAttendance({
      seatId: seats3[0]!.id,
      status: "no_show",
      actorUserId: f.owner.id,
      now: new Date(startsAt.getTime() + 60_000),
    });
    assert.equal(noShow.status, "no_show");

    // Grupo privado con precio fijo: cancelar una plaza conserva el precio fijo.
    const fixedSession = await createGroupSession({
      name: `Privada ${f.suffix}`,
      serviceId: f.serviceId,
      startsAt: localTimeToInstant(f.date, 19 * 60, "Europe/Madrid"),
      endsAt: localTimeToInstant(f.date, 20 * 60, "Europe/Madrid"),
      capacityMax: 5,
      priceMode: "fixed",
      priceCents: 6000,
      visibility: "private",
      actorUserId: f.owner.id,
    });
    const fixedEnrollment = await enrollGroupSession({
      sessionId: fixedSession.id,
      customerId: f.customer1,
      seatsCount: 3,
      now: t0,
      actorUserId: f.owner.id,
    });
    assert.equal(fixedEnrollment.totalPriceCents, 6000);
    const fixedCancel = await cancelGroupSessionEnrollment({
      enrollmentId: fixedEnrollment.id,
      seatsCount: 1,
      actorUserId: f.owner.id,
      reason: "Una plaza menos en grupo privado",
    });
    assert.equal(fixedCancel.enrollment.totalPriceCents, 6000);
    assert.equal(fixedCancel.enrollment.status, "pending");
    await assert.rejects(
      () =>
        enrollGroupSession({
          sessionId: fixedSession.id,
          customerId: f.customer2,
          seatsCount: 1,
          requireOpen: true,
          now: t0,
        }),
      (error: unknown) => error instanceof BookingError && error.kind === "unavailable",
    );

    // Concurrencia: cupo max 1, dos inscripciones simultáneas -> exactamente una gana.
    const raceSession = await createGroupSession({
      name: `Carrera ${f.suffix}`,
      serviceId: f.serviceId,
      startsAt: localTimeToInstant(f.date, 16 * 60, "Europe/Madrid"),
      endsAt: localTimeToInstant(f.date, 17 * 60, "Europe/Madrid"),
      capacityMax: 1,
      priceMode: "per_place",
      priceCents: 1000,
      actorUserId: f.owner.id,
    });
    const race = await Promise.allSettled([
      enrollGroupSession({
        sessionId: raceSession.id,
        customerId: f.customer1,
        seatsCount: 1,
        now: t0,
      }),
      enrollGroupSession({
        sessionId: raceSession.id,
        customerId: f.customer2,
        seatsCount: 1,
        now: t0,
      }),
    ]);
    assert.equal(race.filter((entry) => entry.status === "fulfilled").length, 1);
    assert.equal(race.filter((entry) => entry.status === "rejected").length, 1);
    assert.equal(
      await prisma.groupSessionSeat.count({
        where: { sessionId: raceSession.id, status: { in: ["held", "booked"] } },
      }),
      1,
    );
  } finally {
    await f.cleanup();
  }
});

test("H3 lista de espera: FIFO, oferta sin bloqueo, expiración, conversión por flujo normal y liberación de recurso", async () => {
  const f = await setup();
  try {
    const t0 = new Date();
    const slotStart = localTimeToInstant(f.date, 10 * 60, "Europe/Madrid");
    const quote = await buildBookingQuote(prisma, {
      customerId: f.customer1,
      staffId: f.staffId,
      items: [{ serviceId: f.serviceId, quantity: 1 }],
      startsAt: slotStart.toISOString(),
      source: "manual",
    });
    const booked = await confirmBookingQuote({ quote, actor: f.actor });

    const guestWait = await createWaitlistEntry({
      guestName: "Invitada Espera",
      guestPhone: "+34600111222",
      targetType: "service",
      serviceId: f.serviceId,
      staffId: f.staffId,
      partySize: 1,
      preferredDateFrom: f.date,
      preferredDateTo: f.date,
      now: t0,
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    const accountWait = await createWaitlistEntry({
      customerId: f.customer2,
      targetType: "service",
      serviceId: f.serviceId,
      partySize: 1,
      now: t0,
    });
    await assert.rejects(() => createWaitlistEntry({ targetType: "service", serviceId: f.serviceId }));

    const beforeBookings = await prisma.booking.count();
    await cancelBookingAsAdmin({ bookingId: booked.id, actorUserId: f.owner.id, reason: "Liberar hueco" });
    assert.equal(await prisma.booking.count(), beforeBookings);
    const firstOffer = await prisma.waitlistOffer.findFirstOrThrow({
      where: { entryId: guestWait.id, status: "active" },
    });
    assert.ok(firstOffer.expiresAt.getTime() > t0.getTime());
    assert.equal(firstOffer.startsAt.toISOString(), slotStart.toISOString());
    const guestAfterOffer = await prisma.waitlistEntry.findUniqueOrThrow({ where: { id: guestWait.id } });
    const accountAfterOffer = await prisma.waitlistEntry.findUniqueOrThrow({ where: { id: accountWait.id } });
    assert.equal(guestAfterOffer.status, "offered");
    // FIFO estricto: la segunda entrada sigue esperando y no hay hold nuevo.
    assert.equal(accountAfterOffer.status, "waiting");
    assert.equal(
      await prisma.hold.count({ where: { startsAt: slotStart, status: "active" } }),
      0,
    );

    // La oferta expira y la entrada vuelve a waiting; no se creó reserva.
    await expireExpiredWaitlistOffers(prisma, new Date(t0.getTime() + 31 * 60_000));
    const guestExpired = await prisma.waitlistEntry.findUniqueOrThrow({ where: { id: guestWait.id } });
    assert.equal(guestExpired.status, "waiting");
    assert.equal(await prisma.booking.count(), beforeBookings);

    // Nueva detección del hueco (job/evento) reoferta FIFO.
    const secondOffers = await prisma.$transaction((tx) =>
      notifyWaitlistForFreedCapacity(tx, {
        staffId: f.staffId,
        serviceId: f.serviceId,
        startsAt: slotStart,
        endsAt: new Date(slotStart.getTime() + 30 * 60_000),
        now: new Date(t0.getTime() + 31 * 60_000),
      }),
    );
    assert.equal(secondOffers.length, 1);
    assert.equal(secondOffers[0]!.entryId, guestWait.id);

    // Conversión por flujo normal: se crea Booking y se enlaza.
    const conversionNow = new Date(t0.getTime() + 32 * 60_000);
    const converted = await convertWaitlistOffer({
      offerId: secondOffers[0]!.id,
      actor: f.actor,
      customerId: f.customer1,
      now: conversionNow,
    });
    assert.ok(converted.bookingId);
    const booking = await prisma.booking.findUniqueOrThrow({ where: { id: converted.bookingId } });
    const convertedItem = await prisma.bookingItem.findFirstOrThrow({
      where: { bookingId: booking.id },
      orderBy: [{ order: "asc" }, { id: "asc" }],
    });
    assert.equal(convertedItem.startsAt.toISOString(), slotStart.toISOString());
    const convertedEntry = await prisma.waitlistEntry.findUniqueOrThrow({ where: { id: guestWait.id } });
    assert.equal(convertedEntry.status, "converted");
    assert.equal(convertedEntry.convertedBookingId, booking.id);
    // La entrada invitada queda vinculada al cliente resuelto al convertir,
    // para que anonimización/restore la alcance por customerId.
    assert.equal(convertedEntry.customerId, f.customer1);
    // Re-convertir la misma oferta es idempotente: misma reserva, sin duplicar.
    const bookingsBeforeReconvert = await prisma.booking.count();
    const reconverted = await convertWaitlistOffer({
      offerId: secondOffers[0]!.id,
      actor: f.actor,
      customerId: f.customer1,
      now: conversionNow,
    });
    assert.equal(reconverted.bookingId, booking.id);
    assert.equal(await prisma.booking.count(), bookingsBeforeReconvert);
    const acceptedOffer = await prisma.waitlistOffer.findUniqueOrThrow({ where: { id: secondOffers[0]!.id } });
    assert.equal(acceptedOffer.status, "accepted");

    // Liberar la nueva reserva vuelve a ofertar a la siguiente entrada FIFO.
    await cancelBookingAsAdmin({ bookingId: booking.id, actorUserId: f.owner.id, reason: "Liberar de nuevo" });
    const accountOffer = await prisma.waitlistOffer.findFirstOrThrow({
      where: { entryId: accountWait.id, status: "active" },
    });
    const declined = await declineWaitlistOffer({ offerId: accountOffer.id, now: conversionNow });
    assert.equal(declined.status, "declined");
    const accountBack = await prisma.waitlistEntry.findUniqueOrThrow({ where: { id: accountWait.id } });
    assert.equal(accountBack.status, "waiting");

    // Lista de espera de recurso: la liberación de resource-only detecta el hueco.
    const resource = await prisma.resource.create({
      data: { name: `Lav ${f.suffix}`, slug: `lav-${f.suffix}`, kind: "exclusive", capacity: 1 },
      select: { id: true },
    });
    const resourceService = await prisma.service.create({
      data: {
        name: `Recurso ${f.suffix}`,
        slug: `recurso-${f.suffix}`,
        priceCents: 1000,
        durationMinutes: 30,
        bufferBeforeMinutes: 0,
        bufferAfterMinutes: 0,
      },
      select: { id: true },
    });
    await prisma.serviceResourceRequirement.create({
      data: { serviceId: resourceService.id, resourceId: resource.id, quantity: 1 },
    });
    const resourceWait = await createWaitlistEntry({
      customerId: f.customer3,
      targetType: "resource",
      resourceId: resource.id,
      partySize: 1,
      now: t0,
    });
    const resourceStart = localTimeToInstant(f.date, 12 * 60, "Europe/Madrid");
    const resourceBooking = await createResourceOnlyBooking({
      customerId: f.customer1,
      serviceId: resourceService.id,
      startsAt: resourceStart,
      source: "manual",
      actor: f.actor,
    });
    await cancelBookingAsAdmin({
      bookingId: resourceBooking.id,
      actorUserId: f.owner.id,
      reason: "Liberar recurso",
    });
    const resourceOffer = await prisma.waitlistOffer.findFirstOrThrow({
      where: { entryId: resourceWait.id, status: "active" },
    });
    assert.equal(resourceOffer.resourceId, resource.id);
  } finally {
    await f.cleanup();
  }
});

test("H3 lista de espera: actor de dominio exige booking.manage y queda auditado", async () => {
  const f = await setup();
  const outsider = await prisma.user.create({
    data: {
      id: randomUUID(),
      name: "Sin permiso waitlist",
      email: `waitlist-outsider-${f.suffix}@example.test`,
      emailVerified: true,
      role: "customer",
    },
    select: { id: true },
  });
  try {
    await assert.rejects(
      () =>
        createWaitlistEntry({
          customerId: f.customer1,
          targetType: "service",
          serviceId: f.serviceId,
          partySize: 1,
          actorUserId: outsider.id,
        }),
      (error: unknown) => error instanceof PermissionDeniedError,
    );
    const created = await createWaitlistEntry({
      customerId: f.customer1,
      targetType: "service",
      serviceId: f.serviceId,
      partySize: 1,
      actorUserId: f.owner.id,
    });
    const audit = await prisma.auditEvent.findFirstOrThrow({
      where: {
        eventType: AUDIT_EVENT_TYPES.waitlistCreated,
        entityId: created.id,
      },
    });
    assert.equal(audit.actorUserId, f.owner.id);
    assert.equal(audit.actorRole, "owner");
    assert.equal(audit.actorType, "admin");
    assert.equal(audit.channel, "panel");

    // Declinar, convertir y cancelar exigen booking.manage en el dominio.
    const offer = await prisma.waitlistOffer.create({
      data: {
        entryId: created.id,
        startsAt: localTimeToInstant(f.date, 9 * 60, "Europe/Madrid"),
        endsAt: localTimeToInstant(f.date, 10 * 60, "Europe/Madrid"),
        staffId: f.staffId,
        expiresAt: new Date(Date.now() + 30 * 60_000),
        status: "active",
      },
    });
    await assert.rejects(
      () => declineWaitlistOffer({ offerId: offer.id, actorUserId: outsider.id }),
      (error: unknown) => error instanceof PermissionDeniedError,
    );
    await assert.rejects(
      () =>
        convertWaitlistOffer({
          offerId: offer.id,
          actor: { type: "admin", userId: outsider.id, channel: "panel" },
          customerId: f.customer1,
        }),
      (error: unknown) => error instanceof PermissionDeniedError,
    );
    await assert.rejects(
      () => cancelWaitlistEntry({ entryId: created.id, actorUserId: outsider.id }),
      (error: unknown) => error instanceof PermissionDeniedError,
    );
    const session = await createGroupSession({
      name: `Sesión protegida ${f.suffix}`,
      startsAt: localTimeToInstant(f.date, 19 * 60, "Europe/Madrid"),
      endsAt: localTimeToInstant(f.date, 20 * 60, "Europe/Madrid"),
      capacityMax: 4,
      priceCents: 800,
      actorUserId: f.owner.id,
    });
    await assert.rejects(
      () =>
        updateGroupSession({
          sessionId: session.id,
          actorUserId: outsider.id,
          capacityMax: 2,
        }),
      (error: unknown) => error instanceof PermissionDeniedError,
    );
  } finally {
    await prisma.user.deleteMany({ where: { id: outsider.id } });
    await f.cleanup();
  }
});
