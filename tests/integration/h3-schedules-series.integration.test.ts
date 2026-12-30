import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Temporal } from "@js-temporal/polyfill";

import { resolveAuditActor } from "../../src/domain/audit";
import {
  assertQuoteAvailability,
  buildBookingQuote,
  confirmBookingQuote,
} from "../../src/domain/booking-quote";
import {
  analyzeScheduleImpact,
  createScheduleException,
  createScheduleRule,
  createScheduleSeason,
  deleteScheduleException,
  deleteScheduleRule,
  deleteScheduleSeason,
  loadEffectiveScheduleWindows,
  updateScheduleException,
  updateScheduleRule,
  updateScheduleSeason,
} from "../../src/domain/h3-schedules";
import {
  cancelSeriesOccurrences,
  createSeries,
  previewSeries,
  rescheduleSeriesOccurrence,
  rescheduleSeriesOccurrences,
} from "../../src/domain/series";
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
      autoConfirm: false,
      cancellationMinutes: 0,
      reschedulingMinutes: 0,
      seriesMaxOccurrences: 60,
      marginOverflowPolicy: "strict",
    },
    create: {
      id: 1,
      name: "H3 schedule test",
      timezone: "Europe/Madrid",
      slotMinutes: 15,
      minLeadMinutes: 0,
      maxLeadDays: 365,
      gapMinutes: 0,
      autoConfirm: false,
      seriesMaxOccurrences: 60,
      marginOverflowPolicy: "strict",
    },
  });
  const date = Temporal.PlainDate.from(
    new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10),
  ).toString();
  const dayOfWeek = Temporal.PlainDate.from(date).dayOfWeek % 7;
  for (let day = 0; day < 7; day += 1) {
    await prisma.businessHour.create({
      data: { dayOfWeek: day, opensMinute: 8 * 60, closesMinute: 20 * 60 },
    });
  }
  const service = await prisma.service.create({
    data: {
      name: `Series ${suffix}`,
      slug: `series-${suffix}`,
      priceCents: 2500,
      durationMinutes: 30,
      bufferBeforeMinutes: 0,
      bufferAfterMinutes: 0,
    },
    select: { id: true },
  });
  const staff = await prisma.staff.create({
    data: {
      firstName: "Serie",
      lastName: suffix,
    },
    select: { id: true },
  });
  await prisma.staffService.create({
    data: { staffId: staff.id, serviceId: service.id, enabled: true },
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
            value: `series-${suffix}@example.test`,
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
      name: "Owner series",
      email: `owner-series-${suffix}@example.test`,
      emailVerified: true,
      role: "owner",
    },
    select: { id: true },
  });
  const actor = await resolveAuditActor(prisma, {
    actorUserId: owner.id,
    channel: "panel",
  });
  const cleanup = async () => {
    const series = await prisma.series.findMany({
      where: { customerId: customer.id },
      select: { id: true },
    });
    const bookings = await prisma.booking.findMany({
      where: {
        OR: [
          { items: { some: { staffId: staff.id } } },
          { customerId: customer.id },
          ...(series.length > 0
            ? [{ seriesId: { in: series.map((row) => row.id) } }]
            : []),
        ],
      },
      select: { id: true },
    });
    if (bookings.length > 0) {
      await prisma.booking.deleteMany({
        where: { id: { in: bookings.map((row) => row.id) } },
      });
    }
    if (series.length > 0) {
      await prisma.series.deleteMany({
        where: { id: { in: series.map((row) => row.id) } },
      });
    }
    await prisma.groupSession.deleteMany({ where: { serviceId: service.id } });
    await prisma.scheduleRule.deleteMany({
      where: { OR: [{ staffId: staff.id }, { scopeType: "BUSINESS" }] },
    });
    await prisma.scheduleSeason.deleteMany({
      where: { OR: [{ staffId: staff.id }, { scopeType: "BUSINESS" }] },
    });
    await prisma.scheduleException.deleteMany({
      where: { OR: [{ staffId: staff.id }, { scopeType: "BUSINESS" }] },
    });
    await prisma.staff.deleteMany({ where: { id: staff.id } });
    await prisma.service.deleteMany({ where: { id: service.id } });
    await prisma.customer.deleteMany({ where: { id: customer.id } });
    await prisma.user.deleteMany({ where: { id: owner.id } });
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
  return { suffix, date, dayOfWeek, serviceId: service.id, staffId: staff.id, customerId: customer.id, owner, actor, cleanup };
}

