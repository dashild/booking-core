import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Temporal } from "@js-temporal/polyfill";

import { resolveAuditActor } from "../../src/domain/audit";
import { BookingError } from "../../src/domain/booking-error";
import { cancelBookingAsAdmin } from "../../src/domain/booking-lifecycle";
import {
  buildBookingQuote,
  confirmBookingQuote,
} from "../../src/domain/booking-quote";
import {
  cancelBookingItem,
  releaseInternalHole,
} from "../../src/domain/partial-booking";
import { loadAuthorization } from "../../src/domain/rbac";
import { localTimeToInstant } from "../../src/domain/time";
import { createRuntime } from "../../src/dashild/runtime";
import { prisma } from "../../src/lib/prisma";

type PanelUser = {
  id: string;
  roles: string[];
  permissions: string[];
};

async function makeUser(role: string, label: string): Promise<PanelUser> {
  const user = await prisma.user.create({
    data: {
      id: randomUUID(),
      name: label,
      email: `${label}-${randomUUID().slice(0, 8)}@example.test`,
      emailVerified: true,
      role,
    },
    select: { id: true, role: true },
  });
  const authorization = await loadAuthorization(prisma, user.id);
  return {
    id: user.id,
    roles: [user.role],
    permissions: authorization.permissions,
  };
}

async function setup() {
  const previousSettings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
  });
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
      gapMinutes: 5,
      autoConfirm: false,
      allowCancellation: true,
      allowRescheduling: true,
      cancellationMinutes: 0,
      reschedulingMinutes: 0,
      noShowToleranceMinutes: 15,
      pendingExpiryMinutes: 30,
      currency: "EUR",
    },
    create: {
      id: 1,
      name: "Authz reservas test",
      timezone: "Europe/Madrid",
      slotMinutes: 15,
      minLeadMinutes: 0,
      maxLeadDays: 365,
      gapMinutes: 5,
      autoConfirm: false,
      allowCancellation: true,
      allowRescheduling: true,
      cancellationMinutes: 0,
      reschedulingMinutes: 0,
      currency: "EUR",
    },
  });
  for (let dayOfWeek = 0; dayOfWeek < 7; dayOfWeek += 1) {
    await prisma.businessHour.create({
      data: { dayOfWeek, opensMinute: 0, closesMinute: 24 * 60 },
    });
  }
  const date = Temporal.PlainDate.from(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Madrid",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(Date.now() + 3 * 86_400_000)),
  ).toString();
  const at = (minute: number) =>
    localTimeToInstant(date, minute, "Europe/Madrid");

  const makeService = (label: string, durationMinutes: number, priceCents: number) =>
    prisma.service.create({
      data: {
        name: `Authz ${label} ${suffix}`,
        slug: `authz-${label.toLowerCase()}-${suffix}`,
        priceCents,
        durationMinutes,
        bufferAfterMinutes: 0,
        bufferBeforeMinutes: 0,
      },
      select: { id: true },
    });
  const serviceA = await makeService("A", 30, 1000);
  const serviceB = await makeService("B", 60, 2500);

  const staffAUser = await makeUser("staff", `authz-staff-a-${suffix}`);
  const staffBUser = await makeUser("staff", `authz-staff-b-${suffix}`);
  const owner = await makeUser("owner", `authz-owner-${suffix}`);
  const receptionist = await makeUser("receptionist", `authz-reception-${suffix}`);

  const staffA = await prisma.staff.create({
    data: {
      firstName: "StaffA",
      lastName: suffix,
      userId: staffAUser.id,
    },
    select: { id: true },
  });
  const staffB = await prisma.staff.create({
    data: {
      firstName: "StaffB",
      lastName: suffix,
      userId: staffBUser.id,
    },
    select: { id: true },
  });
  await prisma.staffService.createMany({
    data: [
      { staffId: staffA.id, serviceId: serviceA.id },
      { staffId: staffA.id, serviceId: serviceB.id },
      { staffId: staffB.id, serviceId: serviceA.id },
      { staffId: staffB.id, serviceId: serviceB.id },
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
            value: `+3465${Math.floor(1000000 + Math.random() * 8999999)}`,
            isPrimary: true,
          },
          {
            type: "email",
            value: `authz-${suffix}@example.test`,
            isPrimary: true,
          },
        ],
      },
    },
    select: { id: true },
  });
  const actor = await resolveAuditActor(prisma, {
    actorUserId: owner.id,
    channel: "panel",
  });

  const cleanup = async () => {
    const bookings = await prisma.booking.findMany({
      where: {
        OR: [
          { customerId: customer.id },
          {
            items: {
              some: { staffId: { in: [staffA.id, staffB.id] } },
            },
          },
        ],
      },
      select: { id: true },
    });
    if (bookings.length > 0) {
      await prisma.booking.deleteMany({
        where: { id: { in: bookings.map((row) => row.id) } },
      });
    }
    await prisma.pack.deleteMany({ where: { slug: { contains: suffix } } });
    await prisma.staff.deleteMany({ where: { id: { in: [staffA.id, staffB.id] } } });
    await prisma.service.deleteMany({
      where: { id: { in: [serviceA.id, serviceB.id] } },
    });
    await prisma.customer.deleteMany({ where: { id: customer.id } });
    await prisma.user.deleteMany({
      where: {
        id: {
          in: [staffAUser.id, staffBUser.id, owner.id, receptionist.id],
        },
      },
    });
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

  return {
    suffix,
    date,
    serviceA,
    serviceB,
    staffA,
    staffB,
    customer,
    staffAUser,
    staffBUser,
    owner,
    receptionist,
    actor,
    at,
    cleanup,
  };
}

