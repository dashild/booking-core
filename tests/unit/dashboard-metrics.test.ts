import assert from "node:assert/strict";
import test from "node:test";

import { localTimeToInstant } from "../../src/domain/availability";
import {
  ACTIVE_BOOKING_STATUSES,
  canonicalCustomerIds,
  classifyCustomers,
  computeAmounts,
  computeCancellationStats,
  computeExclusiveResourceCapacity,
  computeGroupSessionStats,
  computeOccupancy,
  computeSharedResourceCapacity,
  computeTopRankings,
  countBookingsByStatus,
  countServicesPerformed,
  previousPeriod,
  resolveMetricsAccess,
  resolvePeriodFilters,
  subtractIntervals,
  sumIntervalMinutes,
  type MetricBookingItemRow,
  type MetricBookingRow,
} from "../../src/domain/dashboard-metrics";
import {
  parseWidgetPreferencesFormData,
  sanitizeWidgetPreferencesValue,
} from "../../src/dashild/widgets/preferences";
import { BUILT_IN_ROLE_PERMISSIONS } from "../../src/domain/rbac";

const TZ = "Europe/Madrid";

function makeItem(overrides: Partial<MetricBookingItemRow> = {}): MetricBookingItemRow {
  return {
    id: "item-1",
    serviceId: "svc-1",
    variantId: null,
    fulfillment: "scheduled",
    priceCents: 1000,
    durationMinutes: 30,
    startsAt: new Date("2027-03-10T09:00:00.000Z"),
    endsAt: new Date("2027-03-10T09:30:00.000Z"),
    serviceNameSnapshot: null,
    ...overrides,
  };
}

function makeBooking(overrides: Partial<MetricBookingRow> = {}): MetricBookingRow {
  const startsAt = overrides.startsAt ?? new Date("2027-03-10T09:00:00.000Z");
  const endsAt =
    overrides.endsAt ?? new Date(startsAt.getTime() + 30 * 60_000);
  return {
    id: "booking-1",
    startsAt,
    endsAt,
    status: "confirmed",
    staffId: "staff-1",
    serviceId: "svc-1",
    customerId: "cus-1",
    customerMergedIntoId: null,
    priceCents: 1000,
    packId: null,
    durationMinutes: 30,
    items: [makeItem({ startsAt, endsAt })],
    ...overrides,
  };
}

test("dashboard-metrics: periodo por defecto en timezone negocio y cambio de mes", () => {
  // 23:30 UTC del 31 dic en Madrid ya es 1 ene 2027.
  const resolved = resolvePeriodFilters(
    undefined,
    TZ,
    new Date("2026-12-31T23:30:00.000Z"),
  );
  assert.equal(resolved.fromDate, "2027-01-01");
  assert.equal(resolved.toDate, "2027-01-31");
  assert.equal(resolved.from.toISOString(), "2026-12-31T23:00:00.000Z");
  assert.equal(resolved.to.toISOString(), "2027-01-31T23:00:00.000Z");
  assert.equal(resolved.days, 31);
  assert.equal(resolved.compare, false);
  assert.equal(resolved.previous, null);

  // Otra timezone: 02:00 UTC del 1 ene aún es 31 dic en Nueva York.
  const ny = resolvePeriodFilters(
    {},
    "America/New_York",
    new Date("2027-01-01T02:00:00.000Z"),
  );
  assert.equal(ny.fromDate, "2026-12-01");
  assert.equal(ny.toDate, "2026-12-31");
});

test("dashboard-metrics: período explícito, comparación de igual número de días y fallback", () => {
  const resolved = resolvePeriodFilters(
    {
      periodFrom: "2027-03-01",
      periodTo: "2027-03-31",
      compare: "true",
    },
    TZ,
    new Date("2027-04-15T10:00:00.000Z"),
  );
  assert.equal(resolved.fromDate, "2027-03-01");
  assert.equal(resolved.toDate, "2027-03-31");
  assert.equal(resolved.days, 31);
  assert.equal(resolved.compare, true);
  assert.ok(resolved.previous);
  assert.equal(resolved.previous.fromDate, "2027-01-29");
  assert.equal(resolved.previous.toDate, "2027-02-28");
  assert.equal(resolved.previous.days, 31);
  assert.deepEqual(previousPeriod(resolved), resolved.previous);

  // Fecha inválida o rango invertido cae al mes actual (fail-safe).
  const invalid = resolvePeriodFilters(
    { periodFrom: "2027-02-30", periodTo: "2027-13-01" },
    TZ,
    new Date("2027-03-15T10:00:00.000Z"),
  );
  assert.equal(invalid.fromDate, "2027-03-01");
  assert.equal(invalid.toDate, "2027-03-31");

  const inverted = resolvePeriodFilters(
    { periodFrom: "2027-05-10", periodTo: "2027-05-01" },
    TZ,
    new Date("2027-03-15T10:00:00.000Z"),
  );
  assert.equal(inverted.fromDate, "2027-03-01");
  assert.equal(inverted.toDate, "2027-03-31");
});