test("H3 horarios: regla, temporada y excepción de fecha; impacto detectado sin tocar reservas", async () => {
  const f = await setup();
  try {
    const rule = await createScheduleRule({
      scopeType: "STAFF",
      staffId: f.staffId,
      dayOfWeek: f.dayOfWeek,
      opensMinute: 10 * 60,
      closesMinute: 14 * 60,
      actorUserId: f.owner.id,
    });
    assert.ok(rule.id);
    let windows = await loadEffectiveScheduleWindows(prisma, {
      date: f.date,
      timezone: "Europe/Madrid",
      staffId: f.staffId,
    });
    assert.equal(windows.length, 1);
    assert.equal(windows[0]!.start.toISOString(), localTimeToInstant(f.date, 600, "Europe/Madrid").toISOString());

    await createScheduleSeason({
      name: "Temporada",
      scopeType: "STAFF",
      staffId: f.staffId,
      startsOn: f.date,
      endsOn: f.date,
      weekly: [{ dayOfWeek: f.dayOfWeek, opensMinute: 660, closesMinute: 780 }],
      actorUserId: f.owner.id,
    });
    windows = await loadEffectiveScheduleWindows(prisma, {
      date: f.date,
      timezone: "Europe/Madrid",
      staffId: f.staffId,
    });
    assert.equal(windows[0]!.start.toISOString(), localTimeToInstant(f.date, 660, "Europe/Madrid").toISOString());

    await createScheduleException({
      scopeType: "STAFF",
      staffId: f.staffId,
      date: f.date,
      kind: "open",
      opensMinute: 690,
      closesMinute: 750,
      reason: "Apertura puntual autorizada",
      actorUserId: f.owner.id,
    });
    windows = await loadEffectiveScheduleWindows(prisma, {
      date: f.date,
      timezone: "Europe/Madrid",
      staffId: f.staffId,
    });
    assert.equal(windows[0]!.start.toISOString(), localTimeToInstant(f.date, 690, "Europe/Madrid").toISOString());
    assert.equal(windows[0]!.end.toISOString(), localTimeToInstant(f.date, 750, "Europe/Madrid").toISOString());

    // Reserva dentro de la excepción positiva.
    const quote = await buildBookingQuote(prisma, {
      customerId: f.customerId,
      staffId: f.staffId,
      items: [{ serviceId: f.serviceId, quantity: 1 }],
      startsAt: localTimeToInstant(f.date, 690, "Europe/Madrid").toISOString(),
      source: "manual",
    });
    await assert.doesNotReject(() => assertQuoteAvailability(prisma, quote, new Date()));
    const booking = await confirmBookingQuote({ quote, actor: f.actor });
    const before = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    const beforeItem = await prisma.bookingItem.findFirstOrThrow({
      where: { bookingId: booking.id },
      orderBy: [{ order: "asc" }, { id: "asc" }],
    });
    assert.equal(before.commercialStatus, "pending");
    assert.equal(before.fulfillmentStatus, "scheduled");

    // Cerrar el día afecta a la reserva existente: solo análisis, sin mutarla.
    await createScheduleException({
      scopeType: "STAFF",
      staffId: f.staffId,
      date: f.date,
      kind: "closed",
      reason: "Cierre sobrevenido",
      actorUserId: f.owner.id,
    });
    const impact = await analyzeScheduleImpact({
      date: f.date,
      timezone: "Europe/Madrid",
      staffId: f.staffId,
      now: new Date(),
    });
    assert.ok(impact.impacted.some((row) => row.bookingId === booking.id));
    const after = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    const afterItem = await prisma.bookingItem.findUniqueOrThrow({
      where: { id: beforeItem.id },
    });
    assert.equal(afterItem.startsAt.getTime(), beforeItem.startsAt.getTime());
    assert.equal(after.commercialStatus, "pending");
    assert.equal(after.fulfillmentStatus, "scheduled");
  } finally {
    await f.cleanup();
  }
});

