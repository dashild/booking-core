import type {
  BookingFulfillmentStatus,
  Prisma,
  PrismaClient,
} from "@prisma/client";
import { Temporal } from "@js-temporal/polyfill";

import { maxSimultaneousUsage } from "./capacity";
import {
  resolveEffectiveScheduleWindows,
  type ClosureLike,
  type ScheduleExceptionLike,
  type ScheduleRuleLike,
  type ScheduleSeasonLike,
  type WeeklyRangeLike,
} from "./h3-schedules";
import {
  deriveBookingDisplayStatus,
  displayStatusWhere,
  isActiveDisplayStatus,
  type BookingDisplayStatus,
} from "./booking-status-view";
import { currentUserCan } from "./rbac";
import { dateInTimeZone, localTimeToInstant, nextLocalDate } from "./time";

type DbClient = Prisma.TransactionClient | PrismaClient;

/**
 * Motor compartido de métricas del dashboard y de informes (BC-DASH-01 /
 * BC-REP-01).
 *
 * Fórmulas documentadas (todas las ventanas son semiabiertas `[from, to)` y se
 * calculan con la zona horaria del negocio):
 * - Periodo: por defecto el mes natural actual en `timezone`. Si se envían
 *   `periodFrom`/`periodTo` (fechas locales `YYYY-MM-DD`, inclusivas) se usan
 *   esas fechas; una entrada inválida o invertida cae al mes actual.
 *   `compare=true` añade el periodo anterior equivalente con el mismo número
 *   de días inmediatamente anterior.
 * - Reservas: una reserva cuenta una vez por el inicio de su primer item
 *   activo derivado de `BookingItem`/`BookingEnvelope` en el periodo (sin doble
 *   conteo). El estado de presentación se deriva de
 *   `commercialStatus`+`fulfillmentStatus` (`booking-status-view`).
 * - Servicios realizados: `BookingItem.fulfillment = completed` de reservas
 *   del periodo (cada reserva tiene items; sin compatibilidad legacy).
 * - Cancelaciones/no-show: reservas con estado de presentación `cancelled` /
 *   `no_show` del periodo; las tasas usan como denominador las reservas con
 *   desenlace (`completed + cancelled + no_show + interrupted`), nunca
 *   `expired`.
 * - Clientes nuevos/recurrentes: clientes distintos con al menos una reserva
 *   válida (`confirmed`, `in_progress`, `completed`, `no_show`, `interrupted`)
 *   en el periodo, excluyendo fichas fusionadas (`Customer.mergedIntoId` no
 *   nulo). Nuevo = sin reserva válida anterior a `from`; recurrente = con al
 *   menos una reserva válida anterior a `from` en el mismo ámbito.
 * - Ocupación prevista: minutos de `[startsAt, endsAt)` derivados de items
 *   activos de reservas activas (`pending`, `confirmed`, `in_progress`,
 *   `completed`), recortados al periodo. Disponibilidad: ventanas efectivas
 *   resueltas con `resolveEffectiveScheduleWindows` para cada profesional
 *   activo y día (reglas/temporadas/excepciones/cierres) menos ausencias y
 *   bloqueos manuales. `occupancyRate = bookedMinutes / availableMinutes`
 *   (fracción 0..1; `null` si no hay horas disponibles).
 * - Capacidad comprometida: shared con `maxSimultaneousUsage` (barrido de
 *   eventos, semibierto) sobre usos no liberados de reservas no
 *   canceladas/expiradas recortados al periodo; exclusiva con el mismo barrido
 *   sobre allocations no liberadas. `peakConcurrent` es el máximo simultáneo,
 *   no la suma de solapes.
 * - Sesiones grupales: `GroupSession.startsAt` en el periodo; plazas activas
 *   (`held`, `booked`, `attended`, `no_show`); cada sesión cuenta una vez.
 * - Top servicios/variantes/packs: items de reservas no canceladas/expiradas
 *   (una unidad por item; los componentes de pack son servicios reales), y
 *   packs una vez por reserva con `packId`.
 * - Importes: `forecastCents` suma `BookingItem.priceCents` (items no
 *   cancelados) de reservas comprometidas pendientes de realizar
 *   (`pending`, `confirmed`, `in_progress`) del periodo; `realizedCents` suma
 *   items `completed`. `collectedCents` es SIEMPRE `null` y
 *   `collectedAvailable=false` en 1.0: no hay pagos/cobros registrados y el
 *   previsto nunca se presenta como cobrado. Si no hay permiso financiero
 *   (`report.financial`), `forecastCents`/`realizedCents` son `null`.
 * - Ámbito: `business` para owner/recepción con `booking.view_all` o
 *   `booking.view_others`; `staff` (solo `Staff.userId = user.id`, resuelto
 *   contra items/allocations/envelope) para el resto con
 *   `booking.view`/`report.view`/`calendar.view`. El scope explícito se aplica
 *   en todas las consultas, además del cliente Prisma scopeado.
 */

export const ALL_BOOKING_STATUSES: readonly BookingDisplayStatus[] = [
  "pending",
  "confirmed",
  "in_progress",
  "completed",
  "cancelled",
  "no_show",
  "interrupted",
  "expired",
] as const;

/** Reservas activas no canceladas (incluye completadas) para ocupación/estado. */
export const ACTIVE_BOOKING_STATUSES: readonly BookingDisplayStatus[] = [
  "pending",
  "confirmed",
  "in_progress",
  "completed",
] as const;

/**
 * Reservas comprometidas aún no realizadas para importe previsto. Las
 * completadas ya forman parte del valor realizado y no se duplican en previsto.
 */
export const FORECAST_STATUSES: readonly BookingDisplayStatus[] = [
  "pending",
  "confirmed",
  "in_progress",
] as const;

/** Reservas válidas para clientes nuevos/recurrentes. */
export const VALID_CUSTOMER_BOOKING_STATUSES: readonly BookingDisplayStatus[] = [
  "confirmed",
  "in_progress",
  "completed",
  "no_show",
  "interrupted",
] as const;

/** Estados de plaza de sesión que ocupan aforo. */
export const ACTIVE_SEAT_STATUSES: readonly string[] = [
  "held",
  "booked",
  "attended",
  "no_show",
] as const;

const OUTCOME_STATUSES: readonly BookingDisplayStatus[] = [
  "completed",
  "cancelled",
  "no_show",
  "interrupted",
] as const;

const MS_PER_MINUTE = 60_000;

function assertTimezone(timezone: string): string {
  const value = timezone?.trim();
  if (!value) throw new Error("La zona horaria es obligatoria.");
  try {
    Temporal.Instant.fromEpochMilliseconds(0).toZonedDateTimeISO(value);
  } catch {
    throw new Error(`Zona horaria no válida: ${timezone}`);
  }
  return value;
}

function parseLocalDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  try {
    return Temporal.PlainDate.from(trimmed).toString();
  } catch {
    return null;
  }
}

function parseCompareFlag(value: unknown): boolean {
  if (value === true) return true;
  if (typeof value !== "string") return false;
  const normalized = value.trim().toLowerCase();
  return normalized === "true" || normalized === "1" || normalized === "on" || normalized === "yes";
}

export interface PeriodWindow {
  /** Primera fecha local inclusiva (`YYYY-MM-DD`). */
  fromDate: string;
  /** Última fecha local inclusiva (`YYYY-MM-DD`). */
  toDate: string;
  /** Inicio del periodo como instante UTC (inclusivo). */
  from: Date;
  /** Fin del periodo como instante UTC (exclusivo). */
  to: Date;
  timezone: string;
  /** Número de días naturales locales del periodo. */
  days: number;
}

export interface ResolvedPeriodFilters extends PeriodWindow {
  compare: boolean;
  previous: PeriodWindow | null;
}

export interface DashboardMetricFilters {
  periodFrom?: string | null;
  periodTo?: string | null;
  /** Alias de periodFrom/periodTo usados por informes (`from`/`to`). */
  from?: string | null;
  to?: string | null;
  compare?: boolean | string | null;
  staffId?: string | null;
  serviceId?: string | null;
  resourceId?: string | null;
  categoryId?: string | null;
  status?: string | null;
}

export interface NormalizedMetricFilters {
  staffId: string | null;
  serviceId: string | null;
  resourceId: string | null;
  categoryId: string | null;
  status: BookingDisplayStatus | null;
}

export type MetricsScope =
  | { kind: "business" }
  | { kind: "staff"; staffId: string | null };

export interface MetricsAccess {
  canView: boolean;
  canViewFinancial: boolean;
  scope: "business" | "staff";
}