test("dashboard-metrics: DST primavera/otoño en límites de día local", () => {
  const spring = resolvePeriodFilters(
    { periodFrom: "2027-03-28", periodTo: "2027-03-28" },
    TZ,
    new Date("2027-03-15T10:00:00.000Z"),
  );
  assert.equal(spring.days, 1);
  assert.equal(spring.to.getTime() - spring.from.getTime(), 23 * 60 * 60_000);
  assert.equal(
    spring.from.toISOString(),
    localTimeToInstant("2027-03-28", 0, TZ).toISOString(),
  );

  const autumn = resolvePeriodFilters(
    { periodFrom: "2027-10-31", periodTo: "2027-10-31" },
    TZ,
    new Date("2027-10-15T10:00:00.000Z"),
  );
  assert.equal(autumn.to.getTime() - autumn.from.getTime(), 25 * 60 * 60_000);

  assert.throws(
    () => resolvePeriodFilters({}, "Zona/NoExiste", new Date()),
    /Zona horaria no válida/,
  );
});

test("dashboard-metrics: reservas por estado sin doble conteo y tasas de desenlace", () => {
  const bookings = [
    "pending",
    "confirmed",
    "in_progress",
    "completed",
    "cancelled",
    "no_show",
    "interrupted",
    "expired",
  ].map((status) =>
    makeBooking({ id: `b-${status}`, status, items: [] }),
  );
  const stats = countBookingsByStatus(bookings);
  assert.equal(stats.total, 8);
  assert.equal(stats.byStatus.pending, 1);
  assert.equal(stats.byStatus.cancelled, 1);
  assert.equal(stats.active, 4);
  assert.equal(
    stats.active,
    ACTIVE_BOOKING_STATUSES.reduce((sum, status) => sum + stats.byStatus[status], 0),
  );

  const cancellations = computeCancellationStats(bookings);
  assert.equal(cancellations.cancelled, 1);
  assert.equal(cancellations.noShow, 1);
  // Desenlace = completed + cancelled + no_show + interrupted (expired fuera).
  assert.equal(cancellations.outcomes, 4);
  assert.equal(cancellations.cancellationRate, 0.25);
  assert.equal(cancellations.noShowRate, 0.25);
});

test("dashboard-metrics: servicios realizados e items parciales sin legado", () => {
  const bookings = [
    makeBooking({
      id: "b1",
      status: "confirmed",
      items: [
        makeItem({ id: "i1", fulfillment: "completed", priceCents: 2500 }),
        makeItem({ id: "i2", fulfillment: "scheduled", priceCents: 1000 }),
      ],
    }),
    makeBooking({
      id: "b2",
      status: "completed",
      priceCents: 4000,
      items: [],
    }),
    makeBooking({
      id: "b3",
      status: "completed",
      items: [makeItem({ id: "i3", fulfillment: "completed", priceCents: 1500 })],
    }),
    makeBooking({
      id: "b4",
      status: "cancelled",
      items: [makeItem({ id: "i4", fulfillment: "cancelled", priceCents: 3000 })],
    }),
    makeBooking({
      id: "b5",
      status: "confirmed",
      items: [
        makeItem({ id: "i5", fulfillment: "completed", priceCents: 1000 }),
        makeItem({ id: "i6", fulfillment: "cancelled", priceCents: 500 }),
      ],
    }),
  ];
  const services = countServicesPerformed(bookings);
  // Sin compatibilidad legacy: los items son la única fuente de verdad y una
  // reserva completada sin items no suma servicios ni importes realizados.
  assert.equal(services.performed, 3);
  assert.equal(services.completedItems, 3);
  assert.equal(services.legacyCompletedBookings, 0);
  assert.equal(services.cancelledItems, 2);
  assert.equal(services.scheduledItems, 1);
  assert.equal(services.totalItems, 6);

  const amounts = computeAmounts(bookings, true);
  // Previsto: b1 3500 + b5 1000 (item cancelado fuera) = 4500.
  assert.equal(amounts.forecastCents, 4500);
  // Realizado: b1 2500 + b3 1500 + b5 1000 = 5000 (b2 sin items no aporta).
  assert.equal(amounts.realizedCents, 5000);
  assert.equal(amounts.collectedCents, null);
  assert.equal(amounts.collectedAvailable, false);

  const hidden = computeAmounts(bookings, false);
  assert.equal(hidden.forecastCents, null);
  assert.equal(hidden.realizedCents, null);
  assert.equal(hidden.collectedCents, null);
  assert.equal(hidden.collectedAvailable, false);
});