test("BC-AVL-01 gestión: editar y eliminar reglas, temporadas y excepciones con auditoría y permisos", async () => {
  const f = await setup();
  const limited = await prisma.user.create({
    data: {
      id: randomUUID(),
      name: "Limited schedule user",
      email: `limited-schedule-${f.suffix}@example.test`,
      emailVerified: true,
      role: "staff",
    },
    select: { id: true },
  });
  try {
    const rule = await createScheduleRule({
      scopeType: "STAFF",
      staffId: f.staffId,
      dayOfWeek: f.dayOfWeek,
      opensMinute: 10 * 60,
      closesMinute: 14 * 60,
      actorUserId: f.owner.id,
    });
    await assert.rejects(
      () =>
        updateScheduleRule({
          id: rule.id,
          scopeType: "BUSINESS",
          dayOfWeek: f.dayOfWeek,
          opensMinute: 9 * 60,
          closesMinute: 12 * 60,
          actorUserId: limited.id,
        }),
      /permiso|permission/i,
    );
    const updatedRule = await updateScheduleRule({
      id: rule.id,
      scopeType: "BUSINESS",
      dayOfWeek: f.dayOfWeek,
      opensMinute: 9 * 60,
      closesMinute: 13 * 60,
      active: false,
      actorUserId: f.owner.id,
    });
    assert.equal(updatedRule.scopeType, "BUSINESS");
    assert.equal(updatedRule.staffId, null);
    assert.equal(updatedRule.opensMinute, 9 * 60);
    assert.equal(updatedRule.closesMinute, 13 * 60);
    assert.equal(updatedRule.active, false);
    assert.ok(
      await prisma.auditEvent.count({
        where: { entityType: "ScheduleRule", entityId: rule.id, eventType: "schedule.updated" },
      }) >= 1,
    );
    await deleteScheduleRule({ id: rule.id, actorUserId: f.owner.id });
    assert.equal(await prisma.scheduleRule.findUnique({ where: { id: rule.id } }), null);

    const season = await createScheduleSeason({
      name: "Temporada gestión",
      scopeType: "STAFF",
      staffId: f.staffId,
      startsOn: f.date,
      endsOn: f.date,
      weekly: [{ dayOfWeek: f.dayOfWeek, opensMinute: 660, closesMinute: 780 }],
      actorUserId: f.owner.id,
    });
    const updatedSeason = await updateScheduleSeason({
      id: season.id,
      name: "Temporada gestión editada",
      scopeType: "STAFF",
      staffId: f.staffId,
      startsOn: f.date,
      endsOn: f.date,
      weekly: [
        { dayOfWeek: f.dayOfWeek, opensMinute: 600, closesMinute: 720 },
        { dayOfWeek: f.dayOfWeek, opensMinute: 900, closesMinute: 1020 },
      ],
      active: false,
      actorUserId: f.owner.id,
    });
    assert.equal(updatedSeason.name, "Temporada gestión editada");
    assert.equal(updatedSeason.active, false);
    assert.equal(Array.isArray(updatedSeason.weekly) ? updatedSeason.weekly.length : 0, 2);
    assert.ok(
      await prisma.auditEvent.count({
        where: { entityType: "ScheduleSeason", entityId: season.id, eventType: "schedule.updated" },
      }) >= 1,
    );
    await deleteScheduleSeason({ id: season.id, actorUserId: f.owner.id });
    assert.equal(await prisma.scheduleSeason.findUnique({ where: { id: season.id } }), null);

    const exception = await createScheduleException({
      scopeType: "STAFF",
      staffId: f.staffId,
      date: f.date,
      kind: "closed",
      reason: "Cierre puntual",
      actorUserId: f.owner.id,
    });
    const updatedException = await updateScheduleException({
      id: exception.id,
      scopeType: "STAFF",
      staffId: f.staffId,
      date: f.date,
      kind: "open",
      opensMinute: 690,
      closesMinute: 750,
      reason: "Apertura puntual editada",
      active: true,
      actorUserId: f.owner.id,
    });
    assert.equal(updatedException.kind, "open");
    assert.equal(updatedException.opensMinute, 690);
    assert.equal(updatedException.closesMinute, 750);
    assert.equal(updatedException.reason, "Apertura puntual editada");
    assert.ok(
      await prisma.auditEvent.count({
        where: { entityType: "ScheduleException", entityId: exception.id, eventType: "schedule.updated" },
      }) >= 2,
    );
    await deleteScheduleException({ id: exception.id, actorUserId: f.owner.id });
    assert.equal(await prisma.scheduleException.findUnique({ where: { id: exception.id } }), null);
  } finally {
    await prisma.user.deleteMany({ where: { id: limited.id } });
    await f.cleanup();
  }
});