function periodWindow(
  fromDate: string,
  toDate: string,
  timezone: string,
): PeriodWindow {
  const days =
    Temporal.PlainDate.from(fromDate).until(Temporal.PlainDate.from(toDate)).days + 1;
  return {
    fromDate,
    toDate,
    from: localTimeToInstant(fromDate, 0, timezone),
    to: localTimeToInstant(nextLocalDate(toDate), 0, timezone),
    timezone,
    days,
  };
}

export function previousPeriod(period: PeriodWindow): PeriodWindow {
  const toDate = Temporal.PlainDate.from(period.fromDate).subtract({ days: 1 });
  const fromDate = toDate.subtract({ days: period.days - 1 });
  return periodWindow(fromDate.toString(), toDate.toString(), period.timezone);
}

/**
 * Resuelve el periodo del dashboard/informes en la zona horaria del negocio.
 * `now` permite pruebas deterministas de meses y DST.
 */
export function resolvePeriodFilters(
  filters: DashboardMetricFilters | Record<string, string | undefined> | undefined,
  timezone: string,
  now: Date = new Date(),
): ResolvedPeriodFilters {
  const tz = assertTimezone(timezone);
  const source = (filters ?? {}) as Record<string, unknown>;
  const today = Temporal.Instant.fromEpochMilliseconds(now.getTime())
    .toZonedDateTimeISO(tz)
    .toPlainDate();
  const monthStart = today.with({ day: 1 });
  const monthEnd = monthStart.add({ months: 1 }).subtract({ days: 1 });
  const defaultFrom = monthStart.toString();
  const defaultTo = monthEnd.toString();
  const rawFrom = parseLocalDate(source.periodFrom ?? source.from);
  const rawTo = parseLocalDate(source.periodTo ?? source.to);
  let fromDate = rawFrom ?? defaultFrom;
  let toDate = rawTo ?? defaultTo;
  if (Temporal.PlainDate.compare(Temporal.PlainDate.from(fromDate), Temporal.PlainDate.from(toDate)) > 0) {
    fromDate = defaultFrom;
    toDate = defaultTo;
  }
  const period = periodWindow(fromDate, toDate, tz);
  const compare = parseCompareFlag(source.compare);
  return {
    ...period,
    compare,
    previous: compare ? previousPeriod(period) : null,
  };
}

function normalizeRangeInput(
  from: Date | string,
  to: Date | string,
  timezone: string,
): PeriodWindow {
  const tz = assertTimezone(timezone);
  if (typeof from === "string" && typeof to === "string") {
    const fromDate = parseLocalDate(from);
    const toDate = parseLocalDate(to);
    if (!fromDate || !toDate) {
      throw new Error("Rango de fechas no válido; usa YYYY-MM-DD.");
    }
    if (Temporal.PlainDate.compare(Temporal.PlainDate.from(fromDate), Temporal.PlainDate.from(toDate)) > 0) {
      throw new Error("El rango de fechas está invertido.");
    }
    return periodWindow(fromDate, toDate, tz);
  }
  if (!(from instanceof Date) || !(to instanceof Date)) {
    throw new Error("El rango debe usar fechas locales YYYY-MM-DD o instantes Date.");
  }
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from >= to) {
    throw new Error("Rango de instantes no válido.");
  }
  const fromDate = dateInTimeZone(from, tz);
  const toDate = dateInTimeZone(new Date(to.getTime() - 1), tz);
  const days =
    Temporal.PlainDate.from(fromDate).until(Temporal.PlainDate.from(toDate)).days + 1;
  return { fromDate, toDate, from, to, timezone: tz, days };
}

function normalizeFilters(filters: DashboardMetricFilters | undefined): NormalizedMetricFilters {
  const staffId =
    typeof filters?.staffId === "string" && filters.staffId.trim()
      ? filters.staffId.trim().slice(0, 64)
      : null;
  const serviceId =
    typeof filters?.serviceId === "string" && filters.serviceId.trim()
      ? filters.serviceId.trim().slice(0, 64)
      : null;
  const resourceId =
    typeof filters?.resourceId === "string" && filters.resourceId.trim()
      ? filters.resourceId.trim().slice(0, 64)
      : null;
  const categoryId =
    typeof filters?.categoryId === "string" && filters.categoryId.trim()
      ? filters.categoryId.trim().slice(0, 64)
      : null;
  const rawStatus = typeof filters?.status === "string" ? filters.status.trim() : "";
  const status = (ALL_BOOKING_STATUSES as readonly string[]).includes(rawStatus)
    ? (rawStatus as BookingDisplayStatus)
    : null;
  return { staffId, serviceId, resourceId, categoryId, status };
}

/**
 * Evaluador puro de permisos del dashboard/informes. Un rol con
 * `booking.view_all`/`booking.view_others` ve el negocio; el resto (staff) solo
 * su propio ámbito. Los importes exigen `report.financial`.
 */
export function resolveMetricsAccess(user: unknown): MetricsAccess {
  const canView =
    currentUserCan(user, "booking.view") ||
    currentUserCan(user, "report.view") ||
    currentUserCan(user, "calendar.view");
  const businessScope =
    currentUserCan(user, "booking.view_all") ||
    currentUserCan(user, "booking.view_others");
  return {
    canView,
    canViewFinancial: canView && currentUserCan(user, "report.financial"),
    scope: businessScope ? "business" : "staff",
  };
}

/**
 * Resuelve acceso y scope explícito para widgets/informes. Para staff busca
 * `Staff.userId = user.id` (sin perfil → ámbito staff vacío, nunca negocio).
 */
export async function resolveMetricsScope(
  db: DbClient,
  user: unknown,
): Promise<{ access: MetricsAccess; scope: MetricsScope | null }> {
  const access = resolveMetricsAccess(user);
  if (!access.canView) return { access, scope: null };
  if (access.scope === "business") {
    return { access, scope: { kind: "business" } };
  }
  const userId =
    user && typeof user === "object" && typeof (user as { id?: unknown }).id === "string"
      ? (user as { id: string }).id
      : null;
  if (!userId) return { access, scope: { kind: "staff", staffId: null } };
  const staff = await (db as PrismaClient).staff.findFirst({
    where: { userId },
    select: { id: true },
  });
  return { access, scope: { kind: "staff", staffId: staff?.id ?? null } };
}

// ---------------------------------------------------------------------------
// Filas mínimas y funciones puras (probadas con fixtures unitarias)
// ---------------------------------------------------------------------------

export interface MetricBookingItemRow {
  id: string;
  serviceId: string;
  variantId: string | null;
  staffId?: string | null;
  fulfillment: BookingFulfillmentStatus | string;
  priceCents: number;
  durationMinutes: number;
  startsAt: Date;
  endsAt: Date;
  serviceNameSnapshot?: string | null;
}

export interface MetricBookingRow {
  id: string;
  /** Rango efectivo derivado de items activos / envelope. */
  startsAt: Date;
  endsAt: Date;
  status: BookingDisplayStatus | string;
  /** Profesional principal (primer item/allocation) para compatibilidad. */
  staffId: string | null;
  /** Todos los profesionales implicados en items/allocations/envelope. */
  staffIds?: string[];
  serviceId: string;
  customerId: string;
  customerMergedIntoId?: string | null;
  priceCents: number;
  packId: string | null;
  durationMinutes: number;
  items: MetricBookingItemRow[];
}

export interface BookingStatusStats {
  total: number;
  byStatus: Record<BookingDisplayStatus, number>;
  active: number;
  pending: number;
  confirmed: number;
  inProgress: number;
  completed: number;
  cancelled: number;
  noShow: number;
  interrupted: number;
  expired: number;
}

export function countBookingsByStatus(
  bookings: readonly Pick<MetricBookingRow, "status">[],
): BookingStatusStats {
  const byStatus = Object.fromEntries(
    ALL_BOOKING_STATUSES.map((status) => [status, 0]),
  ) as Record<BookingDisplayStatus, number>;
  for (const booking of bookings) {
    if ((ALL_BOOKING_STATUSES as readonly string[]).includes(booking.status)) {
      byStatus[booking.status as BookingDisplayStatus] += 1;
    }
  }
  const total = Object.values(byStatus).reduce((sum, count) => sum + count, 0);
  return {
    total,
    byStatus,
    active: ACTIVE_BOOKING_STATUSES.reduce((sum, status) => sum + byStatus[status], 0),
    pending: byStatus.pending,
    confirmed: byStatus.confirmed,
    inProgress: byStatus.in_progress,
    completed: byStatus.completed,
    cancelled: byStatus.cancelled,
    noShow: byStatus.no_show,
    interrupted: byStatus.interrupted,
    expired: byStatus.expired,
  };
}