test("dashboard-metrics: clientes nuevos/recurrentes canónicos excluyen fusionados", () => {
  const bookings = [
    makeBooking({ id: "b1", customerId: "c1", status: "confirmed" }),
    makeBooking({ id: "b2", customerId: "c1", status: "completed" }),
    makeBooking({ id: "b3", customerId: "c2", status: "confirmed" }),
    makeBooking({
      id: "b4",
      customerId: "c3",
      status: "confirmed",
      customerMergedIntoId: "c1",
    }),
    makeBooking({ id: "b5", customerId: "c4", status: "cancelled" }),
    makeBooking({ id: "b6", customerId: "c5", status: "pending" }),
    makeBooking({ id: "b7", customerId: "c6", status: "confirmed" }),
  ];
  const classified = classifyCustomers(bookings, ["c2"]);
  assert.deepEqual(classified, {
    newCount: 2,
    recurringCount: 1,
    total: 3,
    excludedMerged: 1,
  });
  assert.deepEqual(canonicalCustomerIds(bookings), ["c1", "c2", "c6"]);
});

test("dashboard-metrics: ocupación prevista, excluye canceladas y reparte por día", () => {
  const dates = ["2027-03-28", "2027-03-29"];
  const from = localTimeToInstant(dates[0], 0, TZ);
  const to = localTimeToInstant("2027-03-30", 0, TZ);
  const availableMinutesByDate = { "2027-03-28": 180, "2027-03-29": 120 };
  const day1 = dates[0];
  const bookings = [
    makeBooking({
      id: "b1",
      status: "confirmed",
      startsAt: localTimeToInstant(day1, 10 * 60, TZ),
      endsAt: localTimeToInstant(day1, 11 * 60, TZ),
      items: [],
    }),
    makeBooking({
      id: "b2",
      status: "completed",
      startsAt: localTimeToInstant(day1, 11 * 60, TZ),
      endsAt: localTimeToInstant(day1, 12 * 60, TZ),
      items: [],
    }),
    makeBooking({
      id: "b3",
      status: "cancelled",
      startsAt: localTimeToInstant(day1, 12 * 60, TZ),
      endsAt: localTimeToInstant(day1, 13 * 60, TZ),
      items: [],
    }),
    makeBooking({
      id: "b4",
      status: "confirmed",
      startsAt: localTimeToInstant(day1, 13 * 60, TZ),
      endsAt: localTimeToInstant(day1, 14 * 60, TZ),
      items: [],
    }),
    makeBooking({
      id: "b5",
      status: "confirmed",
      startsAt: localTimeToInstant(day1, 23 * 60 + 30, TZ),
      endsAt: localTimeToInstant(dates[1], 30, TZ),
      items: [],
    }),
  ];
  const occupancy = computeOccupancy({
    bookings,
    dates,
    availableMinutesByDate,
    timezone: TZ,
    from,
    to,
  });
  assert.equal(occupancy.daily[0]?.bookings, 5);
  assert.equal(occupancy.daily[0]?.bookedMinutes, 210);
  assert.equal(occupancy.daily[0]?.occupancyRate, 210 / 180);
  assert.equal(occupancy.daily[1]?.bookings, 0);
  assert.equal(occupancy.daily[1]?.bookedMinutes, 30);
  assert.equal(occupancy.daily[1]?.occupancyRate, 30 / 120);
  assert.equal(occupancy.bookedMinutes, 240);
  assert.equal(occupancy.availableMinutes, 300);
  assert.equal(occupancy.rate, 240 / 300);

  const windows = subtractIntervals(
    [
      {
        start: localTimeToInstant(day1, 9 * 60, TZ),
        end: localTimeToInstant(day1, 17 * 60, TZ),
      },
    ],
    [
      {
        start: localTimeToInstant(day1, 10 * 60, TZ),
        end: localTimeToInstant(day1, 11 * 60, TZ),
      },
      {
        start: localTimeToInstant(day1, 16 * 60, TZ),
        end: localTimeToInstant(day1, 18 * 60, TZ),
      },
    ],
  );
  assert.equal(sumIntervalMinutes(windows), 360);
});