test("H3 series: creación atómica todo-o-nada, occurrenceKey único y rollback ante conflicto", async () => {
  const f = await setup();
  try {
    const startDate = Temporal.PlainDate.from(f.date);
    const d1 = startDate.toString();
    const d2 = startDate.add({ days: 7 }).toString();
    const d4 = startDate.add({ days: 21 }).toString();
    const d5 = startDate.add({ days: 28 }).toString();
    const d6 = startDate.add({ days: 35 }).toString();

    const preview = await previewSeries({
      customerId: f.customerId,
      serviceId: f.serviceId,
      staffId: f.staffId,
      frequency: "weekly",
      startDate: d1,
      count: 3,
      timeOfDayMinute: 10 * 60,
    });
    assert.equal(preview.occurrences.length, 3);
    assert.equal(preview.available, 3);
    assert.equal(preview.conflicts, 0);

    const created = await createSeries({
      customerId: f.customerId,
      serviceId: f.serviceId,
      staffId: f.staffId,
      frequency: "weekly",
      startDate: d1,
      count: 3,
      timeOfDayMinute: 10 * 60,
      actorUserId: f.owner.id,
    });
    assert.equal(created.bookingIds.length, 3);
    const bookings = await prisma.booking.findMany({
      where: { seriesId: created.series.id },
      include: {
        items: {
          orderBy: [{ order: "asc" }, { id: "asc" }],
          select: { startsAt: true },
        },
      },
    });
    bookings.sort(
      (left, right) =>
        (left.items[0]?.startsAt.getTime() ?? 0) -
        (right.items[0]?.startsAt.getTime() ?? 0),
    );
    assert.equal(bookings.length, 3);
    assert.equal(new Set(bookings.map((row) => row.occurrenceKey)).size, 3);
    assert.ok(bookings.every((row) => row.seriesId === created.series.id));
    assert.equal(bookings[1]!.occurrenceKey, `${created.series.id}:${d2}`);

    // Segunda serie en conflicto: falla y no deja ninguna ocurrencia parcial.
    const beforeSeries = await prisma.series.count();
    const beforeBookings = await prisma.booking.count();
    await assert.rejects(() =>
      createSeries({
        customerId: f.customerId,
        serviceId: f.serviceId,
        staffId: f.staffId,
        frequency: "weekly",
        startDate: d1,
        count: 2,
        timeOfDayMinute: 10 * 60,
        actorUserId: f.owner.id,
      }),
    );
    assert.equal(await prisma.series.count(), beforeSeries);
    assert.equal(await prisma.booking.count(), beforeBookings);

    // Conflicto solo en la primera fecha excluida explícitamente: materializa la segunda.
    const singleQuote = await buildBookingQuote(prisma, {
      customerId: f.customerId,
      staffId: f.staffId,
      items: [{ serviceId: f.serviceId, quantity: 1 }],
      startsAt: localTimeToInstant(d4, 10 * 60, "Europe/Madrid").toISOString(),
      source: "manual",
    });
    const conflictBooking = await confirmBookingQuote({
      quote: singleQuote,
      actor: f.actor,
    });
    assert.ok(conflictBooking.id);
    const withSkip = await createSeries({
      customerId: f.customerId,
      serviceId: f.serviceId,
      staffId: f.staffId,
      frequency: "weekly",
      startDate: d4,
      count: 2,
      timeOfDayMinute: 10 * 60,
      skipDates: [d4],
      actorUserId: f.owner.id,
    });
    assert.equal(withSkip.bookingIds.length, 1);
    const skippedBooking = await prisma.booking.findUniqueOrThrow({
      where: { id: withSkip.bookingIds[0]! },
    });
    assert.equal(skippedBooking.occurrenceKey, `${withSkip.series.id}:${d5}`);
    // Sin exclusión explícita la misma serie habría fallado (rollback comprobado).

    // Reprogramar una ocurrencia futura actualiza su occurrenceKey de forma estable.
    const rescheduled = await rescheduleSeriesOccurrence({
      bookingId: bookings[1]!.id,
      startsAt: localTimeToInstant(d6, 10 * 60, "Europe/Madrid"),
      actorUserId: f.owner.id,
    });
    assert.equal(rescheduled.id, bookings[1]!.id);
    const moved = await prisma.booking.findUniqueOrThrow({ where: { id: bookings[1]!.id } });
    const movedItem = await prisma.bookingItem.findFirstOrThrow({
      where: { bookingId: moved.id },
      orderBy: [{ order: "asc" }, { id: "asc" }],
    });
    assert.equal(
      movedItem.startsAt.getTime(),
      localTimeToInstant(d6, 10 * 60, "Europe/Madrid").getTime(),
    );
    assert.equal(moved.occurrenceKey, `${created.series.id}:${d6}`);
    assert.equal(moved.seriesId, created.series.id);

    // Serie de apoyo para cancelar "following" (12:00, libre de la serie de 10:00).
    const seriesForFollowing = await createSeries({
      customerId: f.customerId,
      serviceId: f.serviceId,
      staffId: f.staffId,
      frequency: "weekly",
      startDate: d1,
      count: 3,
      timeOfDayMinute: 12 * 60,
      actorUserId: f.owner.id,
    });
    const followingBookings = await prisma.booking.findMany({
      where: { seriesId: seriesForFollowing.series.id },
      include: {
        items: {
          orderBy: [{ order: "asc" }, { id: "asc" }],
          select: { startsAt: true },
        },
      },
    });
    followingBookings.sort(
      (left, right) =>
        (left.items[0]?.startsAt.getTime() ?? 0) -
        (right.items[0]?.startsAt.getTime() ?? 0),
    );
    const followingResult = await cancelSeriesOccurrences({
      seriesId: seriesForFollowing.series.id,
      mode: "following",
      bookingId: followingBookings[1]!.id,
      actorUserId: f.owner.id,
      reason: "Cambio de horario del profesional",
    });
    assert.equal(followingResult.cancelledBookingIds.length, 2);
    const followingStatuses = await prisma.booking.findMany({
      where: { seriesId: seriesForFollowing.series.id },
      orderBy: { occurrenceKey: "asc" },
      select: {
        id: true,
        occurrenceKey: true,
        commercialStatus: true,
        fulfillmentStatus: true,
      },
    });
    assert.equal(
      followingStatuses[0]!.commercialStatus !== "cancelled",
      true,
    );
    assert.equal(followingStatuses[1]!.commercialStatus, "cancelled");
    assert.equal(followingStatuses[1]!.fulfillmentStatus, "cancelled");
    assert.equal(followingStatuses[2]!.commercialStatus, "cancelled");
    assert.equal(followingStatuses[2]!.fulfillmentStatus, "cancelled");

    // Pasado inmutable: aunque una ocurrencia haya quedado en el pasado,
    // no se cancela ni se modifica; "all" solo afecta a las futuras.
    await prisma.bookingItem.updateMany({
      where: { bookingId: bookings[0]!.id },
      data: {
        startsAt: new Date(Date.now() - 86_400_000),
        endsAt: new Date(Date.now() - 86_400_000 + 1_800_000),
      },
    });
    await assert.rejects(() =>
      cancelSeriesOccurrences({
        seriesId: created.series.id,
        mode: "this",
        bookingId: bookings[0]!.id,
        actorUserId: f.owner.id,
        reason: "Intento sobre pasado",
      }),
    );
    const allResult = await cancelSeriesOccurrences({
      seriesId: created.series.id,
      mode: "all",
      actorUserId: f.owner.id,
      reason: "Cancelación de la serie",
    });
    assert.equal(allResult.cancelledBookingIds.includes(bookings[0]!.id), false);
    assert.equal(allResult.cancelledBookingIds.includes(bookings[1]!.id), true);
    assert.equal(allResult.cancelledBookingIds.includes(bookings[2]!.id), true);
    const pastRow = await prisma.booking.findUniqueOrThrow({ where: { id: bookings[0]!.id } });
    assert.notEqual(pastRow.commercialStatus, "cancelled");
    assert.notEqual(pastRow.fulfillmentStatus, "cancelled");
    assert.equal(allResult.series.status, "completed");

    // Límite configurado del negocio (seriesMaxOccurrences) se respeta.
    await prisma.businessSettings.update({
      where: { id: 1 },
      data: { seriesMaxOccurrences: 2 },
    });
    await assert.rejects(() =>
      previewSeries({
        customerId: f.customerId,
        serviceId: f.serviceId,
        staffId: f.staffId,
        frequency: "daily",
        startDate: d1,
        count: 3,
        timeOfDayMinute: 14 * 60,
      }),
    );
  } finally {
    await f.cleanup();
  }
});