test(
  "BC-AUTH-01 / BC-RBAC-01: acciones de reserva exigen ownership para staff",
  { timeout: 180_000 },
  async () => {
    const f = await setup();
    const runtime = createRuntime();
    try {
      const quoteSingle = async (minute: number) => {
        const quote = await buildBookingQuote(prisma, {
          customerId: f.customer.id,
          staffId: f.staffB.id,
          items: [{ serviceId: f.serviceA.id, quantity: 1 }],
          startsAt: f.at(minute).toISOString(),
          source: "manual",
        });
        return confirmBookingQuote({ quote, actor: f.actor });
      };

      // 1. Transición (confirmar): staff A no puede confirmar reserva de B.
      const pending = await quoteSingle(600);
      assert.equal(pending.commercialStatus, "pending");
      assert.equal(pending.fulfillmentStatus, "scheduled");
      const deniedConfirm = await runtime.runAction(
        { slug: "bookings", name: "confirmBooking", id: pending.id },
        f.staffAUser,
      );
      assert.equal(deniedConfirm.ok, false);
      const afterDeniedConfirm = await prisma.booking.findUniqueOrThrow({
        where: { id: pending.id },
        select: { commercialStatus: true, version: true },
      });
      assert.equal(afterDeniedConfirm.commercialStatus, "pending");
      assert.equal(afterDeniedConfirm.version, pending.version);

      // El dominio también rechaza la llamada directa, sin capa Dashild.
      await assert.rejects(
        () =>
          cancelBookingAsAdmin({
            bookingId: pending.id,
            actorUserId: f.staffAUser.id,
            actorRole: "staff",
            reason: "IDOR dominio",
          }),
        (error: unknown) => error instanceof BookingError,
      );
      assert.equal(
        (
          await prisma.booking.findUniqueOrThrow({
            where: { id: pending.id },
            select: { commercialStatus: true, fulfillmentStatus: true },
          })
        ).fulfillmentStatus,
        "scheduled",
      );

      // Owner con permisos sí puede confirmar (y staff B dueño también).
      const ownConfirm = await runtime.runAction(
        { slug: "bookings", name: "confirmBooking", id: pending.id },
        f.staffBUser,
      );
      assert.equal(ownConfirm.ok, true);
      const confirmed = await prisma.booking.findUniqueOrThrow({
        where: { id: pending.id },
        select: { commercialStatus: true },
      });
      assert.equal(confirmed.commercialStatus, "confirmed");
      const ownerCancelPending = await runtime.runAction(
        {
          slug: "bookings",
          name: "cancelBooking",
          id: pending.id,
          values: { cancellationReason: "Liberar agenda" },
        },
        f.owner,
      );
      assert.equal(ownerCancelPending.ok, true);

      // 2. Cancelación: staff A no puede cancelar reserva de B.
      const toCancel = await quoteSingle(660);
      const deniedCancel = await runtime.runAction(
        {
          slug: "bookings",
          name: "cancelBooking",
          id: toCancel.id,
          values: { cancellationReason: "IDOR" },
        },
        f.staffAUser,
      );
      assert.equal(deniedCancel.ok, false);
      const afterDeniedCancel = await prisma.booking.findUniqueOrThrow({
        where: { id: toCancel.id },
        select: { commercialStatus: true, cancellationReason: true, version: true },
      });
      assert.equal(afterDeniedCancel.commercialStatus, "pending");
      assert.equal(afterDeniedCancel.cancellationReason, null);
      assert.equal(afterDeniedCancel.version, toCancel.version);

      // Recepción con booking.view_all puede cancelar.
      const receptionCancel = await runtime.runAction(
        {
          slug: "bookings",
          name: "cancelBooking",
          id: toCancel.id,
          values: { cancellationReason: "Recepción" },
        },
        f.receptionist,
      );
      assert.equal(receptionCancel.ok, true);
      const cancelled = await prisma.booking.findUniqueOrThrow({
        where: { id: toCancel.id },
        select: { commercialStatus: true, fulfillmentStatus: true },
      });
      assert.equal(cancelled.commercialStatus, "cancelled");
      assert.equal(cancelled.fulfillmentStatus, "cancelled");

      // 3. releaseEarly: staff A denegado; owner autorizado.
      // Reserva completada con ocupación futura (startsAt en el pasado para
      // que la liberación temprana reduzca occupiedUntil sin invertir el rango).
      const releaseNow = new Date();
      const releaseStartsAt = new Date(releaseNow.getTime() - 40 * 60_000);
      const releaseEndsAt = new Date(releaseNow.getTime() - 10 * 60_000);
      const releaseOccupiedUntil = new Date(releaseNow.getTime() + 60 * 60_000);
      const toRelease = await prisma.booking.create({
        data: {
          reference: `AUTHZ-REL-${f.suffix.toUpperCase()}`,
          customerId: f.customer.id,
          priceCents: 1000,
          currency: "EUR",
          policySnapshot: {},
          commercialStatus: "confirmed",
          fulfillmentStatus: "completed",
          source: "manual",
        },
        select: { id: true },
      });
      await prisma.bookingItem.create({
        data: {
          bookingId: toRelease.id,
          serviceId: f.serviceA.id,
          staffId: f.staffB.id,
          order: 1,
          startsAt: releaseStartsAt,
          endsAt: releaseEndsAt,
          originalStartsAt: releaseStartsAt,
          originalEndsAt: releaseEndsAt,
          durationMinutes: 30,
          bufferBeforeMinutes: 0,
          bufferAfterMinutes: 10,
          gapMinutes: 0,
          priceCents: 1000,
          currency: "EUR",
          serviceNameSnapshot: "Authz A",
          staffNameSnapshot: "StaffB",
          policySnapshot: {},
          fulfillment: "completed",
          actualStartedAt: releaseStartsAt,
          actualEndedAt: releaseEndsAt,
        },
      });
      await prisma.staffAllocation.create({
        data: {
          bookingId: toRelease.id,
          staffId: f.staffB.id,
          occupiedFrom: releaseStartsAt,
          occupiedUntil: releaseOccupiedUntil,
        },
      });
      await prisma.bookingEnvelope.create({
        data: {
          bookingId: toRelease.id,
          staffId: f.staffB.id,
          envelopeFrom: releaseStartsAt,
          envelopeUntil: releaseOccupiedUntil,
          gapMinutes: 0,
        },
      });
      const beforeRelease = await prisma.booking.findUniqueOrThrow({
        where: { id: toRelease.id },
        select: { fulfillmentStatus: true, version: true, envelope: true },
      });
      assert.equal(beforeRelease.fulfillmentStatus, "completed");
      const deniedRelease = await runtime.runAction(
        {
          slug: "bookings",
          name: "releaseEarly",
          id: toRelease.id,
          values: { reason: "IDOR release" },
        },
        f.staffAUser,
      );
      assert.equal(deniedRelease.ok, false);
      const afterDeniedRelease = await prisma.booking.findUniqueOrThrow({
        where: { id: toRelease.id },
        select: { envelope: true, version: true },
      });
      assert.equal(
        afterDeniedRelease.envelope?.envelopeUntil.toISOString(),
        beforeRelease.envelope?.envelopeUntil.toISOString(),
      );
      assert.equal(afterDeniedRelease.version, beforeRelease.version);

      const ownerRelease = await runtime.runAction(
        {
          slug: "bookings",
          name: "releaseEarly",
          id: toRelease.id,
          values: { reason: "Liberación legítima" },
        },
        f.owner,
      );
      assert.equal(ownerRelease.ok, true);
      const afterOwnerRelease = await prisma.booking.findUniqueOrThrow({
        where: { id: toRelease.id },
        select: { envelope: true },
      });
      assert.ok(
        afterOwnerRelease.envelope!.envelopeUntil.getTime() <
          beforeRelease.envelope!.envelopeUntil.getTime(),
      );

      // 4. cancelBookingItem y releaseInternalHole sobre reserva multi-item de B.
      const pack = await prisma.pack.create({
        data: {
          name: `Pack authz ${f.suffix}`,
          slug: `pack-authz-${f.suffix}`,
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
      const packQuote = await buildBookingQuote(prisma, {
        customerId: f.customer.id,
        staffId: f.staffB.id,
        packId: pack.id,
        startsAt: f.at(780).toISOString(),
        source: "manual",
      });
      const multi = await confirmBookingQuote({
        quote: packQuote,
        actor: f.actor,
      });
      const ownerConfirmMulti = await runtime.runAction(
        { slug: "bookings", name: "confirmBooking", id: multi.id },
        f.owner,
      );
      assert.equal(ownerConfirmMulti.ok, true);
      const itemsBefore = await prisma.bookingItem.findMany({
        where: { bookingId: multi.id },
        orderBy: { order: "asc" },
        select: { id: true, order: true, fulfillment: true, priceCents: true },
      });
      assert.equal(itemsBefore.length, 3);

      const deniedItemCancel = await runtime.runAction(
        {
          slug: "bookings",
          name: "cancelBookingItem",
          id: multi.id,
          values: { order: 2, reason: "IDOR item" },
        },
        f.staffAUser,
      );
      assert.equal(deniedItemCancel.ok, false);
      const itemsAfterDenied = await prisma.bookingItem.findMany({
        where: { bookingId: multi.id },
        orderBy: { order: "asc" },
        select: { id: true, order: true, fulfillment: true },
      });
      assert.deepEqual(
        itemsAfterDenied.map((row) => ({ order: row.order, fulfillment: row.fulfillment })),
        itemsBefore.map((row) => ({ order: row.order, fulfillment: row.fulfillment })),
      );
      assert.equal(
        await prisma.bookingGap.count({ where: { bookingId: multi.id } }),
        0,
      );
      await assert.rejects(
        () =>
          cancelBookingItem({
            bookingId: multi.id,
            order: 2,
            actorUserId: f.staffAUser.id,
            actorRole: "staff",
            reason: "IDOR dominio",
          }),
        (error: unknown) => error instanceof BookingError,
      );
      assert.equal(
        await prisma.bookingGap.count({ where: { bookingId: multi.id } }),
        0,
      );

      const ownerItemCancel = await runtime.runAction(
        {
          slug: "bookings",
          name: "cancelBookingItem",
          id: multi.id,
          values: { order: 2, reason: "Cancelación parcial legítima" },
        },
        f.owner,
      );
      assert.equal(ownerItemCancel.ok, true);
      const gap = await prisma.bookingGap.findFirstOrThrow({
        where: { bookingId: multi.id },
        select: { id: true, releasedAt: true },
      });
      assert.equal(gap.releasedAt, null);
      await assert.rejects(
        () =>
          releaseInternalHole({
            bookingId: multi.id,
            gapId: gap.id,
            actorUserId: f.staffAUser.id,
            actorRole: "staff",
            reason: "IDOR dominio",
            confirm: true,
          }),
        (error: unknown) => error instanceof BookingError,
      );
      assert.equal(
        (
          await prisma.bookingGap.findUniqueOrThrow({
            where: { id: gap.id },
            select: { releasedAt: true },
          })
        ).releasedAt,
        null,
      );

      const deniedHoleRelease = await runtime.runAction(
        {
          slug: "bookings",
          name: "releaseInternalHole",
          id: multi.id,
          values: { gapId: gap.id, reason: "IDOR hueco" },
        },
        f.staffAUser,
      );
      assert.equal(deniedHoleRelease.ok, false);
      const gapAfterDenied = await prisma.bookingGap.findUniqueOrThrow({
        where: { id: gap.id },
        select: { releasedAt: true },
      });
      assert.equal(gapAfterDenied.releasedAt, null);
      const bookingAfterDeniedHole = await prisma.booking.findUniqueOrThrow({
        where: { id: multi.id },
        select: { commercialStatus: true, fulfillmentStatus: true },
      });
      assert.equal(bookingAfterDeniedHole.commercialStatus, "confirmed");
      assert.equal(bookingAfterDeniedHole.fulfillmentStatus, "scheduled");

      const ownerHoleRelease = await runtime.runAction(
        {
          slug: "bookings",
          name: "releaseInternalHole",
          id: multi.id,
          values: { gapId: gap.id, reason: "Liberación legítima del hueco" },
        },
        f.owner,
      );
      assert.equal(ownerHoleRelease.ok, true);
      const gapAfterOwner = await prisma.bookingGap.findUniqueOrThrow({
        where: { id: gap.id },
        select: { releasedAt: true },
      });
      assert.ok(gapAfterOwner.releasedAt);
    } finally {
      await f.cleanup();
    }
  },
);
