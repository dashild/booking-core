import assert from "node:assert/strict";
import test from "node:test";

import {
  calendarEventMatchesFilters,
  detectSharedCapacityConflicts,
  validateCalendarFilters,
} from "../../src/domain/calendar-data";
import { BookingError } from "../../src/domain/booking-error";
import {
  getCalendarFetchRange,
  getCalendarRange,
  getCalendarViewRange,
  parseCalendarDate,
  parseCalendarView,
} from "../../src/domain/calendar";
import { EXTRA_CALENDARS, type CalendarEventDto } from "../../src/domain/calendar-events";
import { PermissionDeniedError } from "../../src/domain/rbac";

test("calendario: vista resource y rangos DST conservan días locales exactos", () => {
  assert.equal(parseCalendarView("resource"), "resource");
  assert.equal(parseCalendarView(["week"]), "week");
  assert.equal(parseCalendarView("otra"), "day");
  assert.equal(
    parseCalendarDate("2026-03-29", "Europe/Madrid", new Date("2026-03-29T10:00:00Z")),
    "2026-03-29",
  );
  assert.equal(
    parseCalendarDate("no-es-fecha", "Europe/Madrid", new Date("2026-03-29T22:30:00Z")),
    "2026-03-30",
  );

  const resourceRange = getCalendarRange("resource", "2026-03-29", "Europe/Madrid");
  const dayRange = getCalendarRange("day", "2026-03-29", "Europe/Madrid");
  assert.deepEqual(resourceRange.days, ["2026-03-29"]);
  assert.equal(resourceRange.start.toISOString(), dayRange.start.toISOString());
  assert.equal(resourceRange.end.toISOString(), dayRange.end.toISOString());
  assert.equal(dayRange.start.toISOString(), "2026-03-28T23:00:00.000Z");
  assert.equal(dayRange.end.toISOString(), "2026-03-29T22:00:00.000Z");
  assert.equal(dayRange.end.getTime() - dayRange.start.getTime(), 23 * 3_600_000);

  const autumnRange = getCalendarRange("week", "2026-10-25", "Europe/Madrid");
  assert.equal(autumnRange.start.toISOString(), "2026-10-18T22:00:00.000Z");
  assert.equal(autumnRange.end.toISOString(), "2026-10-25T23:00:00.000Z");
  assert.equal(autumnRange.end.getTime() - autumnRange.start.getTime(), 169 * 3_600_000);

  const springDay = getCalendarViewRange("resource", "2026-03-29", "Europe/Madrid");
  assert.equal(springDay.fetchStart.toISOString(), "2026-03-27T23:00:00.000Z");
  assert.equal(springDay.fetchEnd.toISOString(), "2026-03-30T22:00:00.000Z");

  const fetched = getCalendarFetchRange("2026-03-29", "Europe/Madrid");
  assert.ok(fetched.start.getTime() < springDay.fetchStart.getTime());
  assert.ok(fetched.end.getTime() > springDay.fetchEnd.getTime());
  assert.ok(EXTRA_CALENDARS.some((entry) => entry.id === "conflict"));
});

test("calendario: filtros validados contra opciones accesibles y permisos propios", () => {
  const staffOptions = [
    { id: "staff-1", firstName: "Ana", lastName: "Uno", color: "#111111" },
    { id: "staff-2", firstName: "Luis", lastName: "Dos", color: "#222222" },
  ];
  const options = {
    staffOptions,
    resourceOptions: [
      {
        id: "res-1",
        name: "Cabina 1",
        slug: "cabina-1",
        kind: "exclusive" as const,
        capacity: 1,
        color: "#333333",
        displayOrder: 1,
      },
    ],
    serviceOptions: [
      { id: "svc-1", name: "Servicio 1", durationMinutes: 30, categoryId: "cat-1" },
    ],
    categoryOptions: [{ id: "cat-1", name: "Categoría 1", slug: "cat-1" }],
  };
  const privilegedAccess = {
    canManage: true,
    canViewOthers: true,
    staff: staffOptions,
    ownStaffId: null,
  };
  const privilegedActor = {
    id: "owner-1",
    permissions: ["calendar.view", "calendar.view_others", "calendar.manage"] as string[],
  };
  const valid = validateCalendarFilters({
    access: privilegedAccess,
    actor: privilegedActor,
    filters: {
      staffId: "staff-2",
      resourceId: "res-1",
      serviceId: "svc-1",
      categoryId: "cat-1",
      status: "confirmed",
      type: "booking",
      timeline: "resources",
    },
    options,
  });
  assert.equal(valid.filters.staffId, "staff-2");
  assert.deepEqual(valid.staffScopeIds, ["staff-2"]);

  assert.throws(
    () =>
      validateCalendarFilters({
        access: privilegedAccess,
        actor: privilegedActor,
        filters: { staffId: "no-existe" },
        options,
      }),
    (error: unknown) => error instanceof BookingError && error.kind === "invalid",
  );

  const restrictedAccess = {
    canManage: false,
    canViewOthers: false,
    staff: [staffOptions[0]!],
    ownStaffId: "staff-1",
  };
  const restrictedActor = { id: "user-1", permissions: ["calendar.view"] as string[] };
  const own = validateCalendarFilters({
    access: restrictedAccess,
    actor: restrictedActor,
    filters: {},
    options: { ...options, staffOptions: [staffOptions[0]!] },
  });
  assert.equal(own.filters.staffId, "staff-1");
  assert.deepEqual(own.staffScopeIds, ["staff-1"]);

  assert.throws(
    () =>
      validateCalendarFilters({
        access: restrictedAccess,
        actor: restrictedActor,
        filters: { staffId: "staff-2" },
        options: { ...options, staffOptions: [staffOptions[0]!] },
      }),
    PermissionDeniedError,
  );
});