test("H3 series de sesiones: materializa GroupSession atómicas y cancela respetando pasado", async () => {
  const f = await setup();
  try {
    const startDate = Temporal.PlainDate.from(f.date);
    const d1 = startDate.toString();
    const preview = await previewSeries({
      customerId: f.customerId,
      serviceId: f.serviceId,
      frequency: "weekly",
      startDate: d1,
      count: 2,
      timeOfDayMinute: 16 * 60,
      session: {
        name: `Sesión serie ${f.suffix}`,
        capacityMax: 5,
        capacityMin: 2,
        priceMode: "per_place",
        priceCents: 1200,
        durationMinutes: 45,
        visibility: "open",
      },
    });
    assert.equal(preview.available, 2);
    assert.equal(preview.conflicts, 0);
    const created = await createSeries({
      customerId: f.customerId,
      serviceId: f.serviceId,
      frequency: "weekly",
      startDate: d1,
      count: 2,
      timeOfDayMinute: 16 * 60,
      session: {
        name: `Sesión serie ${f.suffix}`,
        capacityMax: 5,
        capacityMin: 2,
        priceMode: "per_place",
        priceCents: 1200,
        durationMinutes: 45,
        visibility: "open",
      },
      actorUserId: f.owner.id,
    });
    assert.equal(created.sessionIds.length, 2);
    assert.equal(created.bookingIds.length, 0);
    const sessions = await prisma.groupSession.findMany({
      where: { id: { in: created.sessionIds } },
      orderBy: { startsAt: "asc" },
    });
    assert.equal(sessions.length, 2);
    assert.equal(sessions[0]!.capacityMax, 5);
    assert.equal(sessions[0]!.endsAt.getTime() - sessions[0]!.startsAt.getTime(), 45 * 60_000);
    assert.equal(sessions[1]!.name, `Sesión serie ${f.suffix}`);
    assert.equal(
      await prisma.booking.count({ where: { seriesId: created.series.id } }),
      0,
    );
    // Una ocurrencia pasada no se cancela; la futura sí.
    await prisma.groupSession.update({
      where: { id: sessions[0]!.id },
      data: {
        startsAt: new Date(Date.now() - 86_400_000),
        endsAt: new Date(Date.now() - 86_400_000 + 45 * 60_000),
      },
    });
    const cancelled = await cancelSeriesOccurrences({
      seriesId: created.series.id,
      mode: "all",
      actorUserId: f.owner.id,
      reason: "Cancelación serie de sesiones",
    });
    assert.deepEqual(cancelled.cancelledSessionIds, [sessions[1]!.id]);
    const after = await prisma.groupSession.findMany({
      where: { id: { in: created.sessionIds } },
      orderBy: { startsAt: "asc" },
    });
    assert.equal(after.find((row) => row.id === sessions[0]!.id)!.active, true);
    assert.equal(after.find((row) => row.id === sessions[1]!.id)!.active, false);
    assert.equal(cancelled.series.status, "completed");
  } finally {
    await f.cleanup();
  }
});