export interface ServicePerformanceStats {
  performed: number;
  completedItems: number;
  legacyCompletedBookings: number;
  cancelledItems: number;
  noShowItems: number;
  interruptedItems: number;
  scheduledItems: number;
  inProgressItems: number;
  totalItems: number;
}

export function countServicesPerformed(
  bookings: readonly Pick<MetricBookingRow, "status" | "items">[],
): ServicePerformanceStats {
  const counts = {
    completedItems: 0,
    legacyCompletedBookings: 0,
    cancelledItems: 0,
    noShowItems: 0,
    interruptedItems: 0,
    scheduledItems: 0,
    inProgressItems: 0,
    totalItems: 0,
  };
  for (const booking of bookings) {
    for (const item of booking.items) {
      counts.totalItems += 1;
      switch (item.fulfillment) {
        case "completed":
          counts.completedItems += 1;
          break;
        case "cancelled":
          counts.cancelledItems += 1;
          break;
        case "no_show":
          counts.noShowItems += 1;
          break;
        case "interrupted":
          counts.interruptedItems += 1;
          break;
        case "in_progress":
          counts.inProgressItems += 1;
          break;
        default:
          counts.scheduledItems += 1;
          break;
      }
    }
  }
  return {
    ...counts,
    performed: counts.completedItems + counts.legacyCompletedBookings,
  };
}

export function computeCancellationStats(bookings: readonly Pick<MetricBookingRow, "status">[]) {
  const byStatus = countBookingsByStatus(bookings);
  const outcomes = OUTCOME_STATUSES.reduce(
    (sum, status) => sum + byStatus.byStatus[status],
    0,
  );
  return {
    cancelled: byStatus.cancelled,
    noShow: byStatus.noShow,
    interrupted: byStatus.interrupted,
    expired: byStatus.expired,
    outcomes,
    cancellationRate: outcomes > 0 ? byStatus.cancelled / outcomes : null,
    noShowRate: outcomes > 0 ? byStatus.noShow / outcomes : null,
  };
}

export interface CustomerClassification {
  newCount: number;
  recurringCount: number;
  total: number;
  excludedMerged: number;
}

/**
 * Clasifica clientes canónicos del periodo. Solo cuentan reservas válidas
 * (`VALID_CUSTOMER_BOOKING_STATUSES`). Las fichas con `mergedIntoId` no nulo se
 * excluyen (tombstones de fusión) y no suman ni como nuevos ni recurrentes.
 */
export function classifyCustomers(
  bookings: readonly Pick<MetricBookingRow, "customerId" | "status" | "customerMergedIntoId">[],
  priorCustomerIds: Iterable<string>,
): CustomerClassification {
  const validStatuses = new Set<string>(VALID_CUSTOMER_BOOKING_STATUSES);
  const prior = new Set(priorCustomerIds);
  const merged = new Set<string>();
  const canonical = new Set<string>();
  for (const booking of bookings) {
    if (!validStatuses.has(booking.status)) continue;
    if (booking.customerMergedIntoId) {
      merged.add(booking.customerId);
    } else {
      canonical.add(booking.customerId);
    }
  }
  let newCount = 0;
  let recurringCount = 0;
  for (const customerId of canonical) {
    if (prior.has(customerId)) recurringCount += 1;
    else newCount += 1;
  }
  return {
    newCount,
    recurringCount,
    total: newCount + recurringCount,
    excludedMerged: merged.size,
  };
}

export function canonicalCustomerIds(
  bookings: readonly Pick<MetricBookingRow, "customerId" | "status" | "customerMergedIntoId">[],
): string[] {
  const validStatuses = new Set<string>(VALID_CUSTOMER_BOOKING_STATUSES);
  const ids = new Set<string>();
  for (const booking of bookings) {
    if (!validStatuses.has(booking.status)) continue;
    if (booking.customerMergedIntoId) continue;
    ids.add(booking.customerId);
  }
  return [...ids].sort();
}

// ---------------------------------------------------------------------------
// Ocupación
// ---------------------------------------------------------------------------

export interface InstantInterval {
  start: Date;
  end: Date;
}

export function overlapMs(
  leftStart: Date,
  leftEnd: Date,
  rightStart: Date,
  rightEnd: Date,
): number {
  const start = Math.max(leftStart.getTime(), rightStart.getTime());
  const end = Math.min(leftEnd.getTime(), rightEnd.getTime());
  return Math.max(0, end - start);
}

export function subtractIntervals(
  windows: readonly InstantInterval[],
  cuts: readonly InstantInterval[],
): InstantInterval[] {
  let current = windows.map((window) => ({
    start: window.start,
    end: window.end,
  }));
  for (const cut of cuts) {
    const next: InstantInterval[] = [];
    for (const window of current) {
      if (cut.end <= window.start || cut.start >= window.end) {
        next.push(window);
        continue;
      }
      if (cut.start > window.start) {
        next.push({
          start: window.start,
          end: new Date(Math.min(cut.start.getTime(), window.end.getTime())),
        });
      }
      if (cut.end < window.end) {
        next.push({
          start: new Date(Math.max(cut.end.getTime(), window.start.getTime())),
          end: window.end,
        });
      }
    }
    current = next.filter((window) => window.start < window.end);
  }
  return current.sort((left, right) => left.start.getTime() - right.start.getTime());
}

export function sumIntervalMinutes(intervals: readonly InstantInterval[]): number {
  return intervals.reduce(
    (sum, interval) => sum + Math.max(0, interval.end.getTime() - interval.start.getTime()) / MS_PER_MINUTE,
    0,
  );
}

export interface OccupancyInput {
  bookings: readonly MetricBookingRow[];
  dates: readonly string[];
  availableMinutesByDate: Readonly<Record<string, number>>;
  timezone: string;
  from: Date;
  to: Date;
}

export interface DailyOccupancy {
  date: string;
  bookings: number;
  bookedMinutes: number;
  availableMinutes: number;
  occupancyRate: number | null;
}

export interface OccupancyStats {
  bookedMinutes: number;
  availableMinutes: number;
  rate: number | null;
  daily: DailyOccupancy[];
}

export function computeOccupancy(input: OccupancyInput): OccupancyStats {
  const dates = [...input.dates];
  const dailyMap = new Map<string, DailyOccupancy>();
  for (const date of dates) {
    dailyMap.set(date, {
      date,
      bookings: 0,
      bookedMinutes: 0,
      availableMinutes: input.availableMinutesByDate[date] ?? 0,
      occupancyRate: null,
    });
  }
  for (const booking of input.bookings) {
    const localDate = dateInTimeZone(booking.startsAt, input.timezone);
    const day = dailyMap.get(localDate);
    if (day) day.bookings += 1;
    const status = booking.status as BookingDisplayStatus;
    if (!isActiveDisplayStatus(status) && status !== "completed") continue;
    const bookingStart = Math.max(booking.startsAt.getTime(), input.from.getTime());
    const bookingEnd = Math.min(booking.endsAt.getTime(), input.to.getTime());
    if (bookingEnd <= bookingStart) continue;
    for (const date of dates) {
      const dayStart = localTimeToInstant(date, 0, input.timezone);
      const dayEnd = localTimeToInstant(nextLocalDate(date), 0, input.timezone);
      const overlap = overlapMs(
        new Date(bookingStart),
        new Date(bookingEnd),
        dayStart,
        dayEnd,
      );
      if (overlap <= 0) continue;
      const entry = dailyMap.get(date)!;
      entry.bookedMinutes += overlap / MS_PER_MINUTE;
    }
  }
  let bookedMinutes = 0;
  let availableMinutes = 0;
  const daily = dates.map((date) => {
    const entry = dailyMap.get(date)!;
    bookedMinutes += entry.bookedMinutes;
    availableMinutes += entry.availableMinutes;
    entry.occupancyRate =
      entry.availableMinutes > 0 ? entry.bookedMinutes / entry.availableMinutes : null;
    return entry;
  });
  return {
    bookedMinutes,
    availableMinutes,
    rate: availableMinutes > 0 ? bookedMinutes / availableMinutes : null,
    daily,
  };
}

// ---------------------------------------------------------------------------
// Capacidad comprometida
// ---------------------------------------------------------------------------

export interface MetricResourceRow {
  id: string;
  name: string;
  kind: string;
  capacity: number;
}

export interface MetricSharedUsageRow {
  resourceId: string;
  startsAt: Date;
  endsAt: Date;
  quantity: number;
}

export interface MetricExclusiveAllocationRow {
  resourceId: string;
  occupiedFrom: Date;
  occupiedUntil: Date;
}