test("calendario: matching de filtros de tipo/estado/staff/recurso/sesiones", () => {
  const event: CalendarEventDto = {
    id: "booking:b1",
    type: "booking",
    title: "Ana · Corte",
    start: "2026-03-29T08:00:00.000Z",
    end: "2026-03-29T08:30:00.000Z",
    description: "Corte",
    calendarId: "confirmed",
    bookingId: "b1",
    staffId: "staff-1",
    resourceIds: ["res-1"],
    serviceId: "svc-1",
    categoryId: "cat-1",
    status: "confirmed",
  };
  assert.equal(calendarEventMatchesFilters(event, {}), true);
  assert.equal(calendarEventMatchesFilters(event, { type: "booking" }), true);
  assert.equal(calendarEventMatchesFilters(event, { type: "absence" }), false);
  assert.equal(calendarEventMatchesFilters(event, { status: "confirmed" }), true);
  assert.equal(calendarEventMatchesFilters(event, { status: "pending" }), false);
  assert.equal(calendarEventMatchesFilters(event, { staffId: "staff-1" }), true);
  assert.equal(calendarEventMatchesFilters(event, { staffId: "staff-2" }), false);
  assert.equal(calendarEventMatchesFilters(event, { resourceId: "res-1" }), true);
  assert.equal(calendarEventMatchesFilters(event, { resourceId: "res-2" }), false);
  assert.equal(calendarEventMatchesFilters(event, { serviceId: "svc-1" }), true);
  assert.equal(calendarEventMatchesFilters(event, { categoryId: "cat-1" }), true);
  assert.equal(
    calendarEventMatchesFilters(
      { ...event, type: "group_session", status: undefined, serviceId: undefined, categoryId: undefined },
      { includeSessions: false },
    ),
    false,
  );
});

test("calendario: detección pura de sobrecapacidad shared sin inventar conflictos", () => {
  const base = {
    resource: { id: "res-shared", name: "Lavabo", capacity: 2 },
    booking: {
      id: "b1",
      commercialStatus: "confirmed" as const,
      fulfillmentStatus: "scheduled" as const,
      envelope: { staffId: "staff-1" },
      items: [{ staffId: "staff-1" }],
    },
  };
  const otherBooking = {
    id: "b2",
    commercialStatus: "confirmed" as const,
    fulfillmentStatus: "scheduled" as const,
    envelope: { staffId: "staff-2" },
    items: [{ staffId: "staff-2" }],
  };
  const at = (minute: number) => new Date(`2026-03-29T${String(8 + Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}:00.000Z`);
  const twoAtOnce = detectSharedCapacityConflicts([
    { ...base, id: "u1", resourceId: "res-shared", bookingId: "b1", startsAt: at(0), endsAt: at(60), quantity: 1 },
    { ...base, id: "u2", resourceId: "res-shared", bookingId: "b2", booking: otherBooking, startsAt: at(0), endsAt: at(60), quantity: 1 },
  ]);
  assert.equal(twoAtOnce.conflicts.length, 0);
  assert.equal(twoAtOnce.conflictBookingIds.size, 0);

  const over = detectSharedCapacityConflicts([
    { ...base, id: "u1", resourceId: "res-shared", bookingId: "b1", startsAt: at(0), endsAt: at(60), quantity: 2 },
    { ...base, id: "u2", resourceId: "res-shared", bookingId: "b2", booking: otherBooking, startsAt: at(30), endsAt: at(90), quantity: 1 },
  ]);
  assert.ok(over.conflicts.length >= 1);
  assert.ok(over.conflictBookingIds.has("b1"));
  assert.ok(over.conflictBookingIds.has("b2"));
  assert.ok(over.conflicts.every((conflict) => conflict.peak > conflict.capacity));

  const nonOverlapping = detectSharedCapacityConflicts([
    { ...base, id: "u1", resourceId: "res-shared", bookingId: "b1", startsAt: at(0), endsAt: at(60), quantity: 2 },
    { ...base, id: "u2", resourceId: "res-shared", bookingId: "b2", booking: otherBooking, startsAt: at(60), endsAt: at(120), quantity: 2 },
  ]);
  assert.equal(nonOverlapping.conflicts.length, 0);
});
