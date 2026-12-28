import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Temporal } from "@js-temporal/polyfill";

// @ts-expect-error pg no incluye declaraciones de tipos en este proyecto.
import { Client } from "pg";

const baseUrl = process.env.DATABASE_URL;
if (!baseUrl) throw new Error("Falta DATABASE_URL para el test de calendario.");

const testDatabase = `booking_core_calendar_it_${randomUUID().slice(0, 8)}`;
const targetUrl = new URL(baseUrl);
targetUrl.pathname = `/${testDatabase}`;
const target = targetUrl.toString();
const envKeys = ["DATABASE_URL", "DIRECT_URL"] as const;
const previousEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));

function migrate() {
  const result = spawnSync(
    process.execPath,
    ["node_modules/prisma/build/index.js", "migrate", "deploy"],
    {
      cwd: process.cwd(),
      env: { ...process.env, DATABASE_URL: target, DIRECT_URL: target },
      encoding: "utf8",
    },
  );
  if (result.status !== 0) {
    throw new Error(`migrate deploy falló: ${result.stderr || result.stdout}`);
  }
}

test(
  "calendario admin: eventos multi-tipo, filtros/permisos, timeline, resize y cambio de recurso",
  { timeout: 180_000 },
  async () => {
    const admin = new Client({ connectionString: baseUrl });
    await admin.connect();
    let prismaClient: { $disconnect: () => Promise<void> } | null = null;
    try {
      await admin.query(`CREATE DATABASE "${testDatabase}"`);
      migrate();
      process.env.DATABASE_URL = target;
      process.env.DIRECT_URL = target;

      const { prisma } = await import("../../src/lib/prisma");
      const { BookingError } = await import("../../src/domain/booking-error");
      const { PermissionDeniedError } = await import("../../src/domain/rbac");
      const { createBooking } = await import("../../src/domain/bookings");
      const { buildBookingQuote, confirmBookingQuote } = await import(
        "../../src/domain/booking-quote"
      );
      const { createResourceOnlyBooking } = await import("../../src/domain/resources");
      const { getCalendarPayload } = await import("../../src/domain/calendar-data");
      const {
        changeCalendarBookingResource,
        changeCalendarBookingStaff,
        rescheduleCalendarBooking,
        resizeBookingItem,
      } = await import("../../src/domain/calendar-admin");
      const { localTimeToInstant } = await import("../../src/domain/time");
      prismaClient = prisma;

      const timezone = "Europe/Madrid";
      const now = new Date();
      const today = Temporal.PlainDate.from(
        new Intl.DateTimeFormat("en-CA", {
          timeZone: timezone,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).format(now),
      );
      const date = today.add({ days: 3 }).toString();
      const at = (minute: number) => localTimeToInstant(date, minute, timezone);

      await prisma.businessSettings.upsert({
        where: { id: 1 },
        update: {
          timezone,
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
          name: "Calendario test",
          timezone,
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
      });
      for (let dayOfWeek = 0; dayOfWeek < 7; dayOfWeek += 1) {
        await prisma.businessHour.create({
          data: { dayOfWeek, opensMinute: 8 * 60, closesMinute: 20 * 60 },
        });
      }

      const ownerId = randomUUID();
      await prisma.user.create({
        data: {
          id: ownerId,
          name: "Owner calendario",
          email: `owner-cal-${randomUUID().slice(0, 8)}@example.test`,
          emailVerified: true,
          role: "owner",
        },
      });
      const staffUserId = randomUUID();
      await prisma.user.create({
        data: {
          id: staffUserId,
          name: "Staff calendario",
          email: `staff-cal-${randomUUID().slice(0, 8)}@example.test`,
          emailVerified: true,
          role: "staff",
        },
      });

      const categoryA = await prisma.serviceCategory.create({
        data: { name: "Cat A", slug: `cat-a-${randomUUID().slice(0, 6)}` },
      });
      const categoryB = await prisma.serviceCategory.create({
        data: { name: "Cat B", slug: `cat-b-${randomUUID().slice(0, 6)}` },
      });
      const serviceA = await prisma.service.create({
        data: {
          name: "Servicio A",
          slug: `cal-a-${randomUUID().slice(0, 8)}`,
          durationMinutes: 30,
          priceCents: 3000,
          bufferBeforeMinutes: 5,
          bufferAfterMinutes: 10,
          categoryId: categoryA.id,
        },
      });
      const serviceB = await prisma.service.create({
        data: {
          name: "Servicio B",
          slug: `cal-b-${randomUUID().slice(0, 8)}`,
          durationMinutes: 45,
          priceCents: 4500,
          bufferAfterMinutes: 5,
          categoryId: categoryB.id,
        },
      });
      const resourceA = await prisma.resource.create({
        data: {
          name: "Cabina A",
          slug: `cabina-a-${randomUUID().slice(0, 8)}`,
          kind: "exclusive",
          capacity: 1,
          displayOrder: 1,
        },
      });
      const resourceB = await prisma.resource.create({
        data: {
          name: "Cabina B",
          slug: `cabina-b-${randomUUID().slice(0, 8)}`,
          kind: "exclusive",
          capacity: 1,
          displayOrder: 2,
        },
      });
      const resourceGroup = await prisma.resourceGroup.create({
        data: { name: "Cabinas", slug: `cabinas-${randomUUID().slice(0, 8)}` },
      });
      await prisma.resourceGroupMember.createMany({
        data: [
          { groupId: resourceGroup.id, resourceId: resourceA.id },
          { groupId: resourceGroup.id, resourceId: resourceB.id },
        ],
      });
      const serviceR = await prisma.service.create({
        data: {
          name: "Servicio con recurso",
          slug: `cal-r-${randomUUID().slice(0, 8)}`,
          durationMinutes: 30,
          priceCents: 2000,
          bufferAfterMinutes: 0,
          categoryId: categoryA.id,
        },
      });
      await prisma.serviceResourceRequirement.create({
        data: { serviceId: serviceR.id, groupId: resourceGroup.id, quantity: 1 },
      });
      const sharedResource = await prisma.resource.create({
        data: {
          name: "Lavabo compartido",
          slug: `lavabo-${randomUUID().slice(0, 8)}`,
          kind: "shared",
          capacity: 2,
          displayOrder: 3,
        },
      });
      const serviceShared = await prisma.service.create({
        data: {
          name: "Servicio compartido",
          slug: `cal-shared-${randomUUID().slice(0, 8)}`,
          durationMinutes: 60,
          priceCents: 1800,
          bufferAfterMinutes: 0,
        },
      });
      await prisma.serviceResourceRequirement.create({
        data: { serviceId: serviceShared.id, resourceId: sharedResource.id, quantity: 1 },
      });

      const staffA = await prisma.staff.create({
        data: {
          firstName: "Profesional",
          lastName: "A",
          userId: staffUserId,
          color: "#2563eb",
        },
      });
      const staffB = await prisma.staff.create({
        data: {
          firstName: "Profesional",
          lastName: "B",
          color: "#dc2626",
        },
      });
      await prisma.staffService.createMany({
        data: [
          { staffId: staffA.id, serviceId: serviceA.id },
          { staffId: staffA.id, serviceId: serviceB.id },
          { staffId: staffA.id, serviceId: serviceR.id },
          { staffId: staffB.id, serviceId: serviceA.id },
          { staffId: staffB.id, serviceId: serviceB.id },
        ],
      });
      const customerA = await prisma.customer.create({
        data: {
          firstName: "Cliente",
          lastName: "Uno",
          contacts: {
            create: [
              { type: "phone", value: "+34600111001", isPrimary: true },
              {
                type: "email",
                value: `cliente-cal-${randomUUID().slice(0, 8)}@example.test`,
                isPrimary: true,
              },
            ],
          },
        },
      });
      const customerB = await prisma.customer.create({
        data: {
          firstName: "Cliente",
          lastName: "Dos",
          contacts: {
            create: [
              { type: "phone", value: "+34600111002", isPrimary: true },
              {
                type: "email",
                value: `cliente-cal-${randomUUID().slice(0, 8)}@example.test`,
                isPrimary: true,
              },
            ],
          },
        },
      });

      const ownerActor = {
        id: ownerId,
        roles: ["owner"],
        permissions: [
          "calendar.view",
          "calendar.view_others",
          "calendar.manage",
          "booking.reschedule",
          "booking.manage",
        ],
      };
      const auditActor = {
        type: "admin" as const,
        userId: ownerId,
        role: "owner",
        staffId: null,
        requestId: null,
        channel: "panel",
      };

      const booking1 = await createBooking({
        customerId: customerA.id,
        staffId: staffA.id,
        serviceId: serviceA.id,
        startsAt: at(10 * 60),
        source: "manual",
        actor: { type: "admin", userId: ownerId, channel: "panel" },
      });
      const booking2 = await createBooking({
        customerId: customerB.id,
        staffId: staffB.id,
        serviceId: serviceB.id,
        startsAt: at(11 * 60),
        source: "manual",
        actor: { type: "admin", userId: ownerId, channel: "panel" },
      });
      const quoteR = await buildBookingQuote(prisma, {
        customerId: customerA.id,
        staffId: staffA.id,
        items: [{ serviceId: serviceR.id }],
        startsAt: at(14 * 60).toISOString(),
        source: "manual",
      });
      const bookingR = await confirmBookingQuote({ quote: quoteR, actor: auditActor });
      const resourceAllocationR = await prisma.resourceExclusiveAllocation.findFirstOrThrow({
        where: { bookingId: bookingR.id, releasedAt: null },
      });
      assert.equal(resourceAllocationR.resourceId, resourceA.id);

      const sharedBooking1 = await createResourceOnlyBooking({
        customerId: customerA.id,
        serviceId: serviceShared.id,
        startsAt: at(15 * 60),
        source: "manual",
        actor: auditActor,
      });
      const sharedBooking2 = await createResourceOnlyBooking({
        customerId: customerB.id,
        serviceId: serviceShared.id,
        startsAt: at(15 * 60),
        source: "manual",
        actor: auditActor,
      });
      // Fuerza una sobrecapacidad real (2+1 > capacidad 2) para el detector.
      assert.ok(sharedBooking2.id);
      const usage1 = await prisma.resourceSharedUsage.findFirstOrThrow({
        where: { bookingId: sharedBooking1.id, releasedAt: null },
      });
      await prisma.resourceSharedUsage.update({
        where: { id: usage1.id },
        data: { quantity: 2 },
      });

      await prisma.staffAbsence.create({
        data: {
          staffId: staffB.id,
          kind: "absence",
          startsAt: at(11 * 60 + 15),
          endsAt: at(11 * 60 + 45),
          notes: "Ausencia de prueba",
        },
      });
      await prisma.manualBlock.create({
        data: {
          staffId: staffB.id,
          startsAt: at(17 * 60),
          endsAt: at(17 * 60 + 30),
          reason: "Bloqueo de prueba",
        },
      });
      await prisma.businessClosure.create({
        data: {
          startsAt: at(18 * 60),
          endsAt: at(19 * 60),
          reason: "Cierre de prueba",
        },
      });
      await prisma.resourceBlock.create({
        data: {
          resourceId: resourceB.id,
          kind: "maintenance",
          startsAt: at(12 * 60 + 15),
          endsAt: at(12 * 60 + 45),
          reason: "Mantenimiento de prueba",
        },
      });
      await prisma.scheduleException.create({
        data: {
          scopeType: "BUSINESS",
          date: new Date(`${today.add({ days: 4 }).toString()}T00:00:00.000Z`),
          kind: "closed",
          reason: "Festivo de prueba",
          active: true,
        },
      });
      const session = await prisma.groupSession.create({
        data: {
          name: "Sesión grupal de prueba",
          serviceId: serviceA.id,
          staffId: staffA.id,
          startsAt: at(16 * 60),
          endsAt: at(17 * 60),
          capacityMin: 1,
          capacityMax: 4,
          priceMode: "per_place",
          priceCents: 2000,
          active: true,
        },
      });
      const enrollment = await prisma.groupSessionEnrollment.create({
        data: {
          sessionId: session.id,
          customerId: customerA.id,
          status: "confirmed",
          seatsCount: 2,
          totalPriceCents: 4000,
          createdAt: now,
          updatedAt: now,
        },
      });
      await prisma.groupSessionSeat.createMany({
        data: [
          {
            sessionId: session.id,
            enrollmentId: enrollment.id,
            seatNumber: 1,
            status: "booked",
            createdAt: now,
            updatedAt: now,
          },
          {
            sessionId: session.id,
            enrollmentId: enrollment.id,
            seatNumber: 2,
            status: "booked",
            createdAt: now,
            updatedAt: now,
          },
        ],
      });

      // --- Consulta multi-tipo y opciones ---
      const payload = await getCalendarPayload(ownerActor, {
        date,
        timezone,
        view: "week",
      });
      assert.equal(payload.timezone, timezone);
      assert.equal(payload.staffOptions.length, 2);
      assert.ok(payload.resourceOptions.length >= 3);
      assert.ok(payload.serviceOptions.length >= 4);
      assert.ok(payload.categoryOptions.length >= 2);
      const types = new Set(payload.events.map((event) => event.type));
      for (const type of [
        "booking",
        "group_session",
        "absence",
        "block",
        "closure",
        "resource_block",
        "schedule_exception",
        "conflict",
      ]) {
        assert.ok(types.has(type as never), `falta evento de tipo ${type}`);
      }
      const bookingEvent1 = payload.events.find(
        (event) => event.bookingId === booking1.id && event.type === "booking",
      );
      assert.ok(bookingEvent1);
      assert.match(bookingEvent1.description, /Margen 5 min antes \/ 10 min después/);
      assert.ok(!bookingEvent1.conflict);
      const bookingEvent2 = payload.events.find(
        (event) => event.bookingId === booking2.id && event.type === "booking",
      );
      assert.ok(bookingEvent2?.conflict);
      const conflictForBooking2 = payload.events.filter(
        (event) =>
          event.type === "conflict" &&
          event.bookingId === booking2.id &&
          /Ausencia/.test(event.title),
      );
      assert.ok(conflictForBooking2.length >= 1);
      const sharedBookingEvent = payload.events.find(
        (event) => event.type === "booking" && event.bookingId === sharedBooking1.id,
      );
      assert.ok(sharedBookingEvent?.conflict);
      const sessionEvent = payload.events.find((event) => event.type === "group_session");
      assert.ok(sessionEvent);
      assert.deepEqual(sessionEvent.capacity, { used: 2, max: 4 });

      // --- Filtros de servidor ---
      const onlyAbsence = await getCalendarPayload(ownerActor, {
        date,
        timezone,
        view: "week",
        filters: { type: "absence" },
      });
      assert.ok(onlyAbsence.events.length >= 1);
      assert.ok(onlyAbsence.events.every((event) => event.type === "absence"));

      const staffBOnly = await getCalendarPayload(ownerActor, {
        date,
        timezone,
        view: "week",
        filters: { staffId: staffB.id },
      });
      assert.ok(staffBOnly.events.some((event) => event.bookingId === booking2.id));
      assert.ok(staffBOnly.events.every((event) => !event.staffId || event.staffId === staffB.id));

      const categoryAOnly = await getCalendarPayload(ownerActor, {
        date,
        timezone,
        view: "week",
        filters: { categoryId: categoryA.id },
      });
      assert.ok(categoryAOnly.events.some((event) => event.bookingId === booking1.id));
      assert.ok(
        categoryAOnly.events.every(
          (event) => !event.categoryId || event.categoryId === categoryA.id,
        ),
      );

      const noSessions = await getCalendarPayload(ownerActor, {
        date,
        timezone,
        view: "week",
        filters: { includeSessions: false },
      });
      assert.ok(noSessions.events.every((event) => event.type !== "group_session"));

      const resourceFilter = await getCalendarPayload(ownerActor, {
        date,
        timezone,
        view: "week",
        filters: { resourceId: resourceA.id },
      });
      assert.ok(resourceFilter.events.some((event) => event.bookingId === bookingR.id));
      assert.ok(
        resourceFilter.events.every((event) =>
          (event.resourceIds ?? (event.resourceId ? [event.resourceId] : [])).includes(
            resourceA.id,
          ),
        ),
      );

      const staffTimeline = await getCalendarPayload(ownerActor, {
        date,
        timezone,
        view: "resource",
        filters: { timeline: "staff" },
      });
      assert.ok(staffTimeline.events.length > 0);
      assert.ok(
        staffTimeline.events.every(
          (event) => event.resourceId && event.resourceId === event.staffId,
        ),
      );

      const resourcesTimeline = await getCalendarPayload(ownerActor, {
        date,
        timezone,
        view: "resource",
        filters: { timeline: "resources" },
      });
      assert.ok(resourcesTimeline.events.length > 0);
      assert.ok(resourcesTimeline.events.every((event) => Boolean(event.resourceId)));
      assert.ok(
        resourcesTimeline.events.some(
          (event) =>
            event.bookingId === bookingR.id && event.resourceId === resourceA.id,
        ),
      );
      const sharedResourceEvent = resourcesTimeline.events.find(
        (event) =>
          event.type === "booking" &&
          event.bookingId === sharedBooking1.id &&
          event.capacity?.max === 2,
      );
      assert.ok(sharedResourceEvent);
      assert.ok(
        resourcesTimeline.events.some(
          (event) => event.type === "resource_block" && event.resourceId === resourceB.id,
        ),
      );

      // --- Permisos: staff sin view_others solo ve su agenda ---
      const staffActor = {
        id: staffUserId,
        roles: ["staff"],
        permissions: ["calendar.view", "booking.reschedule"],
      };
      const restrictedPayload = await getCalendarPayload(staffActor, {
        date,
        timezone,
        view: "week",
      });
      assert.deepEqual(
        restrictedPayload.staffOptions.map((member) => member.id),
        [staffA.id],
      );
      assert.ok(restrictedPayload.events.length > 0);
      assert.ok(
        restrictedPayload.events.every(
          (event) => !event.staffId || event.staffId === staffA.id,
        ),
      );
      assert.ok(!restrictedPayload.events.some((event) => event.bookingId === booking2.id));
      await assert.rejects(
        () =>
          getCalendarPayload(staffActor, {
            date,
            timezone,
            filters: { staffId: staffB.id },
          }),
        PermissionDeniedError,
      );
      const noPermissionPayload = await getCalendarPayload(
        { id: "none", permissions: [] },
        { date, timezone },
      );
      assert.equal(noPermissionPayload.events.length, 0);

      // --- Reschedule / change staff / resize ---
      const moved = await rescheduleCalendarBooking({
        bookingId: booking1.id,
        startsAt: at(12 * 60),
        actor: auditActor,
        now,
      });
      assert.equal(moved.noop, false);
      const movedBookingItem = await prisma.bookingItem.findFirstOrThrow({
        where: { bookingId: booking1.id, fulfillment: { not: "cancelled" } },
        orderBy: { order: "asc" },
      });
      assert.equal(movedBookingItem.startsAt.getTime(), at(12 * 60).getTime());
      assert.ok(
        await prisma.auditEvent.findFirst({
          where: {
            bookingId: booking1.id,
            eventType: "booking.terms_changed",
            reason: "Cambio de condiciones de la reserva",
          },
        }),
      );
      const noopMove = await rescheduleCalendarBooking({
        bookingId: booking1.id,
        startsAt: at(12 * 60),
        actor: auditActor,
        now,
      });
      assert.equal(noopMove.noop, true);

      const changedStaff = await changeCalendarBookingStaff({
        bookingId: booking1.id,
        staffId: staffB.id,
        actor: auditActor,
        now,
      });
      assert.equal(changedStaff.noop, false);
      const changedStaffItem = await prisma.bookingItem.findFirstOrThrow({
        where: { bookingId: booking1.id, fulfillment: { not: "cancelled" } },
        orderBy: { order: "asc" },
      });
      assert.equal(changedStaffItem.staffId, staffB.id);
      const sameStaff = await changeCalendarBookingStaff({
        bookingId: booking1.id,
        staffId: staffB.id,
        actor: auditActor,
        now,
      });
      assert.equal(sameStaff.noop, true);

      const resized = await resizeBookingItem({
        bookingId: booking1.id,
        durationMinutes: 45,
        actor: auditActor,
        now,
      });
      assert.equal(resized.noop, false);
      assert.equal(resized.booking.quoteHash, null);
      const resizedItem = await prisma.bookingItem.findFirstOrThrow({
        where: { bookingId: booking1.id, fulfillment: { not: "cancelled" } },
      });
      assert.equal(resizedItem.durationMinutes, 45);
      assert.equal(resizedItem.endsAt.getTime(), at(12 * 60 + 45).getTime());
      const resizedEnvelope = await prisma.bookingEnvelope.findUniqueOrThrow({
        where: { bookingId: booking1.id },
      });
      assert.equal(resizedEnvelope.envelopeUntil.getTime(), at(12 * 60 + 45 + 10).getTime());
      assert.ok(
        await prisma.notificationMessage.findFirst({
          where: { bookingId: booking1.id, kind: "booking_modified" },
        }),
      );

      // Resize en conflicto: otro profesional/booking ocupa la ampliación.
      const blockingBooking = await createBooking({
        customerId: customerB.id,
        staffId: staffA.id,
        serviceId: serviceA.id,
        startsAt: at(14 * 60 + 45),
        source: "manual",
        actor: { type: "admin", userId: ownerId, channel: "panel" },
      });
      const itemRBefore = await prisma.bookingItem.findFirstOrThrow({
        where: { bookingId: bookingR.id, fulfillment: { not: "cancelled" } },
      });
      await assert.rejects(
        () =>
          resizeBookingItem({
            bookingId: bookingR.id,
            durationMinutes: 60,
            actor: auditActor,
            now,
          }),
        (error: unknown) => error instanceof BookingError,
      );
      const itemRAfter = await prisma.bookingItem.findFirstOrThrow({
        where: { bookingId: bookingR.id, fulfillment: { not: "cancelled" } },
      });
      assert.equal(itemRAfter.endsAt.getTime(), itemRBefore.endsAt.getTime());
      assert.equal(itemRAfter.durationMinutes, 30);
      assert.ok(blockingBooking.id);

      // --- Cambio de recurso con lock/rollback y auditoría ---
      const changedResource = await changeCalendarBookingResource({
        bookingId: bookingR.id,
        resourceId: resourceB.id,
        actor: auditActor,
        now,
      });
      assert.equal(changedResource.noop, false);
      assert.equal(changedResource.resourceId, resourceB.id);
      assert.equal(changedResource.previousResourceId, resourceA.id);
      const oldAllocation = await prisma.resourceExclusiveAllocation.findUniqueOrThrow({
        where: { id: resourceAllocationR.id },
      });
      assert.ok(oldAllocation.releasedAt);
      const newAllocation = await prisma.resourceExclusiveAllocation.findFirstOrThrow({
        where: { bookingId: bookingR.id, resourceId: resourceB.id, releasedAt: null },
      });
      assert.ok(newAllocation.id);
      assert.ok(
        await prisma.auditEvent.findFirst({
          where: {
            bookingId: bookingR.id,
            eventType: "resource.allocated",
            reason: "Recurso de la reserva cambiado",
          },
        }),
      );
      const sameResource = await changeCalendarBookingResource({
        bookingId: bookingR.id,
        resourceId: resourceB.id,
        actor: auditActor,
        now,
      });
      assert.equal(sameResource.noop, true);

      const auditCountBefore = await prisma.auditEvent.count({
        where: { bookingId: bookingR.id, eventType: "resource.allocated" },
      });
      await prisma.resourceBlock.create({
        data: {
          resourceId: resourceA.id,
          kind: "block",
          startsAt: at(14 * 60),
          endsAt: at(15 * 60),
          reason: "Bloqueo conflicto recurso",
        },
      });
      await assert.rejects(
        () =>
          changeCalendarBookingResource({
            bookingId: bookingR.id,
            resourceId: resourceA.id,
            actor: auditActor,
            now,
          }),
        (error: unknown) => error instanceof BookingError,
      );
      const stillResourceB = await prisma.resourceExclusiveAllocation.findFirstOrThrow({
        where: { bookingId: bookingR.id, resourceId: resourceB.id, releasedAt: null },
      });
      assert.ok(stillResourceB.id);
      assert.equal(
        await prisma.resourceExclusiveAllocation.count({
          where: { bookingId: bookingR.id, resourceId: resourceA.id, releasedAt: null },
        }),
        0,
      );
      assert.equal(
        await prisma.auditEvent.count({
          where: { bookingId: bookingR.id, eventType: "resource.allocated" },
        }),
        auditCountBefore,
      );
    } finally {
      if (prismaClient) await prismaClient.$disconnect().catch(() => undefined);
      await admin
        .query(`DROP DATABASE IF EXISTS "${testDatabase}" WITH (FORCE)`)
        .catch(() => undefined);
      await admin.end();
      for (const key of envKeys) {
        const value = previousEnv[key];
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  },
);