export interface SharedResourceCapacity {
  resourceId: string;
  name: string;
  capacity: number;
  usageCount: number;
  peakConcurrent: number;
  committedMinutes: number;
  /** ∫ usedUnits(t) dt / (capacity × minutos del periodo). */
  utilizationRate: number | null;
  overCapacity: boolean;
}

export interface ExclusiveResourceCapacity {
  resourceId: string;
  name: string;
  allocationCount: number;
  peakConcurrent: number;
  committedMinutes: number;
  utilizationRate: number | null;
  conflict: boolean;
}

export function computeSharedResourceCapacity(
  resources: readonly MetricResourceRow[],
  usages: readonly MetricSharedUsageRow[],
  from: Date,
  to: Date,
): SharedResourceCapacity[] {
  const byResource = new Map<string, MetricSharedUsageRow[]>();
  for (const usage of usages) {
    if (usage.quantity <= 0) continue;
    const list = byResource.get(usage.resourceId) ?? [];
    list.push(usage);
    byResource.set(usage.resourceId, list);
  }
  const periodMinutes = Math.max(0, to.getTime() - from.getTime()) / MS_PER_MINUTE;
  const result: SharedResourceCapacity[] = [];
  for (const resource of resources) {
    if (resource.kind !== "shared") continue;
    const rows = byResource.get(resource.id) ?? [];
    if (rows.length === 0) continue;
    const intervals: Array<{ start: Date; end: Date; quantity: number }> = [];
    let committedMinutes = 0;
    for (const row of rows) {
      const start = new Date(Math.max(row.startsAt.getTime(), from.getTime()));
      const end = new Date(Math.min(row.endsAt.getTime(), to.getTime()));
      if (start >= end) continue;
      intervals.push({ start, end, quantity: row.quantity });
      committedMinutes += ((end.getTime() - start.getTime()) / MS_PER_MINUTE) * row.quantity;
    }
    const peakConcurrent = intervals.length > 0 ? maxSimultaneousUsage(intervals) : 0;
    const denominator = resource.capacity * periodMinutes;
    result.push({
      resourceId: resource.id,
      name: resource.name,
      capacity: resource.capacity,
      usageCount: intervals.length,
      peakConcurrent,
      committedMinutes,
      utilizationRate: denominator > 0 ? committedMinutes / denominator : null,
      overCapacity: peakConcurrent > resource.capacity,
    });
  }
  return result.sort((left, right) => left.name.localeCompare(right.name));
}

export function computeExclusiveResourceCapacity(
  resources: readonly MetricResourceRow[],
  allocations: readonly MetricExclusiveAllocationRow[],
  from: Date,
  to: Date,
): ExclusiveResourceCapacity[] {
  const byResource = new Map<string, MetricExclusiveAllocationRow[]>();
  for (const allocation of allocations) {
    const list = byResource.get(allocation.resourceId) ?? [];
    list.push(allocation);
    byResource.set(allocation.resourceId, list);
  }
  const periodMinutes = Math.max(0, to.getTime() - from.getTime()) / MS_PER_MINUTE;
  const result: ExclusiveResourceCapacity[] = [];
  for (const resource of resources) {
    if (resource.kind !== "exclusive") continue;
    const rows = byResource.get(resource.id) ?? [];
    if (rows.length === 0) continue;
    const intervals: Array<{ start: Date; end: Date; quantity: number }> = [];
    let committedMinutes = 0;
    for (const row of rows) {
      const start = new Date(Math.max(row.occupiedFrom.getTime(), from.getTime()));
      const end = new Date(Math.min(row.occupiedUntil.getTime(), to.getTime()));
      if (start >= end) continue;
      intervals.push({ start, end, quantity: 1 });
      committedMinutes += (end.getTime() - start.getTime()) / MS_PER_MINUTE;
    }
    const peakConcurrent = intervals.length > 0 ? maxSimultaneousUsage(intervals) : 0;
    result.push({
      resourceId: resource.id,
      name: resource.name,
      allocationCount: intervals.length,
      peakConcurrent,
      committedMinutes,
      utilizationRate: periodMinutes > 0 ? committedMinutes / periodMinutes : null,
      conflict: peakConcurrent > 1,
    });
  }
  return result.sort((left, right) => left.name.localeCompare(right.name));
}

// ---------------------------------------------------------------------------
// Sesiones grupales y plazas
// ---------------------------------------------------------------------------

export interface MetricGroupSessionRow {
  id: string;
  name: string;
  startsAt: Date;
  endsAt: Date;
  capacityMax: number;
  capacityMin: number | null;
  priceMode: string;
  priceCents: number;
}

export interface MetricSessionSeatRow {
  sessionId: string;
  status: string;
}

export interface GroupSessionMetricRow {
  id: string;
  name: string;
  startsAt: Date;
  endsAt: Date;
  capacityMax: number;
  capacityMin: number | null;
  occupied: number;
  attended: number;
  noShow: number;
  held: number;
  booked: number;
  available: number;
  occupancyRate: number | null;
  belowMinimum: boolean;
}

export interface GroupSessionStats {
  count: number;
  capacityMax: number;
  capacityMin: number;
  seatsOccupied: number;
  seatsAvailable: number;
  seatsAttended: number;
  seatsNoShow: number;
  seatsHeld: number;
  seatsBooked: number;
  occupancyRate: number | null;
  weightedOccupancyRate: number | null;
  belowMinimumCount: number;
  sessions: GroupSessionMetricRow[];
}

export function computeGroupSessionStats(
  sessions: readonly MetricGroupSessionRow[],
  seats: readonly MetricSessionSeatRow[],
): GroupSessionStats {
  const active = new Set(ACTIVE_SEAT_STATUSES);
  const bySession = new Map<string, Record<string, number>>();
  for (const seat of seats) {
    const counters = bySession.get(seat.sessionId) ?? {
      occupied: 0,
      attended: 0,
      noShow: 0,
      held: 0,
      booked: 0,
    };
    if (active.has(seat.status)) {
      counters.occupied += 1;
      if (seat.status === "attended") counters.attended += 1;
      else if (seat.status === "no_show") counters.noShow += 1;
      else if (seat.status === "held") counters.held += 1;
      else if (seat.status === "booked") counters.booked += 1;
    }
    bySession.set(seat.sessionId, counters);
  }
  const rows: GroupSessionMetricRow[] = [];
  let capacityMax = 0;
  let capacityMin = 0;
  let seatsOccupied = 0;
  let seatsAvailable = 0;
  let seatsAttended = 0;
  let seatsNoShow = 0;
  let seatsHeld = 0;
  let seatsBooked = 0;
  let belowMinimumCount = 0;
  let occupiedSeatMinutes = 0;
  let capacitySeatMinutes = 0;
  for (const session of sessions) {
    const counters = bySession.get(session.id) ?? {
      occupied: 0,
      attended: 0,
      noShow: 0,
      held: 0,
      booked: 0,
    };
    const available = Math.max(0, session.capacityMax - counters.occupied);
    const durationMinutes = Math.max(
      0,
      (session.endsAt.getTime() - session.startsAt.getTime()) / MS_PER_MINUTE,
    );
    const belowMinimum =
      session.capacityMin !== null && counters.occupied < session.capacityMin;
    capacityMax += session.capacityMax;
    capacityMin += session.capacityMin ?? 0;
    seatsOccupied += counters.occupied;
    seatsAvailable += available;
    seatsAttended += counters.attended;
    seatsNoShow += counters.noShow;
    seatsHeld += counters.held;
    seatsBooked += counters.booked;
    if (belowMinimum) belowMinimumCount += 1;
    occupiedSeatMinutes += counters.occupied * durationMinutes;
    capacitySeatMinutes += session.capacityMax * durationMinutes;
    rows.push({
      id: session.id,
      name: session.name,
      startsAt: session.startsAt,
      endsAt: session.endsAt,
      capacityMax: session.capacityMax,
      capacityMin: session.capacityMin,
      occupied: counters.occupied,
      attended: counters.attended,
      noShow: counters.noShow,
      held: counters.held,
      booked: counters.booked,
      available,
      occupancyRate: session.capacityMax > 0 ? counters.occupied / session.capacityMax : null,
      belowMinimum,
    });
  }
  return {
    count: sessions.length,
    capacityMax,
    capacityMin,
    seatsOccupied,
    seatsAvailable,
    seatsAttended,
    seatsNoShow,
    seatsHeld,
    seatsBooked,
    occupancyRate: capacityMax > 0 ? seatsOccupied / capacityMax : null,
    weightedOccupancyRate:
      capacitySeatMinutes > 0 ? occupiedSeatMinutes / capacitySeatMinutes : null,
    belowMinimumCount,
    sessions: rows,
  };
}