test("dashboard-metrics: capacidad shared por máximo simultáneo y exclusiva con conflictos", () => {
  const resources = [
    { id: "r-shared", name: "Sala", kind: "shared", capacity: 2 },
    { id: "r-shared-over", name: "Cabina", kind: "shared", capacity: 1 },
    { id: "r-exclusive", name: "Láser", kind: "exclusive", capacity: 1 },
  ];
  const from = new Date("2027-03-28T09:00:00.000Z");
  const to = new Date("2027-03-28T11:00:00.000Z");
  const shared = computeSharedResourceCapacity(
    resources,
    [
      { resourceId: "r-shared", startsAt: new Date("2027-03-28T09:00:00.000Z"), endsAt: new Date("2027-03-28T10:00:00.000Z"), quantity: 1 },
      { resourceId: "r-shared", startsAt: new Date("2027-03-28T09:30:00.000Z"), endsAt: new Date("2027-03-28T10:30:00.000Z"), quantity: 1 },
      { resourceId: "r-shared", startsAt: new Date("2027-03-28T10:00:00.000Z"), endsAt: new Date("2027-03-28T11:00:00.000Z"), quantity: 1 },
      { resourceId: "r-shared-over", startsAt: new Date("2027-03-28T09:00:00.000Z"), endsAt: new Date("2027-03-28T10:00:00.000Z"), quantity: 2 },
    ],
    from,
    to,
  );
  const room = shared.find((row) => row.resourceId === "r-shared")!;
  // 3 usos solapados parcialmente: máximo 2, no 3.
  assert.equal(room.peakConcurrent, 2);
  assert.equal(room.committedMinutes, 180);
  assert.equal(room.overCapacity, false);
  assert.equal(room.utilizationRate, 180 / (2 * 120));
  const cabin = shared.find((row) => row.resourceId === "r-shared-over")!;
  assert.equal(cabin.peakConcurrent, 2);
  assert.equal(cabin.overCapacity, true);

  const exclusive = computeExclusiveResourceCapacity(
    resources,
    [
      { resourceId: "r-exclusive", occupiedFrom: new Date("2027-03-28T09:00:00.000Z"), occupiedUntil: new Date("2027-03-28T10:00:00.000Z") },
      { resourceId: "r-exclusive", occupiedFrom: new Date("2027-03-28T10:00:00.000Z"), occupiedUntil: new Date("2027-03-28T11:00:00.000Z") },
    ],
    from,
    to,
  );
  assert.equal(exclusive.length, 1);
  assert.equal(exclusive[0]?.allocationCount, 2);
  assert.equal(exclusive[0]?.peakConcurrent, 1);
  assert.equal(exclusive[0]?.conflict, false);
  assert.equal(exclusive[0]?.committedMinutes, 120);

  const conflict = computeExclusiveResourceCapacity(
    resources,
    [
      { resourceId: "r-exclusive", occupiedFrom: new Date("2027-03-28T09:00:00.000Z"), occupiedUntil: new Date("2027-03-28T10:00:00.000Z") },
      { resourceId: "r-exclusive", occupiedFrom: new Date("2027-03-28T09:30:00.000Z"), occupiedUntil: new Date("2027-03-28T10:30:00.000Z") },
    ],
    from,
    to,
  );
  assert.equal(conflict[0]?.peakConcurrent, 2);
  assert.equal(conflict[0]?.conflict, true);
});