test("BC-CIERRE-C series: reprograma esta/siguientes/todas y revierte conflicto", async () => {
  const f = await setup();
  try {
    const start = Temporal.PlainDate.from(f.date);
    const d1 = start.toString();
    const d2 = start.add({ days: 7 }).toString();
    const d3 = start.add({ days: 14 }).toString();
    const created = await createSeries({
      customerId: f.customerId,
      serviceId: f.serviceId,
      staffId: f.staffId,
      frequency: "weekly",
      startDate: d1,
      count: 3,
      timeOfDayMinute: 10 * 60,
      actorUserId: f.owner.id,
    });
    assert.equal(created.bookingIds.length, 3);
    const initialBookings = await prisma.booking.findMany({
      where: { seriesId: created.series.id },
      include: {
        items: { orderBy: [{ order: "asc" }, { id: "asc" }], select: { startsAt: true } },
      },
    });
    initialBookings.sort(
      (left, right) =>
        (left.items[0]?.startsAt.getTime() ?? 0) -
        (right.items[0]?.startsAt.getTime() ?? 0),
    );
    assert.equal(initialBookings.length, 3);
    const first = initialBookings[0]!;
    const second = initialBookings[1]!;
    const third = initialBookings[2]!;

    // Reprogramar "siguientes" (segunda y tercera) +1 día manteniendo la hora.
    const nextSecond = localTimeToInstant(
      start.add({ days: 8 }).toString(),
      10 * 60,
      "Europe/Madrid",
    );
    const following = await rescheduleSeriesOccurrences({
      seriesId: created.series.id,
      bookingId: second.id,
      mode: "following",
      startsAt: nextSecond,
      actorUserId: f.owner.id,
    });
    assert.equal(following.movedBookingIds.length, 2);
    assert.equal(following.movedBookingIds.includes(second.id), true);
    assert.equal(following.movedBookingIds.includes(third.id), true);
    const afterFollowing = await prisma.booking.findMany({
      where: { id: { in: created.bookingIds } },
      include: {
        items: { orderBy: [{ order: "asc" }, { id: "asc" }], select: { startsAt: true } },
      },
    });
    const byId = new Map(afterFollowing.map((row) => [row.id, row]));
    assert.equal(
      byId.get(first.id)!.items[0]!.startsAt.getTime(),
      localTimeToInstant(d1, 10 * 60, "Europe/Madrid").getTime(),
    );
    assert.equal(
      byId.get(second.id)!.items[0]!.startsAt.getTime(),
      localTimeToInstant(
        start.add({ days: 8 }).toString(),
        10 * 60,
        "Europe/Madrid",
      ).getTime(),
    );
    assert.equal(
      byId.get(third.id)!.items[0]!.startsAt.getTime(),
      localTimeToInstant(
        start.add({ days: 15 }).toString(),
        10 * 60,
        "Europe/Madrid",
      ).getTime(),
    );
    assert.equal(
      byId.get(third.id)!.occurrenceKey,
      `${created.series.id}:${start.add({ days: 15 }).toString()}`,
    );

    // Reprogramar "todas las futuras" +1 hora desde la primera.
    const all = await rescheduleSeriesOccurrences({
      seriesId: created.series.id,
      bookingId: first.id,
      mode: "all",
      startsAt: localTimeToInstant(d1, 11 * 60, "Europe/Madrid"),
      actorUserId: f.owner.id,
    });
    assert.equal(all.movedBookingIds.length, 3);
    const afterAll = await prisma.booking.findMany({
      where: { id: { in: created.bookingIds } },
      include: {
        items: { orderBy: [{ order: "asc" }, { id: "asc" }], select: { startsAt: true } },
      },
    });
    const byIdAll = new Map(afterAll.map((row) => [row.id, row]));
    assert.equal(
      byIdAll.get(first.id)!.items[0]!.startsAt.getTime(),
      localTimeToInstant(d1, 11 * 60, "Europe/Madrid").getTime(),
    );
    assert.equal(
      byIdAll.get(second.id)!.items[0]!.startsAt.getTime(),
      localTimeToInstant(
        start.add({ days: 8 }).toString(),
        11 * 60,
        "Europe/Madrid",
      ).getTime(),
    );
    assert.equal(byIdAll.get(third.id)!.occurrenceKey, `${created.series.id}:${start.add({ days: 15 }).toString()}`);

    // Conflicto externo: la transacción revierte y conserva fechas/claves.
    const clash = await buildBookingQuote(prisma, {
      customerId: f.customerId,
      staffId: f.staffId,
      items: [{ serviceId: f.serviceId, quantity: 1 }],
      startsAt: localTimeToInstant(d2, 11 * 60, "Europe/Madrid").toISOString(),
      source: "manual",
    });
    const clashBooking = await confirmBookingQuote({
      quote: clash,
      actor: f.actor,
    });
    const beforeConflict = await prisma.booking.findUniqueOrThrow({
      where: { id: second.id },
      include: { items: { orderBy: [{ order: "asc" }], select: { startsAt: true } } },
    });
    await assert.rejects(
      () =>
        rescheduleSeriesOccurrences({
          seriesId: created.series.id,
          bookingId: second.id,
          mode: "this",
          startsAt: localTimeToInstant(d2, 11 * 60, "Europe/Madrid"),
          actorUserId: f.owner.id,
        }),
      /solapa|conflicto|ocupad|disponible/i,
    );
    const afterConflict = await prisma.booking.findUniqueOrThrow({
      where: { id: second.id },
      include: { items: { orderBy: [{ order: "asc" }], select: { startsAt: true } } },
    });
    assert.equal(
      afterConflict.items[0]!.startsAt.getTime(),
      beforeConflict.items[0]!.startsAt.getTime(),
    );
    assert.equal(afterConflict.occurrenceKey, beforeConflict.occurrenceKey);
    void clashBooking;
    void d3;
  } finally {
    await f.cleanup();
  }
});