// ---------------------------------------------------------------------------
// Top servicios / variantes / packs
// ---------------------------------------------------------------------------

export interface TopServiceRow {
  id: string;
  name: string;
  booked: number;
  completed: number;
}

export interface TopVariantRow {
  id: string;
  name: string;
  serviceId: string;
  serviceName: string;
  booked: number;
  completed: number;
}

export interface TopPackRow {
  id: string;
  name: string;
  sales: number;
  completed: number;
}

export interface TopRankings {
  services: TopServiceRow[];
  variants: TopVariantRow[];
  packs: TopPackRow[];
}

export function computeTopRankings(input: {
  bookings: readonly MetricBookingRow[];
  serviceNames?: ReadonlyMap<string, string> | Record<string, string>;
  variants?: ReadonlyMap<string, { name: string; serviceId: string }> | Record<string, { name: string; serviceId: string }>;
  packNames?: ReadonlyMap<string, string> | Record<string, string>;
  limit?: number;
}): TopRankings {
  const limit = Math.max(1, Math.min(input.limit ?? 10, 100));
  const serviceName = (id: string) =>
    input.serviceNames instanceof Map ? input.serviceNames.get(id) : (input.serviceNames as Record<string, string> | undefined)?.[id];
  const variantInfo = (id: string) =>
    input.variants instanceof Map ? input.variants.get(id) : (input.variants as Record<string, { name: string; serviceId: string }> | undefined)?.[id];
  const packName = (id: string) =>
    input.packNames instanceof Map ? input.packNames.get(id) : (input.packNames as Record<string, string> | undefined)?.[id];

  const services = new Map<string, { name: string; booked: number; completed: number }>();
  const variants = new Map<
    string,
    { name: string; serviceId: string; serviceName: string; booked: number; completed: number }
  >();
  const packs = new Map<string, { name: string; sales: number; completed: number }>();

  for (const booking of input.bookings) {
    if (booking.status === "cancelled" || booking.status === "expired") continue;
    if (booking.packId) {
      const entry = packs.get(booking.packId) ?? {
        name: packName(booking.packId) ?? booking.packId,
        sales: 0,
        completed: 0,
      };
      entry.sales += 1;
      if (booking.status === "completed") entry.completed += 1;
      packs.set(booking.packId, entry);
    }
    for (const item of booking.items) {
      if (item.fulfillment === "cancelled") continue;
      const completed = item.fulfillment === "completed";
      const serviceEntry = services.get(item.serviceId) ?? {
        name:
          item.serviceNameSnapshot ??
          serviceName(item.serviceId) ??
          item.serviceId,
        booked: 0,
        completed: 0,
      };
      serviceEntry.booked += 1;
      if (completed) serviceEntry.completed += 1;
      services.set(item.serviceId, serviceEntry);
      if (item.variantId) {
        const info = variantInfo(item.variantId);
        const variantEntry = variants.get(item.variantId) ?? {
          name: info?.name ?? item.variantId,
          serviceId: info?.serviceId ?? item.serviceId,
          serviceName:
            item.serviceNameSnapshot ??
            serviceName(info?.serviceId ?? item.serviceId) ??
            item.serviceId,
          booked: 0,
          completed: 0,
        };
        variantEntry.booked += 1;
        if (completed) variantEntry.completed += 1;
        variants.set(item.variantId, variantEntry);
      }
    }
  }

  const serviceRows: TopServiceRow[] = [...services.entries()]
    .map(([id, entry]) => ({ id, ...entry }))
    .sort(
      (left, right) =>
        right.booked - left.booked ||
        right.completed - left.completed ||
        left.name.localeCompare(right.name),
    )
    .slice(0, limit);
  const variantRows: TopVariantRow[] = [...variants.entries()]
    .map(([id, entry]) => ({ id, ...entry }))
    .sort(
      (left, right) =>
        right.booked - left.booked ||
        right.completed - left.completed ||
        left.name.localeCompare(right.name),
    )
    .slice(0, limit);
  const packRows: TopPackRow[] = [...packs.entries()]
    .map(([id, entry]) => ({ id, ...entry }))
    .sort(
      (left, right) =>
        right.sales - left.sales ||
        right.completed - left.completed ||
        left.name.localeCompare(right.name),
    )
    .slice(0, limit);
  return { services: serviceRows, variants: variantRows, packs: packRows };
}

// ---------------------------------------------------------------------------
// Importes
// ---------------------------------------------------------------------------

export interface AmountStats {
  forecastCents: number | null;
  realizedCents: number | null;
  collectedCents: null;
  collectedAvailable: false;
}

/**
 * Importe previsto = items no cancelados de reservas pendientes de realizar
 * (`pending`, `confirmed`, `in_progress`; las completadas van a realizado).
 * Valor realizado = items completados. Cobros siempre no disponible en 1.0.
 */
export function computeAmounts(
  bookings: readonly MetricBookingRow[],
  includeFinancial: boolean,
): AmountStats {
  let forecast = 0;
  let realized = 0;
  const activeStates = new Set<string>(FORECAST_STATUSES);
  for (const booking of bookings) {
    if (activeStates.has(booking.status)) {
      for (const item of booking.items) {
        if (item.fulfillment === "cancelled") continue;
        forecast += item.priceCents;
      }
    }
    if (booking.status === "cancelled" || booking.status === "expired") continue;
    for (const item of booking.items) {
      if (item.fulfillment === "completed") realized += item.priceCents;
    }
  }
  return {
    forecastCents: includeFinancial ? forecast : null,
    realizedCents: includeFinancial ? realized : null,
    collectedCents: null,
    collectedAvailable: false,
  };
}

// ---------------------------------------------------------------------------
// Snapshot y consultas Prisma
// ---------------------------------------------------------------------------

export interface MetricsSnapshotBase {
  period: PeriodWindow;
  timezone: string;
  currency: string;
  filters: NormalizedMetricFilters;
  scope: MetricsScope;
  bookings: BookingStatusStats;
  services: ServicePerformanceStats;
  cancellations: ReturnType<typeof computeCancellationStats>;
  customers: CustomerClassification;
  occupancy: OccupancyStats;
  capacity: {
    exclusive: ExclusiveResourceCapacity[];
    shared: SharedResourceCapacity[];
  };
  groupSessions: GroupSessionStats;
  top: TopRankings;
  amounts: AmountStats;
}

export interface DashboardMetricsSnapshot extends MetricsSnapshotBase {
  compare: boolean;
  generatedAt: string;
  comparison: MetricsSnapshotBase | null;
}

export interface GetMetricsSnapshotInput {
  /** Fecha local inclusiva `YYYY-MM-DD` o instante Date (semibierto). */
  from: Date | string;
  /** Fecha local inclusiva `YYYY-MM-DD` o instante Date (semibierto). */
  to: Date | string;
  timezone: string;
  filters?: DashboardMetricFilters;
  scope?: MetricsScope;
  /** Solo debe ser true si el actor tiene `report.financial`. */
  includeFinancial?: boolean;
  currency?: string;
  /** `now` no se usa para el rango explícito; se conserva por simetría. */
  now?: Date;
  topLimit?: number;
}

function listDates(fromDate: string, toDate: string): string[] {
  const dates: string[] = [];
  let cursor = Temporal.PlainDate.from(fromDate);
  const end = Temporal.PlainDate.from(toDate);
  while (Temporal.PlainDate.compare(cursor, end) <= 0) {
    dates.push(cursor.toString());
    cursor = cursor.add({ days: 1 });
  }
  return dates;
}

function bookingStaffMatchWhere(staffId: string): Prisma.BookingWhereInput {
  return {
    OR: [
      { items: { some: { staffId } } },
      { allocations: { some: { staffId, releasedAt: null } } },
      { envelope: { is: { staffId } } },
    ],
  };
}

function statusInWhere(statuses: readonly BookingDisplayStatus[]): Prisma.BookingWhereInput {
  if (statuses.length === 0) return { id: { in: [] } };
  return { OR: statuses.map((status) => displayStatusWhere(status)) };
}

function bookingFilterConditions(
  filters: NormalizedMetricFilters,
  options: { includeStatus: boolean },
): Prisma.BookingWhereInput[] {
  const conditions: Prisma.BookingWhereInput[] = [];
  if (filters.serviceId) {
    conditions.push({
      items: { some: { serviceId: filters.serviceId } },
    });
  }
  if (filters.categoryId) {
    conditions.push({
      items: { some: { service: { categoryId: filters.categoryId } } },
    });
  }
  if (filters.resourceId) {
    conditions.push({
      OR: [
        {
          resourceExclusiveAllocations: {
            some: { resourceId: filters.resourceId },
          },
        },
        {
          resourceSharedUsages: {
            some: { resourceId: filters.resourceId },
          },
        },
      ],
    });
  }
  if (options.includeStatus && filters.status) {
    conditions.push(displayStatusWhere(filters.status));
  }
  return conditions;
}