test("dashboard-metrics: sesiones grupales, plazas activas y mínimo", () => {
  const sessions = [
    {
      id: "s1",
      name: "Yoga",
      startsAt: new Date("2027-03-28T09:00:00.000Z"),
      endsAt: new Date("2027-03-28T10:00:00.000Z"),
      capacityMax: 10,
      capacityMin: 6,
      priceMode: "per_place",
      priceCents: 1000,
    },
    {
      id: "s2",
      name: "Pilates",
      startsAt: new Date("2027-03-28T10:00:00.000Z"),
      endsAt: new Date("2027-03-28T12:00:00.000Z"),
      capacityMax: 4,
      capacityMin: null,
      priceMode: "fixed",
      priceCents: 5000,
    },
  ];
  const seats = [
    { sessionId: "s1", status: "attended" },
    { sessionId: "s1", status: "booked" },
    { sessionId: "s1", status: "held" },
    { sessionId: "s1", status: "no_show" },
    { sessionId: "s1", status: "cancelled" },
    { sessionId: "s2", status: "booked" },
    { sessionId: "s2", status: "booked" },
    { sessionId: "s2", status: "booked" },
    { sessionId: "s2", status: "booked" },
    { sessionId: "s2", status: "booked" },
  ];
  const stats = computeGroupSessionStats(sessions, seats);
  assert.equal(stats.count, 2);
  assert.equal(stats.capacityMax, 14);
  assert.equal(stats.capacityMin, 6);
  assert.equal(stats.seatsOccupied, 9);
  assert.equal(stats.seatsAvailable, 6);
  assert.equal(stats.seatsAttended, 1);
  assert.equal(stats.seatsNoShow, 1);
  assert.equal(stats.seatsHeld, 1);
  assert.equal(stats.seatsBooked, 6);
  assert.equal(stats.occupancyRate, 9 / 14);
  assert.equal(stats.weightedOccupancyRate, 840 / 1080);
  assert.equal(stats.belowMinimumCount, 1);
  assert.equal(stats.sessions[0]?.belowMinimum, true);
  assert.equal(stats.sessions[1]?.belowMinimum, false);
});

test("dashboard-metrics: top servicios/variantes/packs sin doble conteo", () => {
  const bookings = [
    makeBooking({
      id: "b1",
      status: "confirmed",
      packId: "pack-1",
      items: [
        makeItem({
          id: "i1",
          serviceId: "svc-1",
          variantId: "var-1",
          fulfillment: "completed",
          serviceNameSnapshot: "Corte",
        }),
        makeItem({
          id: "i2",
          serviceId: "svc-2",
          fulfillment: "scheduled",
          serviceNameSnapshot: "Color",
        }),
      ],
    }),
    makeBooking({
      id: "b2",
      status: "completed",
      packId: "pack-1",
      items: [
        makeItem({
          id: "i3",
          serviceId: "svc-1",
          variantId: "var-1",
          fulfillment: "completed",
          serviceNameSnapshot: "Corte",
        }),
      ],
    }),
    makeBooking({
      id: "b3",
      status: "cancelled",
      packId: "pack-2",
      items: [
        makeItem({
          id: "i4",
          serviceId: "svc-1",
          fulfillment: "completed",
        }),
      ],
    }),
    makeBooking({
      id: "b4",
      status: "confirmed",
      items: [
        makeItem({
          id: "i5",
          serviceId: "svc-1",
          fulfillment: "cancelled",
        }),
      ],
    }),
  ];
  const top = computeTopRankings({
    bookings,
    serviceNames: { "svc-1": "Corte", "svc-2": "Color" },
    variants: { "var-1": { name: "Corto", serviceId: "svc-1" } },
    packNames: { "pack-1": "Pack dúo", "pack-2": "Pack cancelado" },
    limit: 10,
  });
  assert.equal(top.services[0]?.id, "svc-1");
  assert.equal(top.services[0]?.booked, 2);
  assert.equal(top.services[0]?.completed, 2);
  assert.equal(top.services[0]?.name, "Corte");
  assert.equal(top.services[1]?.id, "svc-2");
  assert.equal(top.services[1]?.booked, 1);
  assert.deepEqual(top.variants, [
    {
      id: "var-1",
      name: "Corto",
      serviceId: "svc-1",
      serviceName: "Corte",
      booked: 2,
      completed: 2,
    },
  ]);
  assert.deepEqual(top.packs, [
    { id: "pack-1", name: "Pack dúo", sales: 2, completed: 1 },
  ]);
});