test("BC-CIERRE-C series de sesiones: reprogramación de esta/siguientes/todas", async () => {
  const f = await setup();
  try {
    const start = Temporal.PlainDate.from(f.date);
    const d1 = start.toString();
    const created = await createSeries({
      customerId: f.customerId,
      serviceId: f.serviceId,
      frequency: "weekly",
      startDate: d1,
      count: 2,
      timeOfDayMinute: 16 * 60,
      session: {
        name: `Sesión reprogramable ${f.suffix}`,
        capacityMax: 5,
        priceMode: "per_place",
        priceCents: 1200,
        durationMinutes: 45,
        visibility: "open",
      },
      actorUserId: f.owner.id,
    });
    const sessions = await prisma.groupSession.findMany({
      where: { id: { in: created.sessionIds } },
      orderBy: { startsAt: "asc" },
    });
    assert.equal(sessions.length, 2);
    const result = await rescheduleSeriesOccurrences({
      seriesId: created.series.id,
      occurrenceDate: d1,
      mode: "following",
      startsAt: localTimeToInstant(
        start.add({ days: 2 }).toString(),
        17 * 60,
        "Europe/Madrid",
      ),
      actorUserId: f.owner.id,
    });
    assert.equal(result.movedSessionIds.length, 2);
    const moved = await prisma.groupSession.findMany({
      where: { id: { in: created.sessionIds } },
      orderBy: { startsAt: "asc" },
    });
    assert.equal(
      moved[0]!.startsAt.getTime(),
      localTimeToInstant(start.add({ days: 2 }).toString(), 17 * 60, "Europe/Madrid").getTime(),
    );
    assert.equal(
      moved[1]!.startsAt.getTime(),
      localTimeToInstant(start.add({ days: 9 }).toString(), 17 * 60, "Europe/Madrid").getTime(),
    );
    assert.equal(moved[0]!.endsAt.getTime() - moved[0]!.startsAt.getTime(), 45 * 60_000);
    const series = await prisma.series.findUniqueOrThrow({ where: { id: created.series.id } });
    const config = series.config as { sessions?: Array<{ date: string; sessionId: string }> };
    assert.equal(config.sessions!.length, 2);
    assert.equal(
      config.sessions!.some((entry) => entry.date === start.add({ days: 2 }).toString()),
      true,
    );
  } finally {
    await f.cleanup();
  }
});