function bookingScopeWhere(input: {
  scope: MetricsScope;
  filters: NormalizedMetricFilters;
  emptyScope: boolean;
}): Prisma.BookingWhereInput {
  const staffId =
    input.scope.kind === "staff" ? input.scope.staffId : input.filters.staffId;
  const conditions: Prisma.BookingWhereInput[] = [];
  if (input.emptyScope) {
    conditions.push({ id: "__metrics_no_scope__" });
  }
  if (staffId) conditions.push(bookingStaffMatchWhere(staffId));
  conditions.push(
    ...bookingFilterConditions(input.filters, { includeStatus: true }),
  );
  return conditions.length > 0 ? { AND: conditions } : {};
}

/**
 * Minutos disponibles por profesional y fecha local usando las mismas ventanas
 * efectivas que el dashboard (reglas/temporadas/excepciones/cierres/ausencias/
 * bloqueos). Exportado para el desglose de productividad por profesional de
 * informes (BC-REP-01).
 */
export async function loadAvailableMinutesByStaff(input: {
  db: DbClient;
  staffIds: readonly string[];
  dates: readonly string[];
  timezone: string;
  from: Date;
  to: Date;
}): Promise<Record<string, Record<string, number>>> {
  const result: Record<string, Record<string, number>> = {};
  for (const staffId of input.staffIds) {
    result[staffId] = Object.fromEntries(
      input.dates.map((date) => [date, 0]),
    ) as Record<string, number>;
  }
  if (input.staffIds.length === 0 || input.dates.length === 0) return result;

  const firstDateValue = new Date(`${input.dates[0]}T00:00:00.000Z`);
  const lastDateValue = new Date(
    `${input.dates[input.dates.length - 1]}T00:00:00.000Z`,
  );
  const nextDateValue = new Date(
    `${nextLocalDate(input.dates[input.dates.length - 1])}T00:00:00.000Z`,
  );

  const staffIdFilter = { in: [...input.staffIds] };
  const [
    businessRows,
    staffHourRows,
    ruleRows,
    seasonRows,
    exceptionRows,
    closureRows,
    absenceRows,
    blockRows,
  ] = await Promise.all([
    input.db.businessHour.findMany({
      orderBy: [{ dayOfWeek: "asc" }, { opensMinute: "asc" }],
      select: { dayOfWeek: true, opensMinute: true, closesMinute: true },
    }),
    input.db.staffHour.findMany({
      where: { staffId: staffIdFilter },
      orderBy: [{ dayOfWeek: "asc" }, { opensMinute: "asc" }],
      select: { staffId: true, dayOfWeek: true, opensMinute: true, closesMinute: true },
    }),
    input.db.scheduleRule.findMany({
      where: {
        active: true,
        OR: [
          { scopeType: "BUSINESS" },
          { scopeType: "STAFF", staffId: staffIdFilter },
        ],
      },
      select: {
        scopeType: true,
        staffId: true,
        resourceId: true,
        dayOfWeek: true,
        opensMinute: true,
        closesMinute: true,
        active: true,
      },
    }),
    input.db.scheduleSeason.findMany({
      where: {
        active: true,
        startsOn: { lte: lastDateValue },
        endsOn: { gte: firstDateValue },
        OR: [
          { scopeType: "BUSINESS" },
          { scopeType: "STAFF", staffId: staffIdFilter },
        ],
      },
      select: {
        scopeType: true,
        staffId: true,
        resourceId: true,
        startsOn: true,
        endsOn: true,
        weekly: true,
        active: true,
      },
    }),
    input.db.scheduleException.findMany({
      where: {
        active: true,
        date: { gte: firstDateValue, lt: nextDateValue },
        OR: [
          { scopeType: "BUSINESS" },
          { scopeType: "STAFF", staffId: staffIdFilter },
        ],
      },
      select: {
        scopeType: true,
        staffId: true,
        resourceId: true,
        date: true,
        kind: true,
        opensMinute: true,
        closesMinute: true,
        active: true,
      },
    }),
    input.db.businessClosure.findMany({
      where: { startsAt: { lt: input.to }, endsAt: { gt: input.from } },
      select: { startsAt: true, endsAt: true },
    }),
    input.db.staffAbsence.findMany({
      where: {
        staffId: staffIdFilter,
        startsAt: { lt: input.to },
        endsAt: { gt: input.from },
      },
      select: { staffId: true, startsAt: true, endsAt: true },
    }),
    input.db.manualBlock.findMany({
      where: {
        OR: [{ staffId: null }, { staffId: staffIdFilter }],
        startsAt: { lt: input.to },
        endsAt: { gt: input.from },
      },
      select: { staffId: true, startsAt: true, endsAt: true },
    }),
  ]);

  const staffHoursByStaff = new Map<string, WeeklyRangeLike[]>();
  for (const row of staffHourRows) {
    const list = staffHoursByStaff.get(row.staffId) ?? [];
    list.push({
      dayOfWeek: row.dayOfWeek,
      opensMinute: row.opensMinute,
      closesMinute: row.closesMinute,
    });
    staffHoursByStaff.set(row.staffId, list);
  }
  const businessHours: WeeklyRangeLike[] = businessRows.map((row) => ({
    dayOfWeek: row.dayOfWeek,
    opensMinute: row.opensMinute,
    closesMinute: row.closesMinute,
  }));
  const rules: ScheduleRuleLike[] = ruleRows;
  const seasons: ScheduleSeasonLike[] = seasonRows;
  const exceptions: ScheduleExceptionLike[] = exceptionRows;
  const closures: ClosureLike[] = closureRows.map((row) => ({
    startsAt: row.startsAt,
    endsAt: row.endsAt,
  }));

  for (const date of input.dates) {
    for (const staffId of input.staffIds) {
      const windows = resolveEffectiveScheduleWindows({
        date,
        timezone: input.timezone,
        businessHours,
        staffHoursByStaff,
        rules,
        seasons,
        exceptions,
        closures,
        staffId,
      });
      const cuts: InstantInterval[] = [];
      for (const absence of absenceRows) {
        if (absence.staffId === staffId) {
          cuts.push({ start: absence.startsAt, end: absence.endsAt });
        }
      }
      for (const block of blockRows) {
        if (block.staffId === null || block.staffId === staffId) {
          cuts.push({ start: block.startsAt, end: block.endsAt });
        }
      }
      result[staffId][date] = sumIntervalMinutes(
        subtractIntervals(windows, cuts),
      );
    }
  }
  return result;
}

async function loadAvailableMinutes(input: {
  db: DbClient;
  staffIds: readonly string[];
  dates: readonly string[];
  timezone: string;
  from: Date;
  to: Date;
}): Promise<Record<string, number>> {
  const byStaff = await loadAvailableMinutesByStaff(input);
  const result = Object.fromEntries(input.dates.map((date) => [date, 0])) as Record<
    string,
    number
  >;
  for (const staffId of input.staffIds) {
    for (const date of input.dates) {
      result[date] += byStaff[staffId]?.[date] ?? 0;
    }
  }
  return result;
}

async function loadMetricBookings(
  db: DbClient,
  where: Prisma.BookingWhereInput,
): Promise<MetricBookingRow[]> {
  const bookingRows = await db.booking.findMany({
    where,
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      commercialStatus: true,
      fulfillmentStatus: true,
      customerId: true,
      priceCents: true,
      packId: true,
      customer: { select: { mergedIntoId: true } },
      envelope: {
        select: { envelopeFrom: true, envelopeUntil: true, staffId: true },
      },
      items: {
        orderBy: [{ order: "asc" }, { id: "asc" }],
        select: {
          id: true,
          serviceId: true,
          variantId: true,
          staffId: true,
          fulfillment: true,
          priceCents: true,
          durationMinutes: true,
          startsAt: true,
          endsAt: true,
          serviceNameSnapshot: true,
        },
      },
      allocations: {
        where: { releasedAt: null },
        select: { staffId: true },
      },
    },
  });
  return bookingRows.map((row) => {
    const activeItems = row.items.filter((item) => item.fulfillment !== "cancelled");
    const items = activeItems.length > 0 ? activeItems : row.items;
    const first = items[0];
    const last = items[items.length - 1];
    const startsAt =
      first?.startsAt ?? row.envelope?.envelopeFrom ?? new Date(0);
    const endsAt = last?.endsAt ?? row.envelope?.envelopeUntil ?? startsAt;
    const staffIds = new Set<string>();
    if (row.envelope?.staffId) staffIds.add(row.envelope.staffId);
    for (const item of row.items) {
      if (item.staffId) staffIds.add(item.staffId);
    }
    for (const allocation of row.allocations) {
      staffIds.add(allocation.staffId);
    }
    const staffIdList = [...staffIds];
    const durationMinutes = items.reduce(
      (sum, item) => sum + item.durationMinutes,
      0,
    );
    return {
      id: row.id,
      startsAt,
      endsAt,
      status: deriveBookingDisplayStatus({
        commercialStatus: row.commercialStatus,
        fulfillmentStatus: row.fulfillmentStatus,
      }),
      staffId: staffIdList[0] ?? null,
      staffIds: staffIdList,
      serviceId: first?.serviceId ?? "",
      customerId: row.customerId,
      customerMergedIntoId: row.customer?.mergedIntoId ?? null,
      priceCents: row.priceCents,
      packId: row.packId,
      durationMinutes,
      items: row.items,
    };
  });
}