test("dashboard-metrics: permisos y scope por rol (owner/recepción/staff/cliente)", () => {
  const owner = resolveMetricsAccess({
    permissions: [...BUILT_IN_ROLE_PERMISSIONS.owner],
  });
  assert.deepEqual(owner, {
    canView: true,
    canViewFinancial: true,
    scope: "business",
  });

  const reception = resolveMetricsAccess({
    permissions: [...BUILT_IN_ROLE_PERMISSIONS.receptionist],
  });
  assert.equal(reception.canView, true);
  assert.equal(reception.canViewFinancial, false);
  assert.equal(reception.scope, "business");

  const staff = resolveMetricsAccess({
    permissions: [...BUILT_IN_ROLE_PERMISSIONS.staff],
  });
  assert.equal(staff.canView, true);
  assert.equal(staff.canViewFinancial, false);
  assert.equal(staff.scope, "staff");

  const customer = resolveMetricsAccess({
    permissions: [...BUILT_IN_ROLE_PERMISSIONS.customer],
  });
  assert.equal(customer.canView, false);
  assert.equal(customer.canViewFinancial, false);
  assert.equal(resolveMetricsAccess(null).canView, false);

  const staffWithFinancial = resolveMetricsAccess({
    permissions: ["booking.view", "report.financial"],
  });
  assert.equal(staffWithFinancial.canViewFinancial, true);
  assert.equal(staffWithFinancial.scope, "staff");
});

test("dashboard-widgets: sanitizador de preferencias acepta forma válida y falla cerrado", () => {
  const allowed = ["overview", "upcoming"];
  const valid = sanitizeWidgetPreferencesValue(
    {
      order: ["upcoming", "overview", "unknown"],
      widths: { overview: "half", unknown: "full" },
      hidden: ["overview", "overview", "unknown"],
    },
    allowed,
  );
  assert.deepEqual(valid, {
    order: ["upcoming", "overview"],
    widths: { overview: "half" },
    hidden: ["overview"],
  });

  assert.equal(sanitizeWidgetPreferencesValue(null, allowed), null);
  assert.equal(sanitizeWidgetPreferencesValue("x", allowed), null);
  assert.equal(sanitizeWidgetPreferencesValue([], allowed), null);
  assert.equal(sanitizeWidgetPreferencesValue({ order: "overview" }, allowed), null);
  assert.equal(sanitizeWidgetPreferencesValue({ order: [1] }, allowed), null);
  assert.equal(sanitizeWidgetPreferencesValue({ widths: { overview: "huge" } }, allowed), null);
  assert.equal(sanitizeWidgetPreferencesValue({ hidden: "overview" }, allowed), null);
  assert.equal(
    sanitizeWidgetPreferencesValue({ order: ["x".repeat(200)] }, allowed),
    null,
  );
});

test("dashboard-widgets: formulario nativo de preferencias valida ids/orden/ancho/hidden", () => {
  const allowed = ["overview", "upcoming"];
  const form = new FormData();
  form.set("widgetIds", JSON.stringify(["overview", "upcoming", "unknown"]));
  form.set("order:overview", "2");
  form.set("order:upcoming", "1");
  form.set("width:overview", "half");
  form.set("width:upcoming", "full");
  form.set("hidden:overview", "on");
  form.set("order:unknown", "0");
  const parsed = parseWidgetPreferencesFormData(form, allowed);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.deepEqual(parsed.value, {
      order: ["upcoming", "overview"],
      widths: { overview: "half", upcoming: "full" },
      hidden: ["overview"],
    });
  }

  const invalidJson = new FormData();
  invalidJson.set("widgetIds", "{");
  assert.equal(parseWidgetPreferencesFormData(invalidJson, allowed).ok, false);

  const onlyUnknown = new FormData();
  onlyUnknown.set("widgetIds", JSON.stringify(["unknown"]));
  assert.equal(parseWidgetPreferencesFormData(onlyUnknown, allowed).ok, false);

  const badWidth = new FormData();
  badWidth.set("widgetIds", JSON.stringify(["overview"]));
  badWidth.set("width:overview", "giant");
  assert.equal(parseWidgetPreferencesFormData(badWidth, allowed).ok, false);

  const badOrder = new FormData();
  badOrder.set("widgetIds", JSON.stringify(["overview"]));
  badOrder.set("order:overview", "-1");
  assert.equal(parseWidgetPreferencesFormData(badOrder, allowed).ok, false);

  const nonNumericOrder = new FormData();
  nonNumericOrder.set("widgetIds", JSON.stringify(["overview"]));
  nonNumericOrder.set("order:overview", "primero");
  assert.equal(parseWidgetPreferencesFormData(nonNumericOrder, allowed).ok, false);

  const missingWidth = new FormData();
  missingWidth.set("widgetIds", JSON.stringify(["overview"]));
  const defaulted = parseWidgetPreferencesFormData(missingWidth, allowed);
  assert.equal(defaulted.ok, true);
  if (defaulted.ok) {
    assert.deepEqual(defaulted.value, { order: ["overview"], widths: {}, hidden: [] });
  }
});