async function computeSnapshotBase(input: {
  db: DbClient;
  period: PeriodWindow;
  filters: NormalizedMetricFilters;
  scope: MetricsScope;
  includeFinancial: boolean;
  currency: string;
  topLimit?: number;
}): Promise<MetricsSnapshotBase> {
  const { db, period, filters, scope, includeFinancial, currency } = input;
  const emptyScope = scope.kind === "staff" && scope.staffId === null;
  const effectiveStaffId =
    scope.kind === "staff" ? scope.staffId : filters.staffId;
  const dates = listDates(period.fromDate, period.toDate);
  const baseWhere = bookingScopeWhere({ scope, filters, emptyScope });
  const where: Prisma.BookingWhereInput = emptyScope
    ? baseWhere
    : {
        AND: [
          baseWhere,
          {
            items: {
              some: { startsAt: { gte: period.from, lt: period.to } },
            },
          },
        ],
      };

  const capacityConditions: Prisma.BookingWhereInput[] = [];
  if (effectiveStaffId) {
    capacityConditions.push(bookingStaffMatchWhere(effectiveStaffId));
  }
  capacityConditions.push(
    ...bookingFilterConditions(filters, { includeStatus: true }),
  );
  if (!filters.status) {
    capacityConditions.push({
      commercialStatus: { notIn: ["cancelled", "expired"] },
    });
  }
  const capacityBookingWhere: Prisma.BookingWhereInput = emptyScope
    ? { id: "__metrics_no_scope__" }
    : capacityConditions.length > 0
      ? { AND: capacityConditions }
      : {};

  const [
    bookings,
    sessionRows,
    resourceRows,
    exclusiveRows,
    sharedRows,
    staffRows,
  ] = await Promise.all([
    emptyScope
      ? Promise.resolve([])
      : loadMetricBookings(db, where).then((rows) =>
          rows.filter(
            (booking) =>
              booking.startsAt.getTime() >= period.from.getTime() &&
              booking.startsAt.getTime() < period.to.getTime(),
          ),
        ),
    emptyScope
      ? Promise.resolve([])
      : db.groupSession.findMany({
          where: {
            startsAt: { gte: period.from, lt: period.to },
            ...(effectiveStaffId ? { staffId: effectiveStaffId } : {}),
            ...(filters.serviceId ? { serviceId: filters.serviceId } : {}),
            ...(filters.resourceId ? { resourceId: filters.resourceId } : {}),
            ...(filters.categoryId
              ? { service: { categoryId: filters.categoryId } }
              : {}),
          },
          select: {
            id: true,
            name: true,
            startsAt: true,
            endsAt: true,
            capacityMax: true,
            capacityMin: true,
            priceMode: true,
            priceCents: true,
          },
        }),
    db.resource.findMany({
      select: { id: true, name: true, kind: true, capacity: true },
    }),
    emptyScope
      ? Promise.resolve([])
      : db.resourceExclusiveAllocation.findMany({
          where: {
            releasedAt: null,
            occupiedFrom: { lt: period.to },
            occupiedUntil: { gt: period.from },
            ...(filters.resourceId ? { resourceId: filters.resourceId } : {}),
            booking: capacityBookingWhere,
          },
          select: { resourceId: true, occupiedFrom: true, occupiedUntil: true },
        }),
    emptyScope
      ? Promise.resolve([])
      : db.resourceSharedUsage.findMany({
          where: {
            releasedAt: null,
            startsAt: { lt: period.to },
            endsAt: { gt: period.from },
            ...(filters.resourceId ? { resourceId: filters.resourceId } : {}),
            booking: capacityBookingWhere,
          },
          select: { resourceId: true, startsAt: true, endsAt: true, quantity: true },
        }),
    emptyScope
      ? Promise.resolve([])
      : effectiveStaffId
        ? db.staff.findMany({
            where: { id: effectiveStaffId, active: true },
            select: { id: true },
          })
        : db.staff.findMany({
            where: { active: true },
            select: { id: true },
          }),
  ]);

  const candidateCustomerIds = canonicalCustomerIds(bookings);
  const priorConditions = bookingFilterConditions(filters, {
    includeStatus: false,
  });
  const priorWhere: Prisma.BookingWhereInput = {
    ...(candidateCustomerIds.length > 0
      ? { customerId: { in: candidateCustomerIds } }
      : { id: "__metrics_no_customers__" }),
    AND: [
      { items: { some: { startsAt: { lt: period.from } } } },
      statusInWhere(VALID_CUSTOMER_BOOKING_STATUSES),
      ...(effectiveStaffId ? [bookingStaffMatchWhere(effectiveStaffId)] : []),
      ...priorConditions,
    ],
  };

  const sessionIds = sessionRows.map((row) => row.id);
  const variantIds = [
    ...new Set(
      bookings.flatMap((booking) =>
        booking.items
          .map((item) => item.variantId)
          .filter((id): id is string => Boolean(id)),
      ),
    ),
  ];
  const packIds = [
    ...new Set(
      bookings
        .map((booking) => booking.packId)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const serviceNameById = new Map<string, string>();
  for (const booking of bookings) {
    for (const item of booking.items) {
      if (item.serviceNameSnapshot) {
        serviceNameById.set(item.serviceId, item.serviceNameSnapshot);
      }
    }
  }

  const [
    priorRows,
    seatRows,
    variantRows,
    packRows,
    availableMinutesByDate,
  ] = await Promise.all([
    candidateCustomerIds.length > 0 && !emptyScope
      ? db.booking.groupBy({
          by: ["customerId"],
          where: priorWhere,
          _count: { _all: true },
        })
      : Promise.resolve([]),
    sessionIds.length > 0
      ? db.groupSessionSeat.groupBy({
          by: ["sessionId", "status"],
          where: { sessionId: { in: sessionIds } },
          _count: { _all: true },
        })
      : Promise.resolve([]),
    variantIds.length > 0
      ? db.serviceVariant.findMany({
          where: { id: { in: variantIds } },
          select: { id: true, name: true, serviceId: true },
        })
      : Promise.resolve([]),
    packIds.length > 0
      ? db.pack.findMany({
          where: { id: { in: packIds } },
          select: { id: true, name: true },
        })
      : Promise.resolve([]),
    loadAvailableMinutes({
      db,
      staffIds: staffRows.map((row) => row.id),
      dates,
      timezone: period.timezone,
      from: period.from,
      to: period.to,
    }),
  ]);

  const seatRowsFlat: MetricSessionSeatRow[] = seatRows.flatMap((row) =>
    Array.from({ length: row._count._all }, () => ({
      sessionId: row.sessionId,
      status: row.status,
    })),
  );
  const variantMap = new Map(
    variantRows.map((row) => [row.id, { name: row.name, serviceId: row.serviceId }]),
  );
  for (const row of variantRows) {
    const serviceName = serviceNameById.get(row.serviceId);
    if (serviceName) {
      // El servicio de una variante se resuelve desde el snapshot de items; si
      // no hay snapshot se muestra el id como fallback.
      const existing = variantMap.get(row.id)!;
      variantMap.set(row.id, { ...existing, serviceId: existing.serviceId });
    }
  }
  const packMap = new Map(packRows.map((row) => [row.id, row.name]));

  const bookingsStats = countBookingsByStatus(bookings);
  const services = countServicesPerformed(bookings);
  const cancellations = computeCancellationStats(bookings);
  const customers = classifyCustomers(
    bookings,
    priorRows.map((row) => String(row.customerId)),
  );
  const occupancy = computeOccupancy({
    bookings,
    dates,
    availableMinutesByDate,
    timezone: period.timezone,
    from: period.from,
    to: period.to,
  });
  const capacity = {
    exclusive: computeExclusiveResourceCapacity(
      resourceRows,
      exclusiveRows,
      period.from,
      period.to,
    ),
    shared: computeSharedResourceCapacity(
      resourceRows,
      sharedRows,
      period.from,
      period.to,
    ),
  };
  const groupSessions = computeGroupSessionStats(sessionRows, seatRowsFlat);
  const top = computeTopRankings({
    bookings,
    serviceNames: serviceNameById,
    variants: variantMap,
    packNames: packMap,
    limit: input.topLimit,
  });
  const amounts = computeAmounts(bookings, includeFinancial);

  return {
    period,
    timezone: period.timezone,
    currency,
    filters,
    scope,
    bookings: bookingsStats,
    services,
    cancellations,
    customers,
    occupancy,
    capacity,
    groupSessions,
    top,
    amounts,
  };
}

/**
 * Snapshot completo de métricas para dashboard/informes. Todas las consultas
 * usan `select` acotado y se agrupan sin N+1; el scope explícito se aplica en
 * cada `where` además del cliente Prisma recibido.
 */
export async function getMetricsSnapshot(
  db: DbClient,
  input: GetMetricsSnapshotInput,
): Promise<DashboardMetricsSnapshot> {
  const timezone = assertTimezone(input.timezone);
  const period = normalizeRangeInput(input.from, input.to, timezone);
  const filters = normalizeFilters(input.filters);
  const scope: MetricsScope = input.scope ?? { kind: "business" };
  const includeFinancial = input.includeFinancial === true;
  let currency = input.currency?.trim();
  if (!currency) {
    const settings = await db.businessSettings.findUnique({
      where: { id: 1 },
      select: { currency: true },
    });
    currency = settings?.currency?.trim() || "EUR";
  }
  const compare = parseCompareFlag(
    (input.filters as { compare?: unknown } | undefined)?.compare,
  );
  const base = await computeSnapshotBase({
    db,
    period,
    filters,
    scope,
    includeFinancial,
    currency,
    topLimit: input.topLimit,
  });
  let comparison: MetricsSnapshotBase | null = null;
  if (compare) {
    const previous = previousPeriod(period);
    comparison = await computeSnapshotBase({
      db,
      period: previous,
      filters,
      scope,
      includeFinancial,
      currency,
      topLimit: input.topLimit,
    });
  }
  return {
    ...base,
    compare,
    generatedAt: new Date().toISOString(),
    comparison,
  };
}

export interface GetMetricsSnapshotForUserInput {
  from: Date | string;
  to: Date | string;
  timezone: string;
  filters?: DashboardMetricFilters;
  currency?: string;
  topLimit?: number;
}

/**
 * Atajo autorizado para informes (BC-REP-01): resuelve `canView` y el scope
 * explícito del usuario (negocio o `Staff.userId = user.id`) y aplica el
 * permiso `report.financial` a los importes. Devuelve `null` si no puede ver
 * métricas (fail-closed).
 */
export async function getMetricsSnapshotForUser(
  db: DbClient,
  user: unknown,
  input: GetMetricsSnapshotForUserInput,
): Promise<DashboardMetricsSnapshot | null> {
  const { access, scope } = await resolveMetricsScope(db, user);
  if (!access.canView || !scope) return null;
  return getMetricsSnapshot(db, {
    from: input.from,
    to: input.to,
    timezone: input.timezone,
    filters: input.filters,
    scope,
    includeFinancial: access.canViewFinancial,
    currency: input.currency,
    topLimit: input.topLimit,
  });
}

// ---------------------------------------------------------------------------
// Desglose por profesional (BC-REP-01)
// ---------------------------------------------------------------------------

export interface StaffProductivityRow {
  staffId: string;
  staffName: string;
  bookings: BookingStatusStats;
  services: ServicePerformanceStats;
  cancellations: ReturnType<typeof computeCancellationStats>;
  occupancy: OccupancyStats;
  amounts: AmountStats;
}

/**
 * Calcula la productividad por profesional reutilizando exactamente los
 * helpers puros del snapshot (estado de reservas, servicios realizados,
 * cancelaciones/no-show, ocupación con ventanas efectivas e importes).
 */
export function computeStaffProductivity(input: {
  staff: readonly { id: string; firstName: string; lastName: string }[];
  bookings: readonly MetricBookingRow[];
  dates: readonly string[];
  availableMinutesByStaffDate: Readonly<
    Record<string, Readonly<Record<string, number>>>
  >;
  timezone: string;
  from: Date;
  to: Date;
  includeFinancial: boolean;
}): StaffProductivityRow[] {
  return input.staff
    .map((person) => {
      const staffBookings = input.bookings.filter((booking) =>
        booking.staffIds
          ? booking.staffIds.includes(person.id)
          : booking.staffId === person.id,
      );
      const availableMinutesByDate = {
        ...(input.availableMinutesByStaffDate[person.id] ?? {}),
      };
      return {
        staffId: person.id,
        staffName: `${person.firstName} ${person.lastName}`.trim(),
        bookings: countBookingsByStatus(staffBookings),
        services: countServicesPerformed(staffBookings),
        cancellations: computeCancellationStats(staffBookings),
        occupancy: computeOccupancy({
          bookings: staffBookings,
          dates: input.dates,
          availableMinutesByDate,
          timezone: input.timezone,
          from: input.from,
          to: input.to,
        }),
        amounts: computeAmounts(staffBookings, input.includeFinancial),
      };
    })
    .sort((left, right) => left.staffName.localeCompare(right.staffName));
}

export interface GetStaffReportBreakdownInput {
  from: Date | string;
  to: Date | string;
  timezone: string;
  filters?: DashboardMetricFilters;
  scope?: MetricsScope;
  includeFinancial?: boolean;
  currency?: string;
  now?: Date;
}

export interface StaffReportBreakdown {
  period: PeriodWindow;
  filters: NormalizedMetricFilters;
  currency: string;
  staff: StaffProductivityRow[];
}

/**
 * Desglose autorizado por profesional para el informe de productividad.
 * Aplica el scope explícito (staff solo su ficha; negocio según filtro) y
 * reutiliza las ventanas efectivas y consultas de métricas.
 */
export async function getStaffReportBreakdown(
  db: DbClient,
  input: GetStaffReportBreakdownInput,
): Promise<StaffReportBreakdown> {
  const timezone = assertTimezone(input.timezone);
  const period = normalizeRangeInput(input.from, input.to, timezone);
  const filters = normalizeFilters(input.filters);
  const scope: MetricsScope = input.scope ?? { kind: "business" };
  const includeFinancial = input.includeFinancial === true;
  let currency = input.currency?.trim();
  if (!currency) {
    const settings = await db.businessSettings.findUnique({
      where: { id: 1 },
      select: { currency: true },
    });
    currency = settings?.currency?.trim() || "EUR";
  }
  const emptyScope = scope.kind === "staff" && scope.staffId === null;
  if (emptyScope) {
    return { period, filters, currency, staff: [] };
  }
  const effectiveStaffId =
    scope.kind === "staff" ? scope.staffId : filters.staffId;
  const dates = listDates(period.fromDate, period.toDate);
  const baseWhere = bookingScopeWhere({ scope, filters, emptyScope: false });
  const where: Prisma.BookingWhereInput = {
    AND: [
      baseWhere,
      {
        items: {
          some: { startsAt: { gte: period.from, lt: period.to } },
        },
      },
    ],
  };
  const [bookings, staffRows] = await Promise.all([
    loadMetricBookings(db, where).then((rows) =>
      rows.filter(
        (booking) =>
          booking.startsAt.getTime() >= period.from.getTime() &&
          booking.startsAt.getTime() < period.to.getTime(),
      ),
    ),
    effectiveStaffId
      ? db.staff.findMany({
          where: { id: effectiveStaffId },
          select: { id: true, firstName: true, lastName: true },
        })
      : db.staff.findMany({
          where: { active: true },
          select: { id: true, firstName: true, lastName: true },
        }),
  ]);
  if (staffRows.length === 0) {
    return { period, filters, currency, staff: [] };
  }
  const availableMinutesByStaffDate = await loadAvailableMinutesByStaff({
    db,
    staffIds: staffRows.map((row) => row.id),
    dates,
    timezone: period.timezone,
    from: period.from,
    to: period.to,
  });
  return {
    period,
    filters,
    currency,
    staff: computeStaffProductivity({
      staff: staffRows,
      bookings,
      dates,
      availableMinutesByStaffDate,
      timezone: period.timezone,
      from: period.from,
      to: period.to,
      includeFinancial,
    }),
  };
}
