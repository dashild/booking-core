import { createHash } from "node:crypto";

import { Temporal } from "@js-temporal/polyfill";

import { prisma } from "../lib/prisma";
import {
  AUDIT_EVENT_TYPES,
  resolveAuditActor,
  writeAuditEvent,
} from "./audit";
import {
  ALL_BOOKING_STATUSES,
  getMetricsSnapshot,
  getStaffReportBreakdown,
  resolveMetricsScope,
  resolvePeriodFilters,
  type MetricsScope,
  type MetricsSnapshotBase,
  type ResolvedPeriodFilters,
  type StaffProductivityRow,
} from "./dashboard-metrics";
import type { BookingDisplayStatus } from "./booking-status-view";
import { currentUserCan, PermissionDeniedError } from "./rbac";
import {
  buildReportDownloadHeaders,
  REPORT_CSV_CONTENT_TYPE,
  REPORT_PDF_CONTENT_TYPE,
} from "./reports/http";
import {
  renderReportCsv,
  type ReportCsvLimits,
} from "./reports/reporting-csv";
import { renderReportPdf } from "./reports/reporting-pdf";
import type {
  ReportBrand,
  ReportCellValue,
  ReportColumn,
  ReportColumnAlign,
  ReportColumnFormat,
  ReportDocument,
  ReportLocale,
  ReportTable,
  ReportTableRow,
} from "./reports/types";

export * from "./reports/http";
export * from "./reports/reporting-csv";
export * from "./reports/reporting-pdf";
export * from "./reports/types";

/**
 * BC-REP-01 — Dominio de informes 1.0.
 *
 * Reutiliza `dashboard-metrics.ts` (snapshot y helpers puros) sin duplicar
 * fórmulas: ocupación, capacidad shared/exclusive, servicios, cancelaciones,
 * clientes canónicos, sesiones, rankings e importes previsto/realizado/cobros
 * (`collectedCents` siempre null / "—").
 *
 * Informes 1.0:
 * - `overview`: resumen (owner/recepción/negocio; staff solo su ámbito).
 * - `staff`: productividad por profesional (ocupación/servicios/cancelaciones/
 *   no-show; importes solo con `report.financial`).
 * - `resources`: recursos compartidos/exclusivos (usos, pico simultáneo,
 *   capacidad comprometida, utilización/conflictos).
 * - `sessions`: sesiones grupales y plazas/capacidad.
 * - `catalog`: top servicios, variantes y packs.
 * - `financial`: importes previstos/realizados y cobros "—" (requiere
 *   `report.financial`).
 *
 * Seguridad:
 * - `report.view` para ver; `report.export` para CSV/PDF; `report.financial`
 *   para importes. Sin permiso financiero no se generan filas/columnas/tablas
 *   financieras (ni en pantalla, ni CSV, ni PDF).
 * - Owner/recepción con `booking.view_all`/`booking.view_others` tienen ámbito
 *   negocio (recepción sin `report.financial` no ve importes). El resto queda
 *   en ámbito staff (`Staff.userId = actor.id`); sin ficha → tablas vacías
 *   (fail-closed). Un staff no puede filtrar por otro profesional.
 * - Filtros estrictos: fechas locales `YYYY-MM-DD` válidas y rango coherente;
 *   ids con formato seguro y existencia comprobada; estado en el enum; compare
 *   booleano. Errores sin PII.
 * - PII minimizada: solo agregados, nombres de profesional/recurso/servicio y
 *   sesión; nunca nombres/contactos/tokens de clientes ni participantes.
 * - Auditoría `report.viewed` al renderizar y `report.exported` al exportar,
 *   con metadatos allowlisted (reportKey, formato, rowCount, período,
 *   filterKeys/filterHash, locale, scope, includesFinancial).
 */

export type ReportKey =
  | "overview"
  | "staff"
  | "resources"
  | "sessions"
  | "catalog"
  | "financial";

export type ReportExportFormat = "csv" | "pdf";

export interface ReportLocalizedText {
  es: string;
  en: string;
}

export interface ReportDefinition {
  key: ReportKey;
  title: ReportLocalizedText;
  description: ReportLocalizedText;
  requiresFinancial: boolean;
}

export const REPORT_DEFINITIONS: readonly ReportDefinition[] = [
  {
    key: "overview",
    title: { es: "Resumen", en: "Summary" },
    description: {
      es: "Indicadores del negocio, servicios, clientes, ocupación, sesiones y rankings.",
      en: "Business indicators, services, customers, occupancy, sessions and rankings.",
    },
    requiresFinancial: false,
  },
  {
    key: "staff",
    title: {
      es: "Productividad por profesional",
      en: "Staff productivity",
    },
    description: {
      es: "Ocupación, servicios realizados, cancelaciones y no-show por profesional.",
      en: "Occupancy, performed services, cancellations and no-shows per staff member.",
    },
    requiresFinancial: false,
  },
  {
    key: "resources",
    title: { es: "Recursos y capacidad", en: "Resources and capacity" },
    description: {
      es: "Uso, pico simultáneo y capacidad comprometida de recursos compartidos y exclusivos.",
      en: "Usage, peak concurrency and committed capacity for shared and exclusive resources.",
    },
    requiresFinancial: false,
  },
  {
    key: "sessions",
    title: { es: "Sesiones grupales", en: "Group sessions" },
    description: {
      es: "Sesiones, plazas ocupadas/disponibles, asistencia y mínimos.",
      en: "Sessions, occupied/available seats, attendance and minimums.",
    },
    requiresFinancial: false,
  },
  {
    key: "catalog",
    title: {
      es: "Top servicios, variantes y packs",
      en: "Top services, variants and packs",
    },
    description: {
      es: "Ranking del periodo por unidades reservadas y completadas.",
      en: "Period ranking by booked and completed units.",
    },
    requiresFinancial: false,
  },
  {
    key: "financial",
    title: { es: "Importes y cobros", en: "Amounts and collections" },
    description: {
      es: "Importe previsto, realizado y cobros registrados (— en 1.0).",
      en: "Forecast, realized and collected amounts (— in 1.0).",
    },
    requiresFinancial: true,
  },
];

const DEFINITIONS_BY_KEY = new Map(
  REPORT_DEFINITIONS.map((definition) => [definition.key, definition]),
);

export type ReportErrorCode =
  | "invalid_filters"
  | "unknown_report"
  | "invalid_export"
  | "export_too_large";

export class ReportError extends Error {
  constructor(
    readonly code: ReportErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ReportError";
  }
}

export interface ReportActor {
  id: string;
  permissions: readonly string[];
  role?: string | null;
  locale?: string | null;
}

export interface ReportAccess {
  canView: boolean;
  canExport: boolean;
  canViewFinancial: boolean;
  scope: "business" | "staff";
}

/** Evalúa permisos de informes. `report.view` es obligatorio para todo. */
export function resolveReportAccess(user: unknown): ReportAccess {
  const canView = currentUserCan(user, "report.view");
  const businessScope =
    currentUserCan(user, "booking.view_all") ||
    currentUserCan(user, "booking.view_others");
  return {
    canView,
    canExport: canView && currentUserCan(user, "report.export"),
    canViewFinancial: canView && currentUserCan(user, "report.financial"),
    scope: businessScope ? "business" : "staff",
  };
}

/** Definiciones visibles según permisos (financiero solo con `report.financial`). */
export function listReportDefinitions(user: unknown): ReportDefinition[] {
  const access = resolveReportAccess(user);
  if (!access.canView) return [];
  return REPORT_DEFINITIONS.filter(
    (definition) => !definition.requiresFinancial || access.canViewFinancial,
  );
}

export interface NormalizedReportFilters {
  from: string | null;
  to: string | null;
  staffId: string | null;
  serviceId: string | null;
  resourceId: string | null;
  categoryId: string | null;
  status: BookingDisplayStatus | null;
  compare: boolean;
}

const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const ALLOWED_FILTER_KEYS = new Set([
  "from",
  "to",
  "periodFrom",
  "periodTo",
  "staffId",
  "serviceId",
  "resourceId",
  "categoryId",
  "status",
  "compare",
]);

function invalidFilters(message: string): never {
  throw new ReportError("invalid_filters", message);
}

function parseDateField(value: unknown, label: string): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") invalidFilters(`${label} no es una fecha válida.`);
  const trimmed = value.trim();
  if (!DATE_ONLY.test(trimmed)) {
    invalidFilters(`${label} debe usar YYYY-MM-DD.`);
  }
  try {
    return Temporal.PlainDate.from(trimmed).toString();
  } catch {
    invalidFilters(`${label} no es una fecha válida.`);
  }
}

function parseIdField(value: unknown, label: string): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") invalidFilters(`${label} no es un identificador válido.`);
  const trimmed = value.trim();
  if (!SAFE_ID.test(trimmed)) {
    invalidFilters(`${label} no es un identificador válido.`);
  }
  return trimmed;
}

function parseCompareField(value: unknown): boolean {
  if (value === undefined || value === null || value === "") return false;
  if (typeof value === "boolean") return value;
  if (typeof value !== "string") invalidFilters("compare no es válido.");
  const normalized = value.trim().toLowerCase();
  if (["1", "true", "on", "yes"].includes(normalized)) return true;
  if (["0", "false", "off", "no"].includes(normalized)) return false;
  invalidFilters("compare no es válido.");
}

/** Valida estrictamente los filtros de informe (sin consultar la BD). */
export function parseReportFilters(
  raw: Record<string, unknown> | undefined | null = {},
  options: { allowUnknownKeys?: boolean } = {},
): NormalizedReportFilters {
  const source = raw ?? {};
  if (!options.allowUnknownKeys) {
    for (const key of Object.keys(source)) {
      if (!ALLOWED_FILTER_KEYS.has(key)) {
        invalidFilters(`Filtro no reconocido: ${key.slice(0, 40)}.`);
      }
    }
  }
  const from = parseDateField(source.from ?? source.periodFrom, "from");
  const to = parseDateField(source.to ?? source.periodTo, "to");
  if ((from === null) !== (to === null)) {
    invalidFilters("Indica from y to juntos o déjalos vacíos.");
  }
  if (
    from &&
    to &&
    Temporal.PlainDate.compare(
      Temporal.PlainDate.from(from),
      Temporal.PlainDate.from(to),
    ) > 0
  ) {
    invalidFilters("El rango de fechas está invertido.");
  }
  let status: BookingDisplayStatus | null = null;
  if (source.status !== undefined && source.status !== null && source.status !== "") {
    if (typeof source.status !== "string") invalidFilters("Estado no válido.");
    const candidate = source.status.trim();
    if (!(ALL_BOOKING_STATUSES as readonly string[]).includes(candidate)) {
      invalidFilters("Estado no válido.");
    }
    status = candidate as BookingDisplayStatus;
  }
  return {
    from,
    to,
    staffId: parseIdField(source.staffId, "staffId"),
    serviceId: parseIdField(source.serviceId, "serviceId"),
    resourceId: parseIdField(source.resourceId, "resourceId"),
    categoryId: parseIdField(source.categoryId, "categoryId"),
    status,
    compare: parseCompareField(source.compare),
  };
}

export function resolveReportPeriod(
  filters: NormalizedReportFilters,
  timezone: string,
  now: Date = new Date(),
): ResolvedPeriodFilters {
  return resolvePeriodFilters(
    {
      periodFrom: filters.from ?? undefined,
      periodTo: filters.to ?? undefined,
      compare: filters.compare,
    },
    timezone,
    now,
  );
}

interface LoadedSettings {
  name: string;
  legalName: string | null;
  taxId: string | null;
  timezone: string;
  locale: string;
  currency: string;
  logoUrl: string | null;
}

async function loadSettings(db: typeof prisma): Promise<LoadedSettings> {
  const row = await db.businessSettings.findUnique({
    where: { id: 1 },
    select: {
      name: true,
      legalName: true,
      taxId: true,
      timezone: true,
      locale: true,
      currency: true,
      logoUrl: true,
    },
  });
  return {
    name: row?.name?.trim() || "BookingCore",
    legalName: row?.legalName?.trim() || null,
    taxId: row?.taxId?.trim() || null,
    timezone: row?.timezone?.trim() || "Europe/Madrid",
    locale: row?.locale?.trim() || "es-ES",
    currency: row?.currency?.trim() || "EUR",
    logoUrl: row?.logoUrl?.trim() || null,
  };
}

function resolveReportLocale(actor: ReportActor, settingsLocale: string): ReportLocale {
  const raw = (actor.locale ?? settingsLocale ?? "es").toString().toLowerCase();
  return raw.startsWith("en") ? "en" : "es";
}

function formatLocaleTag(locale: ReportLocale): string {
  return locale === "es" ? "es-ES" : "en-GB";
}

function localized(locale: ReportLocale, es: string, en: string): string {
  return locale === "es" ? es : en;
}

const STATUS_LABELS: Record<BookingDisplayStatus, ReportLocalizedText> = {
  pending: { es: "Pendiente", en: "Pending" },
  confirmed: { es: "Confirmada", en: "Confirmed" },
  in_progress: { es: "En curso", en: "In progress" },
  completed: { es: "Completada", en: "Completed" },
  cancelled: { es: "Cancelada", en: "Cancelled" },
  no_show: { es: "No presentada", en: "No-show" },
  interrupted: { es: "Interrumpida", en: "Interrupted" },
  expired: { es: "Caducada", en: "Expired" },
};

const COPY = {
  indicator: { es: "Indicador", en: "Indicator" },
  value: { es: "Valor", en: "Value" },
  previous: { es: "Periodo anterior", en: "Previous period" },
  variation: { es: "Variación", en: "Change" },
  table: { es: "Tabla", en: "Table" },
  type: { es: "Tipo", en: "Type" },
  name: { es: "Nombre", en: "Name" },
  units: { es: "Unidades", en: "Units" },
  completed: { es: "Completadas", en: "Completed" },
  service: { es: "Servicio", en: "Service" },
  variant: { es: "Variante", en: "Variant" },
  pack: { es: "Pack", en: "Pack" },
  sales: { es: "Ventas", en: "Sales" },
  services: { es: "Servicios", en: "Services" },
  concept: { es: "Concepto", en: "Concept" },
  amount: { es: "Importe", en: "Amount" },
  forecast: { es: "Importe previsto", en: "Forecast amount" },
  realized: { es: "Importe realizado", en: "Realized amount" },
  collected: { es: "Cobros registrados", en: "Collected payments" },
  cashNote: {
    es: "Sin pagos/cobros registrados en 1.0; el previsto no es cobrado.",
    en: "No payments/collections recorded in 1.0; forecast is not collected.",
  },
  staff: { es: "Profesional", en: "Staff" },
  bookings: { es: "Reservas", en: "Bookings" },
  cancelled: { es: "Canceladas", en: "Cancelled" },
  noShow: { es: "No presentadas", en: "No-shows" },
  performed: { es: "Servicios realizados", en: "Services performed" },
  availableHours: { es: "Horas disponibles", en: "Available hours" },
  bookedHours: { es: "Horas reservadas", en: "Booked hours" },
  occupancy: { es: "Ocupación", en: "Occupancy" },
  previousServices: {
    es: "Servicios periodo anterior",
    en: "Previous services",
  },
  previousOccupancy: {
    es: "Ocupación periodo anterior",
    en: "Previous occupancy",
  },
  forecastAmount: { es: "Importe previsto", en: "Forecast amount" },
  realizedAmount: { es: "Importe realizado", en: "Realized amount" },
  resource: { es: "Recurso", en: "Resource" },
  capacity: { es: "Capacidad", en: "Capacity" },
  uses: { es: "Usos", en: "Uses" },
  peak: { es: "Pico simultáneo", en: "Peak concurrent" },
  committedMinutes: { es: "Minutos comprometidos", en: "Committed minutes" },
  utilization: { es: "Utilización", en: "Utilization" },
  previousUtilization: {
    es: "Utilización anterior",
    en: "Previous utilization",
  },
  status: { es: "Estado", en: "Status" },
  shared: { es: "Compartido", en: "Shared" },
  exclusive: { es: "Exclusivo", en: "Exclusive" },
  ok: { es: "Correcto", en: "OK" },
  overCapacity: { es: "Sobre capacidad", en: "Over capacity" },
  conflict: { es: "Conflicto", en: "Conflict" },
  session: { es: "Sesión", en: "Session" },
  startsAt: { es: "Inicio", en: "Start" },
  capacityMax: { es: "Capacidad máxima", en: "Max capacity" },
  occupied: { es: "Ocupadas", en: "Occupied" },
  attended: { es: "Atendidas", en: "Attended" },
  available: { es: "Disponibles", en: "Available" },
  belowMinimum: { es: "Bajo mínimo", en: "Below minimum" },
  yes: { es: "Sí", en: "Yes" },
  no: { es: "No", en: "No" },
  sessionsCount: { es: "Sesiones", en: "Sessions" },
  capacityMin: { es: "Mínimo acumulado", en: "Minimum total" },
  rate: { es: "Tasa", en: "Rate" },
  noData: { es: "Sin datos", en: "No data" },
  totalBookings: { es: "Reservas totales", en: "Total bookings" },
  pending: { es: "Pendientes", en: "Pending" },
  confirmed: { es: "Confirmadas", en: "Confirmed" },
  inProgress: { es: "En curso", en: "In progress" },
  interrupted: { es: "Interrumpidas", en: "Interrupted" },
  expired: { es: "Caducadas", en: "Expired" },
  discountRate: { es: "Tasa de cancelación", en: "Cancellation rate" },
  noShowRate: { es: "Tasa de no-show", en: "No-show rate" },
  newCustomers: { es: "Clientes nuevos", en: "New customers" },
  recurringCustomers: { es: "Clientes recurrentes", en: "Recurring customers" },
  totalCustomers: { es: "Clientes totales", en: "Total customers" },
  availableMinutes: { es: "Minutos disponibles", en: "Available minutes" },
  bookedMinutes: { es: "Minutos reservados", en: "Booked minutes" },
  seatsOccupied: { es: "Plazas ocupadas", en: "Occupied seats" },
  seatsAvailable: { es: "Plazas disponibles", en: "Available seats" },
  sessionOccupancy: { es: "Ocupación de sesiones", en: "Session occupancy" },
} as const;

function tr(locale: ReportLocale, key: keyof typeof COPY): string {
  return locale === "es" ? COPY[key].es : COPY[key].en;
}

function formatRate(
  rate: number | null,
  localeTag: string,
): string {
  if (rate === null || !Number.isFinite(rate)) return "—";
  return new Intl.NumberFormat(localeTag, {
    style: "percent",
    maximumFractionDigits: 1,
  }).format(rate);
}

function formatDelta(
  current: ReportCellValue,
  previous: ReportCellValue,
  localeTag: string,
): string {
  if (
    typeof current !== "number" ||
    typeof previous !== "number" ||
    !Number.isFinite(current) ||
    !Number.isFinite(previous)
  ) {
    return "—";
  }
  if (previous === 0) {
    return current === 0
      ? new Intl.NumberFormat(localeTag, { style: "percent", maximumFractionDigits: 1 }).format(0)
      : "—";
  }
  return new Intl.NumberFormat(localeTag, {
    style: "percent",
    maximumFractionDigits: 1,
    signDisplay: "exceptZero",
  }).format((current - previous) / Math.abs(previous));
}

function roundHours(minutes: number): number {
  return Math.round((minutes / 60) * 10) / 10;
}

function centsToAmount(cents: number | null): number | null {
  return cents === null ? null : Math.round(cents) / 100;
}

function assertValidFilterReferences(
  db: typeof prisma,
  filters: NormalizedReportFilters,
  scope: MetricsScope,
): Promise<FilterDisplayNames> {
  return (async () => {
    if (filters.staffId) {
      if (scope.kind === "staff" && scope.staffId !== filters.staffId) {
        throw new PermissionDeniedError(
          "No puedes consultar datos de otro profesional.",
        );
      }
    }
    if (scope.kind === "staff" && scope.staffId === null && filters.staffId) {
      throw new PermissionDeniedError(
        "No puedes consultar datos de otro profesional.",
      );
    }
    const [staff, service, resource, category] = await Promise.all([
      filters.staffId
        ? db.staff.findUnique({
            where: { id: filters.staffId },
            select: { id: true, firstName: true, lastName: true },
          })
        : Promise.resolve(null),
      filters.serviceId
        ? db.service.findUnique({
            where: { id: filters.serviceId },
            select: { id: true, name: true },
          })
        : Promise.resolve(null),
      filters.resourceId
        ? db.resource.findUnique({
            where: { id: filters.resourceId },
            select: { id: true, name: true },
          })
        : Promise.resolve(null),
      filters.categoryId
        ? db.serviceCategory.findUnique({
            where: { id: filters.categoryId },
            select: { id: true, name: true },
          })
        : Promise.resolve(null),
    ]);
    if (filters.staffId && !staff) {
      invalidFilters("El profesional seleccionado no existe.");
    }
    if (filters.serviceId && !service) {
      invalidFilters("El servicio seleccionado no existe.");
    }
    if (filters.resourceId && !resource) {
      invalidFilters("El recurso seleccionado no existe.");
    }
    if (filters.categoryId && !category) {
      invalidFilters("La categoría seleccionada no existe.");
    }
    return {
      staffName: staff ? `${staff.firstName} ${staff.lastName}`.trim() : null,
      serviceName: service?.name ?? null,
      resourceName: resource?.name ?? null,
      categoryName: category?.name ?? null,
    };
  })();
}

interface FilterDisplayNames {
  staffName: string | null;
  serviceName: string | null;
  resourceName: string | null;
  categoryName: string | null;
}

function filterKeysOf(filters: NormalizedReportFilters): string[] {
  const keys: string[] = [];
  if (filters.staffId) keys.push("staffId");
  if (filters.serviceId) keys.push("serviceId");
  if (filters.resourceId) keys.push("resourceId");
  if (filters.categoryId) keys.push("categoryId");
  if (filters.status) keys.push("status");
  if (filters.compare) keys.push("compare");
  return keys.sort();
}

function filterHashOf(input: {
  reportKey: ReportKey;
  filters: NormalizedReportFilters;
  fromDate: string;
  toDate: string;
  scopeKind: string;
  locale: ReportLocale;
}): string {
  const payload = JSON.stringify({
    reportKey: input.reportKey,
    filters: {
      from: input.filters.from,
      to: input.filters.to,
      staffId: input.filters.staffId,
      serviceId: input.filters.serviceId,
      resourceId: input.filters.resourceId,
      categoryId: input.filters.categoryId,
      status: input.filters.status,
      compare: input.filters.compare,
    },
    fromDate: input.fromDate,
    toDate: input.toDate,
    scope: input.scopeKind,
    locale: input.locale,
  });
  return createHash("sha256").update(payload, "utf8").digest("hex");
}

/** Metadatos allowlisted de auditoría de informes (sin valores de filtros/PII). */
export function buildReportAuditMetadata(input: {
  reportKey: ReportKey;
  format?: ReportExportFormat;
  rowCount: number;
  filters: NormalizedReportFilters;
  fromDate: string;
  toDate: string;
  scope: "business" | "staff";
  locale: ReportLocale;
  includesFinancial: boolean;
}): Record<string, string | number | boolean | string[]> {
  const filterKeys = filterKeysOf(input.filters);
  const filterHash = filterHashOf({
    reportKey: input.reportKey,
    filters: input.filters,
    fromDate: input.fromDate,
    toDate: input.toDate,
    scopeKind: input.scope,
    locale: input.locale,
  });
  return {
    reportKey: input.reportKey,
    ...(input.format ? { format: input.format } : {}),
    rowCount: input.rowCount,
    filterKeys,
    filterHash,
    fromDate: input.fromDate,
    toDate: input.toDate,
    compare: input.filters.compare,
    scope: input.scope,
    locale: input.locale,
    includesFinancial: input.includesFinancial,
  };
}

function periodInfo(
  period: ResolvedPeriodFilters,
): ReportDataResult["period"] {
  return {
    fromDate: period.fromDate,
    toDate: period.toDate,
    timezone: period.timezone,
    days: period.days,
    compare: period.compare,
    previous: period.previous
      ? {
          fromDate: period.previous.fromDate,
          toDate: period.previous.toDate,
        }
      : null,
  };
}

function subtitleLines(input: {
  locale: ReportLocale;
  period: ResolvedPeriodFilters;
  filters: NormalizedReportFilters;
  names: FilterDisplayNames;
}): string[] {
  const { locale, period, filters, names } = input;
  const lines: string[] = [];
  lines.push(
    localized(
      locale,
      `Período: ${period.fromDate} — ${period.toDate} (${period.timezone})`,
      `Period: ${period.fromDate} — ${period.toDate} (${period.timezone})`,
    ),
  );
  if (period.previous) {
    lines.push(
      localized(
        locale,
        `Periodo anterior: ${period.previous.fromDate} — ${period.previous.toDate}`,
        `Previous period: ${period.previous.fromDate} — ${period.previous.toDate}`,
      ),
    );
  }
  const filterBits: string[] = [];
  if (filters.staffId && names.staffName) {
    filterBits.push(
      localized(
        locale,
        `${tr(locale, "staff")}: ${names.staffName}`,
        `${tr(locale, "staff")}: ${names.staffName}`,
      ),
    );
  }
  if (filters.serviceId && names.serviceName) {
    filterBits.push(
      `${tr(locale, "service")}: ${names.serviceName}`,
    );
  }
  if (filters.resourceId && names.resourceName) {
    filterBits.push(`${tr(locale, "resource")}: ${names.resourceName}`);
  }
  if (filters.categoryId && names.categoryName) {
    filterBits.push(`Categoría: ${names.categoryName}`);
  }
  if (filters.status) {
    filterBits.push(
      `${tr(locale, "status")}: ${STATUS_LABELS[filters.status][locale]}`,
    );
  }
  if (filterBits.length > 0) {
    lines.push(
      localized(
        locale,
        `Filtros: ${filterBits.join(" · ")}`,
        `Filters: ${filterBits.join(" · ")}`,
      ),
    );
  }
  return lines;
}

async function loadBrandLogo(
  db: typeof prisma,
  logoUrl: string | null,
): Promise<ReportBrand["logo"]> {
  if (!logoUrl) return null;
  const match = /^\/media\/([A-Za-z0-9_-]{1,128})$/.exec(logoUrl);
  if (!match) return null;
  const asset = await db.mediaAsset.findUnique({
    where: { id: match[1] },
    select: { data: true, mimeType: true, size: true },
  });
  if (!asset) return null;
  if (asset.mimeType !== "image/png" && asset.mimeType !== "image/jpeg") {
    return null;
  }
  if (asset.size > 2 * 1024 * 1024) return null;
  if (!(asset.data instanceof Uint8Array)) return null;
  return {
    bytes: new Uint8Array(asset.data),
    mimeType: asset.mimeType,
  };
}

function buildBrand(
  settings: LoadedSettings,
  logo: ReportBrand["logo"],
): ReportBrand {
  return {
    name: settings.name,
    legalName: settings.legalName,
    taxId: settings.taxId,
    logo,
    accentColor: "#315FAA",
  };
}

interface KpiRow {
  label: string;
  current: ReportCellValue;
  previous?: ReportCellValue;
}

function summaryKpis(
  snapshot: MetricsSnapshotBase,
  previous: MetricsSnapshotBase | null,
  locale: ReportLocale,
): KpiRow[] {
  const localeTag = formatLocaleTag(locale);
  const prevBase = previous ?? null;
  const rows: KpiRow[] = [
    {
      label: tr(locale, "totalBookings"),
      current: snapshot.bookings.total,
      previous: prevBase?.bookings.total,
    },
    {
      label: tr(locale, "pending"),
      current: snapshot.bookings.pending,
      previous: prevBase?.bookings.pending,
    },
    {
      label: tr(locale, "confirmed"),
      current: snapshot.bookings.confirmed,
      previous: prevBase?.bookings.confirmed,
    },
    {
      label: tr(locale, "inProgress"),
      current: snapshot.bookings.inProgress,
      previous: prevBase?.bookings.inProgress,
    },
    {
      label: tr(locale, "completed"),
      current: snapshot.bookings.completed,
      previous: prevBase?.bookings.completed,
    },
    {
      label: tr(locale, "cancelled"),
      current: snapshot.bookings.cancelled,
      previous: prevBase?.bookings.cancelled,
    },
    {
      label: tr(locale, "noShow"),
      current: snapshot.bookings.noShow,
      previous: prevBase?.bookings.noShow,
    },
    {
      label: tr(locale, "interrupted"),
      current: snapshot.bookings.interrupted,
      previous: prevBase?.bookings.interrupted,
    },
    {
      label: tr(locale, "expired"),
      current: snapshot.bookings.expired,
      previous: prevBase?.bookings.expired,
    },
    {
      label: tr(locale, "performed"),
      current: snapshot.services.performed,
      previous: prevBase?.services.performed,
    },
    {
      label: tr(locale, "discountRate"),
      current: formatRate(snapshot.cancellations.cancellationRate, localeTag),
      previous: prevBase
        ? formatRate(prevBase.cancellations.cancellationRate, localeTag)
        : undefined,
    },
    {
      label: tr(locale, "noShowRate"),
      current: formatRate(snapshot.cancellations.noShowRate, localeTag),
      previous: prevBase
        ? formatRate(prevBase.cancellations.noShowRate, localeTag)
        : undefined,
    },
    {
      label: tr(locale, "newCustomers"),
      current: snapshot.customers.newCount,
      previous: prevBase?.customers.newCount,
    },
    {
      label: tr(locale, "recurringCustomers"),
      current: snapshot.customers.recurringCount,
      previous: prevBase?.customers.recurringCount,
    },
    {
      label: tr(locale, "totalCustomers"),
      current: snapshot.customers.total,
      previous: prevBase?.customers.total,
    },
    {
      label: tr(locale, "availableMinutes"),
      current: snapshot.occupancy.availableMinutes,
      previous: prevBase?.occupancy.availableMinutes,
    },
    {
      label: tr(locale, "bookedMinutes"),
      current: snapshot.occupancy.bookedMinutes,
      previous: prevBase?.occupancy.bookedMinutes,
    },
    {
      label: tr(locale, "occupancy"),
      current: formatRate(snapshot.occupancy.rate, localeTag),
      previous: prevBase ? formatRate(prevBase.occupancy.rate, localeTag) : undefined,
    },
    {
      label: tr(locale, "sessionsCount"),
      current: snapshot.groupSessions.count,
      previous: prevBase?.groupSessions.count,
    },
    {
      label: tr(locale, "seatsOccupied"),
      current: snapshot.groupSessions.seatsOccupied,
      previous: prevBase?.groupSessions.seatsOccupied,
    },
    {
      label: tr(locale, "seatsAvailable"),
      current: snapshot.groupSessions.seatsAvailable,
      previous: prevBase?.groupSessions.seatsAvailable,
    },
    {
      label: tr(locale, "sessionOccupancy"),
      current: formatRate(snapshot.groupSessions.occupancyRate, localeTag),
      previous: prevBase
        ? formatRate(prevBase.groupSessions.occupancyRate, localeTag)
        : undefined,
    },
  ];
  return rows;
}

function buildSummaryTable(
  snapshot: MetricsSnapshotBase,
  previous: MetricsSnapshotBase | null,
  locale: ReportLocale,
): ReportTable {
  const localeTag = formatLocaleTag(locale);
  const compare = previous !== null;
  const columns: ReportColumn[] = [
    { key: "indicator", label: tr(locale, "indicator") },
    { key: "value", label: tr(locale, "value"), align: "right" },
  ];
  if (compare) {
    columns.push(
      { key: "previous", label: tr(locale, "previous"), align: "right" },
      { key: "variation", label: tr(locale, "variation"), align: "right" },
    );
  }
  const rows: ReportTableRow[] = summaryKpis(snapshot, previous, locale).map(
    (row) => {
      const base: Record<string, ReportCellValue> = {
        indicator: row.label,
        value: row.current,
      };
      if (compare) {
        base.previous = row.previous ?? null;
        base.variation = formatDelta(row.current, row.previous, localeTag);
      }
      return base;
    },
  );
  return {
    key: "summary",
    title: localized(locale, "Resumen", "Summary"),
    columns,
    rows,
  };
}

function buildTopCombinedTable(
  snapshot: MetricsSnapshotBase,
  locale: ReportLocale,
): ReportTable {
  const rows: ReportTableRow[] = [
    ...snapshot.top.services.map((row) => ({
      kind: tr(locale, "service"),
      name: row.name,
      units: row.booked,
      completed: row.completed,
    })),
    ...snapshot.top.variants.map((row) => ({
      kind: tr(locale, "variant"),
      name: row.name,
      units: row.booked,
      completed: row.completed,
    })),
    ...snapshot.top.packs.map((row) => ({
      kind: tr(locale, "pack"),
      name: row.name,
      units: row.sales,
      completed: row.completed,
    })),
  ];
  return {
    key: "top",
    title: localized(
      locale,
      "Top servicios, variantes y packs",
      "Top services, variants and packs",
    ),
    columns: [
      { key: "kind", label: tr(locale, "type") },
      { key: "name", label: tr(locale, "name") },
      { key: "units", label: tr(locale, "units"), align: "right", format: "number" },
      {
        key: "completed",
        label: tr(locale, "completed"),
        align: "right",
        format: "number",
      },
    ],
    rows,
  };
}

function buildAmountsTable(
  snapshot: MetricsSnapshotBase,
  previous: MetricsSnapshotBase | null,
  locale: ReportLocale,
): ReportTable {
  const localeTag = formatLocaleTag(locale);
  const compare = previous !== null;
  const columns: ReportColumn[] = [
    { key: "concept", label: tr(locale, "concept") },
    { key: "amount", label: tr(locale, "amount"), align: "right", format: "currency" },
  ];
  if (compare) {
    columns.push(
      { key: "previous", label: tr(locale, "previous"), align: "right", format: "currency" },
      { key: "variation", label: tr(locale, "variation"), align: "right" },
    );
  }
  const makeRow = (
    label: string,
    currentCents: number | null,
    previousCents: number | null | undefined,
    isCollected: boolean,
  ): ReportTableRow => {
    const current = isCollected ? "—" : centsToAmount(currentCents);
    const previousValue = isCollected
      ? "—"
      : previousCents === undefined
        ? null
        : centsToAmount(previousCents);
    const row: Record<string, ReportCellValue> = {
      concept: label,
      amount: current,
    };
    if (compare) {
      row.previous = previousValue;
      row.variation = formatDelta(
        typeof current === "number" ? current : null,
        typeof previousValue === "number" ? previousValue : null,
        localeTag,
      );
    }
    return row;
  };
  const rows: ReportTableRow[] = [
    makeRow(
      tr(locale, "forecast"),
      snapshot.amounts.forecastCents,
      previous ? previous.amounts.forecastCents : undefined,
      false,
    ),
    makeRow(
      tr(locale, "realized"),
      snapshot.amounts.realizedCents,
      previous ? previous.amounts.realizedCents : undefined,
      false,
    ),
    makeRow(
      tr(locale, "collected"),
      snapshot.amounts.collectedCents,
      previous ? previous.amounts.collectedCents : undefined,
      true,
    ),
  ];
  return {
    key: "amounts",
    title: localized(locale, "Importes", "Amounts"),
    columns,
    rows,
  };
}

function buildStaffTable(
  breakdown: Awaited<ReturnType<typeof getStaffReportBreakdown>>,
  previous: Awaited<ReturnType<typeof getStaffReportBreakdown>> | null,
  locale: ReportLocale,
  includeFinancial: boolean,
  compare: boolean,
): ReportTable {
  const localeTag = formatLocaleTag(locale);
  const columns: ReportColumn[] = [
    { key: "staff", label: tr(locale, "staff") },
    { key: "bookings", label: tr(locale, "bookings"), align: "right", format: "number" },
    { key: "performed", label: tr(locale, "performed"), align: "right", format: "number" },
    { key: "cancelled", label: tr(locale, "cancelled"), align: "right", format: "number" },
    { key: "noShow", label: tr(locale, "noShow"), align: "right", format: "number" },
    { key: "availableHours", label: tr(locale, "availableHours"), align: "right", format: "number" },
    { key: "bookedHours", label: tr(locale, "bookedHours"), align: "right", format: "number" },
    { key: "occupancy", label: tr(locale, "occupancy"), align: "right" },
  ];
  if (compare) {
    columns.push(
      { key: "previousServices", label: tr(locale, "previousServices"), align: "right" },
      { key: "previousOccupancy", label: tr(locale, "previousOccupancy"), align: "right" },
    );
  }
  if (includeFinancial) {
    columns.push(
      { key: "forecast", label: tr(locale, "forecastAmount"), align: "right", format: "currency" },
      { key: "realized", label: tr(locale, "realizedAmount"), align: "right", format: "currency" },
    );
  }
  const prevById = new Map(
    (previous?.staff ?? []).map((row) => [row.staffId, row]),
  );
  const rows: ReportTableRow[] = breakdown.staff.map((row: StaffProductivityRow) => {
    const prev = prevById.get(row.staffId);
    const base: Record<string, ReportCellValue> = {
      staff: row.staffName,
      bookings: row.bookings.total,
      performed: row.services.performed,
      cancelled: row.cancellations.cancelled,
      noShow: row.cancellations.noShow,
      availableHours: roundHours(row.occupancy.availableMinutes),
      bookedHours: roundHours(row.occupancy.bookedMinutes),
      occupancy: formatRate(row.occupancy.rate, localeTag),
    };
    if (compare) {
      base.previousServices = prev ? prev.services.performed : null;
      base.previousOccupancy = prev
        ? formatRate(prev.occupancy.rate, localeTag)
        : null;
    }
    if (includeFinancial) {
      base.forecast = centsToAmount(row.amounts.forecastCents);
      base.realized = centsToAmount(row.amounts.realizedCents);
    }
    return base;
  });
  return {
    key: "staff",
    title: localized(locale, "Productividad por profesional", "Staff productivity"),
    columns,
    rows,
  };
}

interface ResourceRowInfo {
  id: string;
  name: string;
  kind: string;
  capacity: number;
}

function buildResourcesTable(input: {
  resources: readonly ResourceRowInfo[];
  snapshot: MetricsSnapshotBase;
  previous: MetricsSnapshotBase | null;
  locale: ReportLocale;
  compare: boolean;
}): ReportTable {
  const { resources, snapshot, previous, locale, compare } = input;
  const localeTag = formatLocaleTag(locale);
  const sharedMap = new Map(
    snapshot.capacity.shared.map((row) => [row.resourceId, row]),
  );
  const exclusiveMap = new Map(
    snapshot.capacity.exclusive.map((row) => [row.resourceId, row]),
  );
  const prevShared = new Map(
    (previous?.capacity.shared ?? []).map((row) => [row.resourceId, row]),
  );
  const prevExclusive = new Map(
    (previous?.capacity.exclusive ?? []).map((row) => [row.resourceId, row]),
  );
  const columns: ReportColumn[] = [
    { key: "resource", label: tr(locale, "resource") },
    { key: "type", label: tr(locale, "type") },
    { key: "capacity", label: tr(locale, "capacity"), align: "right", format: "number" },
    { key: "uses", label: tr(locale, "uses"), align: "right", format: "number" },
    { key: "peak", label: tr(locale, "peak"), align: "right", format: "number" },
    { key: "committedMinutes", label: tr(locale, "committedMinutes"), align: "right", format: "number" },
    { key: "utilization", label: tr(locale, "utilization"), align: "right" },
  ];
  if (compare) {
    columns.push({
      key: "previousUtilization",
      label: tr(locale, "previousUtilization"),
      align: "right",
    });
  }
  columns.push({ key: "status", label: tr(locale, "status") });

  const rows: ReportTableRow[] = resources.map((resource) => {
    const isShared = resource.kind === "shared";
    const shared = sharedMap.get(resource.id);
    const exclusive = exclusiveMap.get(resource.id);
    const prev = isShared
      ? prevShared.get(resource.id)
      : prevExclusive.get(resource.id);
    const uses = isShared ? shared?.usageCount ?? 0 : exclusive?.allocationCount ?? 0;
    const peak = shared?.peakConcurrent ?? exclusive?.peakConcurrent ?? 0;
    const committedMinutes =
      shared?.committedMinutes ?? exclusive?.committedMinutes ?? 0;
    const utilizationRate = shared
      ? shared.utilizationRate
      : exclusive
        ? exclusive.utilizationRate
        : committedMinutes === 0
          ? 0
          : null;
    const status = isShared
      ? shared?.overCapacity
        ? tr(locale, "overCapacity")
        : tr(locale, "ok")
      : exclusive?.conflict
        ? tr(locale, "conflict")
        : tr(locale, "ok");
    const row: Record<string, ReportCellValue> = {
      resource: resource.name,
      type: isShared ? tr(locale, "shared") : tr(locale, "exclusive"),
      capacity: resource.capacity,
      uses,
      peak,
      committedMinutes,
      utilization: formatRate(utilizationRate, localeTag),
      status,
    };
    if (compare) {
      row.previousUtilization = prev
        ? formatRate(prev.utilizationRate, localeTag)
        : "—";
    }
    return row;
  });
  return {
    key: "resources",
    title: localized(locale, "Recursos y capacidad", "Resources and capacity"),
    columns,
    rows,
  };
}

function buildSessionsSummaryTable(
  snapshot: MetricsSnapshotBase,
  previous: MetricsSnapshotBase | null,
  locale: ReportLocale,
): ReportTable {
  const localeTag = formatLocaleTag(locale);
  const compare = previous !== null;
  const columns: ReportColumn[] = [
    { key: "indicator", label: tr(locale, "indicator") },
    { key: "value", label: tr(locale, "value"), align: "right" },
  ];
  if (compare) {
    columns.push(
      { key: "previous", label: tr(locale, "previous"), align: "right" },
      { key: "variation", label: tr(locale, "variation"), align: "right" },
    );
  }
  const rowsData: Array<{ label: string; current: number; previous?: number }> = [
    {
      label: tr(locale, "sessionsCount"),
      current: snapshot.groupSessions.count,
      previous: previous?.groupSessions.count,
    },
    {
      label: tr(locale, "capacityMax"),
      current: snapshot.groupSessions.capacityMax,
      previous: previous?.groupSessions.capacityMax,
    },
    {
      label: tr(locale, "capacityMin"),
      current: snapshot.groupSessions.capacityMin,
      previous: previous?.groupSessions.capacityMin,
    },
    {
      label: tr(locale, "seatsOccupied"),
      current: snapshot.groupSessions.seatsOccupied,
      previous: previous?.groupSessions.seatsOccupied,
    },
    {
      label: tr(locale, "seatsAvailable"),
      current: snapshot.groupSessions.seatsAvailable,
      previous: previous?.groupSessions.seatsAvailable,
    },
    {
      label: tr(locale, "attended"),
      current: snapshot.groupSessions.seatsAttended,
      previous: previous?.groupSessions.seatsAttended,
    },
    {
      label: tr(locale, "noShow"),
      current: snapshot.groupSessions.seatsNoShow,
      previous: previous?.groupSessions.seatsNoShow,
    },
    {
      label: tr(locale, "belowMinimum"),
      current: snapshot.groupSessions.belowMinimumCount,
      previous: previous?.groupSessions.belowMinimumCount,
    },
  ];
  const rows: ReportTableRow[] = rowsData.map((row) => {
    const end: Record<string, ReportCellValue> = {
      indicator: row.label,
      value: row.current,
    };
    if (compare) {
      end.previous = row.previous ?? null;
      end.variation = formatDelta(row.current, row.previous, localeTag);
    }
    return end;
  });
  const rateRow: Record<string, ReportCellValue> = {
    indicator: tr(locale, "sessionOccupancy"),
    value: formatRate(snapshot.groupSessions.occupancyRate, localeTag),
  };
  if (compare) {
    rateRow.previous = previous
      ? formatRate(previous.groupSessions.occupancyRate, localeTag)
      : null;
    rateRow.variation = "—";
  }
  rows.push(rateRow);
  return {
    key: "sessions-summary",
    title: localized(locale, "Resumen de sesiones", "Sessions summary"),
    columns,
    rows,
  };
}

function buildSessionsDetailTable(
  snapshot: MetricsSnapshotBase,
  locale: ReportLocale,
): ReportTable {
  const localeTag = formatLocaleTag(locale);
  const rows: ReportTableRow[] = snapshot.groupSessions.sessions.map((session) => ({
    name: session.name,
    startsAt: session.startsAt,
    capacityMax: session.capacityMax,
    occupied: session.occupied,
    attended: session.attended,
    noShow: session.noShow,
    available: session.available,
    occupancy: formatRate(session.occupancyRate, localeTag),
    belowMinimum: session.belowMinimum
      ? tr(locale, "yes")
      : tr(locale, "no"),
  }));
  return {
    key: "sessions-detail",
    title: localized(locale, "Detalle de sesiones", "Session details"),
    columns: [
      { key: "name", label: tr(locale, "session") },
      { key: "startsAt", label: tr(locale, "startsAt"), format: "datetime" },
      { key: "capacityMax", label: tr(locale, "capacityMax"), align: "right", format: "number" },
      { key: "occupied", label: tr(locale, "occupied"), align: "right", format: "number" },
      { key: "attended", label: tr(locale, "attended"), align: "right", format: "number" },
      { key: "noShow", label: tr(locale, "noShow"), align: "right", format: "number" },
      { key: "available", label: tr(locale, "available"), align: "right", format: "number" },
      { key: "occupancy", label: tr(locale, "occupancy"), align: "right" },
      { key: "belowMinimum", label: tr(locale, "belowMinimum") },
    ],
    rows,
  };
}

function buildCatalogTables(
  snapshot: MetricsSnapshotBase,
  previous: MetricsSnapshotBase | null,
  locale: ReportLocale,
  compare: boolean,
): ReportTable[] {
  const buildRanking = (input: {
    key: "services" | "variants" | "packs";
    title: string;
    firstLabel: string;
    rows: Array<{
      id: string;
      name: string;
      primary: number;
      completed: number;
      extra?: string;
    }>;
    previousRows: Array<{
      id: string;
      primary: number;
      completed: number;
    }>;
  }): ReportTable => {
    const columns: ReportColumn[] = [
      { key: "name", label: input.firstLabel },
    ];
    if (input.key === "variants") {
      columns.push({ key: "serviceName", label: tr(locale, "service") });
    }
    columns.push(
      { key: "booked", label: tr(locale, "units"), align: "right", format: "number" },
      { key: "completed", label: tr(locale, "completed"), align: "right", format: "number" },
    );
    if (compare) {
      columns.push(
        {
          key: "previousBooked",
          label: `${tr(locale, "units")} (${tr(locale, "previous").toLowerCase()})`,
          align: "right",
          format: "number",
        },
        {
          key: "previousCompleted",
          label: `${tr(locale, "completed")} (${tr(locale, "previous").toLowerCase()})`,
          align: "right",
          format: "number",
        },
      );
    }
    const prevById = new Map(input.previousRows.map((row) => [row.id, row]));
    const rows: ReportTableRow[] = input.rows.map((row) => {
      const end: Record<string, ReportCellValue> = {
        name: row.name,
        booked: row.primary,
        completed: row.completed,
      };
      if (input.key === "variants" && row.extra) {
        end.serviceName = row.extra;
      }
      if (compare) {
        const prev = prevById.get(row.id);
        end.previousBooked = prev ? prev.primary : null;
        end.previousCompleted = prev ? prev.completed : null;
      }
      return end;
    });
    return {
      key: input.key,
      title: input.title,
      columns,
      rows,
    };
  };
  return [
    buildRanking({
      key: "services",
      title: localized(locale, "Top servicios", "Top services"),
      firstLabel: tr(locale, "service"),
      rows: snapshot.top.services.map((row) => ({
        id: row.id,
        name: row.name,
        primary: row.booked,
        completed: row.completed,
      })),
      previousRows: (previous?.top.services ?? []).map((row) => ({
        id: row.id,
        primary: row.booked,
        completed: row.completed,
      })),
    }),
    buildRanking({
      key: "variants",
      title: localized(locale, "Top variantes", "Top variants"),
      firstLabel: tr(locale, "variant"),
      rows: snapshot.top.variants.map((row) => ({
        id: row.id,
        name: row.name,
        primary: row.booked,
        completed: row.completed,
        extra: row.serviceName,
      })),
      previousRows: (previous?.top.variants ?? []).map((row) => ({
        id: row.id,
        primary: row.booked,
        completed: row.completed,
      })),
    }),
    buildRanking({
      key: "packs",
      title: localized(locale, "Top packs", "Top packs"),
      firstLabel: tr(locale, "pack"),
      rows: snapshot.top.packs.map((row) => ({
        id: row.id,
        name: row.name,
        primary: row.sales,
        completed: row.completed,
      })),
      previousRows: (previous?.top.packs ?? []).map((row) => ({
        id: row.id,
        primary: row.sales,
        completed: row.completed,
      })),
    }),
  ];
}

export interface ReportDataResult {
  reportKey: ReportKey;
  definition: ReportDefinition;
  document: ReportDocument;
  tables: ReportTable[];
  period: {
    fromDate: string;
    toDate: string;
    timezone: string;
    days: number;
    compare: boolean;
    previous: { fromDate: string; toDate: string } | null;
  };
  filters: NormalizedReportFilters;
  generatedAt: string;
  scope: "business" | "staff";
  canViewFinancial: boolean;
  auditEventId: string;
}

interface InternalReportInput {
  reportKey: string;
  filters?: Record<string, unknown>;
  actor: ReportActor;
  db?: typeof prisma;
  now?: Date;
  channel?: string;
}

async function resolveReportScope(
  db: typeof prisma,
  actor: ReportActor,
  access: ReportAccess,
): Promise<MetricsScope> {
  if (!access.canView) {
    throw new PermissionDeniedError("No tienes permiso para ver informes.");
  }
  const { scope } = await resolveMetricsScope(db, actor);
  if (!scope) {
    throw new PermissionDeniedError("No tienes permiso para ver informes.");
  }
  return scope;
}

async function loadReportDataInternal(
  input: InternalReportInput,
  options: { auditView: boolean },
): Promise<ReportDataResult> {
  const db = input.db ?? prisma;
  const now = input.now ?? new Date();
  const access = resolveReportAccess(input.actor);
  if (!access.canView) {
    throw new PermissionDeniedError("No tienes permiso para ver informes.");
  }
  const definition = DEFINITIONS_BY_KEY.get(input.reportKey as ReportKey);
  if (!definition) {
    throw new ReportError(
      "unknown_report",
      "El informe solicitado no existe.",
    );
  }
  if (definition.requiresFinancial && !access.canViewFinancial) {
    throw new PermissionDeniedError(
      "No tienes permiso para ver informes financieros.",
    );
  }
  const scope = await resolveReportScope(db, input.actor, access);
  const settings = await loadSettings(db);
  const locale = resolveReportLocale(input.actor, settings.locale);
  const filters = parseReportFilters(input.filters ?? {});
  const names = await assertValidFilterReferences(db, filters, scope);
  const period = resolveReportPeriod(filters, settings.timezone, now);
  const includeFinancial = access.canViewFinancial;
  const metricFilters = {
    staffId: filters.staffId,
    serviceId: filters.serviceId,
    resourceId: filters.resourceId,
    categoryId: filters.categoryId,
    status: filters.status,
    compare: period.compare ? "true" : "false",
  };
  const snapshot = await getMetricsSnapshot(db, {
    from: period.fromDate,
    to: period.toDate,
    timezone: settings.timezone,
    filters: metricFilters,
    scope,
    includeFinancial,
    currency: settings.currency,
    now,
  });
  const previousSnapshot =
    period.compare && snapshot.comparison ? snapshot.comparison : null;

  const tables: ReportTable[] = [];
  const reportKey = definition.key;
  if (reportKey === "overview") {
    tables.push(buildSummaryTable(snapshot, previousSnapshot, locale));
    tables.push(buildTopCombinedTable(snapshot, locale));
    if (includeFinancial) {
      tables.push(buildAmountsTable(snapshot, previousSnapshot, locale));
    }
  } else if (reportKey === "financial") {
    tables.push(buildAmountsTable(snapshot, previousSnapshot, locale));
  } else if (reportKey === "staff") {
    const breakdown = await getStaffReportBreakdown(db, {
      from: period.fromDate,
      to: period.toDate,
      timezone: settings.timezone,
      filters: metricFilters,
      scope,
      includeFinancial,
      currency: settings.currency,
    });
    const previousBreakdown =
      period.previous !== null
        ? await getStaffReportBreakdown(db, {
            from: period.previous.fromDate,
            to: period.previous.toDate,
            timezone: settings.timezone,
            filters: metricFilters,
            scope,
            includeFinancial,
            currency: settings.currency,
          })
        : null;
    tables.push(
      buildStaffTable(
        breakdown,
        previousBreakdown,
        locale,
        includeFinancial,
        period.compare,
      ),
    );
  } else if (reportKey === "resources") {
    const staffResourceIds = [
      ...new Set([
        ...snapshot.capacity.shared.map((row) => row.resourceId),
        ...snapshot.capacity.exclusive.map((row) => row.resourceId),
      ]),
    ];
    const resourceWhere =
      scope.kind === "staff"
        ? {
            id: {
              in: filters.resourceId
                ? staffResourceIds.filter((id) => id === filters.resourceId)
                : staffResourceIds,
            },
          }
        : filters.resourceId
          ? { id: filters.resourceId }
          : {};
    const resources = await db.resource.findMany({
      where: resourceWhere,
      orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true, kind: true, capacity: true },
    });
    tables.push(
      buildResourcesTable({
        resources,
        snapshot,
        previous: previousSnapshot,
        locale,
        compare: period.compare,
      }),
    );
  } else if (reportKey === "sessions") {
    tables.push(
      buildSessionsSummaryTable(snapshot, previousSnapshot, locale),
      buildSessionsDetailTable(snapshot, locale),
    );
  } else if (reportKey === "catalog") {
    tables.push(
      ...buildCatalogTables(snapshot, previousSnapshot, locale, period.compare),
    );
  }

  const emptyStaffScope = scope.kind === "staff" && scope.staffId === null;
  const finalTables = emptyStaffScope
    ? tables.map((table) => ({ ...table, rows: [] }))
    : tables.filter((table) => includeFinancial || table.key !== "amounts");

  const logo = await loadBrandLogo(db, settings.logoUrl);
  const document: ReportDocument = {
    locale,
    brand: buildBrand(settings, logo),
    title: definition.title[locale],
    subtitle: subtitleLines({ locale, period, filters, names }),
    generatedAt: now,
    timezone: settings.timezone,
    currency: settings.currency,
    tables: finalTables,
    footerNote: localized(
      locale,
      "Informe agregado sin datos personales de clientes.",
      "Aggregated report without customer personal data.",
    ),
  };

  let auditEventId = "";
  if (options.auditView) {
    const rowCount = finalTables.reduce(
      (sum, table) => sum + table.rows.length,
      0,
    );
    const actor = await resolveAuditActor(db, {
      actorUserId: input.actor.id,
      actorRole: input.actor.role ?? null,
      channel: input.channel ?? "panel",
    });
    const audit = await writeAuditEvent(db, {
      eventType: AUDIT_EVENT_TYPES.reportViewed,
      entityType: "Report",
      entityId: reportKey,
      actor,
      reason: "Consulta de informe",
      newValues: buildReportAuditMetadata({
        reportKey,
        rowCount,
        filters,
        fromDate: period.fromDate,
        toDate: period.toDate,
        scope: scope.kind,
        locale,
        includesFinancial: includeFinancial,
      }),
      customerVisible: false,
      createdAt: now,
    });
    auditEventId = audit.id;
  }

  return {
    reportKey,
    definition,
    document,
    tables: finalTables,
    period: periodInfo(period),
    filters,
    generatedAt: now.toISOString(),
    scope: scope.kind,
    canViewFinancial: includeFinancial,
    auditEventId,
  };
}

export interface GetReportDataInput {
  reportKey: string;
  filters?: Record<string, unknown>;
  actor: ReportActor;
  db?: typeof prisma;
  now?: Date;
  channel?: string;
}

/** Obtiene un informe autorizado y audita `report.viewed` (sin PII). */
export async function getReportData(
  input: GetReportDataInput,
): Promise<ReportDataResult> {
  return loadReportDataInternal(input, { auditView: true });
}

export interface ReportFormOptions {
  access: ReportAccess;
  reports: ReportDefinition[];
  staff: Array<{ id: string; name: string }>;
  services: Array<{ id: string; name: string }>;
  resources: Array<{ id: string; name: string; kind: string }>;
  categories: Array<{ id: string; name: string }>;
  statuses: readonly BookingDisplayStatus[];
}

/** Opciones seguras de filtros para la página/API según permisos y scope. */
export async function getReportFormOptions(input: {
  actor: ReportActor;
  db?: typeof prisma;
}): Promise<ReportFormOptions> {
  const db = input.db ?? prisma;
  const access = resolveReportAccess(input.actor);
  if (!access.canView) {
    throw new PermissionDeniedError("No tienes permiso para ver informes.");
  }
  const scope = await resolveReportScope(db, input.actor, access);
  const [staffRows, serviceRows, resourceRows, categoryRows] = await Promise.all([
    scope.kind === "staff"
      ? scope.staffId
        ? db.staff.findMany({
            where: { id: scope.staffId },
            select: { id: true, firstName: true, lastName: true },
          })
        : Promise.resolve([])
      : db.staff.findMany({
          where: { active: true },
          orderBy: [{ displayOrder: "asc" }, { firstName: "asc" }],
          select: { id: true, firstName: true, lastName: true },
        }),
    db.service.findMany({
      where: { active: true },
      orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true },
    }),
    db.resource.findMany({
      where: { active: true },
      orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true, kind: true },
    }),
    db.serviceCategory.findMany({
      where: { active: true },
      orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true },
    }),
  ]);
  return {
    access,
    reports: listReportDefinitions(input.actor),
    staff: staffRows.map((row) => ({
      id: row.id,
      name: `${row.firstName} ${row.lastName}`.trim(),
    })),
    services: serviceRows,
    resources: resourceRows,
    categories: categoryRows,
    statuses: ALL_BOOKING_STATUSES,
  };
}

export interface ReportExportResult {
  reportKey: ReportKey;
  format: ReportExportFormat;
  filename: string;
  contentType: string;
  headers: Record<string, string>;
  body: string | Uint8Array;
  byteLength: number;
  rowCount: number;
  auditEventId: string;
  period: ReportDataResult["period"];
  filters: NormalizedReportFilters;
  scope: "business" | "staff";
  canViewFinancial: boolean;
}

export const REPORT_EXPORT_MAX_DOCUMENT_ROWS = 20_000;

function buildCsvFromDocument(
  document: ReportDocument,
  filename: string,
  limits?: Partial<ReportCsvLimits>,
) {
  const tables = document.tables;
  const headers: string[] = [];
  const headerKeys: string[] = [];
  const columnsByTable: Array<{
    table: ReportTable;
    columns: Array<{ key: string; header: string }>;
  }> = [];
  const multiple = tables.length > 1;
  for (const table of tables) {
    const tableLabel = table.title ?? table.key;
    const columns = table.columns.map((column) => {
      const header = multiple ? `${tableLabel} · ${column.label}` : column.label;
      let unique = header;
      let suffix = 2;
      while (headers.includes(unique)) {
        unique = `${header} (${suffix})`;
        suffix += 1;
      }
      headers.push(unique);
      headerKeys.push(`${table.key}.${column.key}`);
      return { key: column.key, header: unique };
    });
    columnsByTable.push({ table, columns });
  }
  const rows: ReportCellValue[][] = [];
  let maxRows = 0;
  for (const entry of columnsByTable) {
    maxRows = Math.max(maxRows, entry.table.rows.length);
  }
  if (maxRows > REPORT_EXPORT_MAX_DOCUMENT_ROWS) {
    throw new ReportError(
      "export_too_large",
      "El informe supera el número máximo de filas exportables.",
    );
  }
  for (const entry of columnsByTable) {
    for (const tableRow of entry.table.rows) {
      const row: ReportCellValue[] = new Array(headerKeys.length).fill(null);
      const startIndex = columnsByTable
        .slice(0, columnsByTable.indexOf(entry))
        .reduce((sum, item) => sum + item.columns.length, 0);
      entry.columns.forEach((column, columnIndex) => {
        row[startIndex + columnIndex] = tableRow[column.key] ?? null;
      });
      rows.push(row);
    }
  }
  const result = renderReportCsv({
    headers,
    rows,
    filename,
    limits,
  });
  return { result, rowCount: rows.length };
}

function safeExportFilename(
  reportKey: ReportKey,
  period: ReportDataResult["period"],
  format: ReportExportFormat,
): string {
  return `informe-${reportKey}-${period.fromDate}_${period.toDate}.${format}`;
}

export interface ReportExportInput extends InternalReportInput {
  format: ReportExportFormat;
}

async function buildReportExportInternal(
  input: ReportExportInput,
): Promise<ReportExportResult> {
  const db = input.db ?? prisma;
  const now = input.now ?? new Date();
  if (input.format !== "csv" && input.format !== "pdf") {
    throw new ReportError(
      "invalid_export",
      "Formato de exportación no soportado.",
    );
  }
  const access = resolveReportAccess(input.actor);
  if (!access.canView || !access.canExport) {
    throw new PermissionDeniedError(
      "No tienes permiso para exportar informes.",
    );
  }
  const data = await loadReportDataInternal(
    { ...input, db, now },
    { auditView: false },
  );
  const totalRows = data.tables.reduce(
    (sum, table) => sum + table.rows.length,
    0,
  );
  if (totalRows > REPORT_EXPORT_MAX_DOCUMENT_ROWS) {
    throw new ReportError(
      "export_too_large",
      "El informe supera el número máximo de filas exportables.",
    );
  }
  const filename = safeExportFilename(
    data.reportKey,
    data.period,
    input.format,
  );
  let body: string | Uint8Array;
  let headers: Record<string, string>;
  let byteLength: number;
  let rowCount: number;
  if (input.format === "csv") {
    const csv = buildCsvFromDocument(data.document, filename);
    body = csv.result.content;
    byteLength = csv.result.byteLength;
    rowCount = csv.rowCount;
    headers = {
      ...csv.result.headers,
      "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
      "X-Content-Type-Options": "nosniff",
    };
  } else {
    const pdfBytes = await renderReportPdf(data.document);
    body = pdfBytes;
    byteLength = pdfBytes.byteLength;
    rowCount = data.tables.reduce((sum, table) => sum + table.rows.length, 0);
    headers = buildReportDownloadHeaders({
      filename,
      contentType: REPORT_PDF_CONTENT_TYPE,
      extension: "pdf",
    });
  }
  const actor = await resolveAuditActor(db, {
    actorUserId: input.actor.id,
    actorRole: input.actor.role ?? null,
    channel: input.channel ?? "api",
  });
  const audit = await writeAuditEvent(db, {
    eventType: AUDIT_EVENT_TYPES.reportExported,
    entityType: "Report",
    entityId: data.reportKey,
    actor,
    reason: "Exportación de informe",
    newValues: buildReportAuditMetadata({
      reportKey: data.reportKey,
      format: input.format,
      rowCount,
      filters: data.filters,
      fromDate: data.period.fromDate,
      toDate: data.period.toDate,
      scope: data.scope,
      locale: data.document.locale,
      includesFinancial: data.canViewFinancial,
    }),
    customerVisible: false,
    createdAt: now,
  });
  return {
    reportKey: data.reportKey,
    format: input.format,
    filename,
    contentType:
      input.format === "csv" ? REPORT_CSV_CONTENT_TYPE : REPORT_PDF_CONTENT_TYPE,
    headers,
    body,
    byteLength,
    rowCount,
    auditEventId: audit.id,
    period: data.period,
    filters: data.filters,
    scope: data.scope,
    canViewFinancial: data.canViewFinancial,
  };
}

export async function getReportCsv(
  input: Omit<ReportExportInput, "format">,
): Promise<ReportExportResult> {
  return buildReportExportInternal({ ...input, format: "csv" });
}

export async function getReportPdf(
  input: Omit<ReportExportInput, "format">,
): Promise<ReportExportResult> {
  return buildReportExportInternal({ ...input, format: "pdf" });
}

export async function buildReportExport(
  input: ReportExportInput,
): Promise<ReportExportResult> {
  return buildReportExportInternal(input);
}

/** Formato de celda para la página/consumidores (ES/EN, moneda, fechas). */
export function formatReportCellValue(
  value: ReportCellValue,
  column: Pick<ReportColumn, "format" | "align">,
  options: {
    locale: ReportLocale;
    formatLocale?: string;
    timezone?: string;
    currency?: string;
  },
): string {
  if (value === null || value === undefined) return "—";
  const localeTag = options.formatLocale ?? formatLocaleTag(options.locale);
  const timezone = options.timezone;
  const currency =
    options.currency && /^[A-Z]{3}$/.test(options.currency)
      ? options.currency
      : "EUR";
  const format = column.format;
  if (format === "currency") {
    if (typeof value === "number" && Number.isFinite(value)) {
      try {
        return new Intl.NumberFormat(localeTag, {
          style: "currency",
          currency,
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })
          .format(value)
          .replace(/\u00a0|\u202f/g, " ");
      } catch {
        return String(value);
      }
    }
    return String(value);
  }
  if (format === "number" || format === "percent") {
    if (typeof value === "number" && Number.isFinite(value)) {
      return new Intl.NumberFormat(localeTag, {
        maximumFractionDigits: 2,
        ...(format === "percent"
          ? { style: "percent", maximumFractionDigits: 1 }
          : {}),
      }).format(value);
    }
    return String(value);
  }
  if (format === "date" || format === "datetime") {
    const date =
      value instanceof Date
        ? value
        : typeof value === "string" || typeof value === "number"
          ? new Date(value)
          : null;
    if (date && !Number.isNaN(date.getTime())) {
      return new Intl.DateTimeFormat(localeTag, {
        ...(format === "datetime"
          ? { dateStyle: "short", timeStyle: "short" }
          : { dateStyle: "short" }),
        ...(timezone ? { timeZone: timezone } : {}),
      }).format(date);
    }
    return String(value);
  }
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return "—";
    return new Intl.DateTimeFormat(localeTag, {
      dateStyle: "short",
      ...(timezone ? { timeZone: timezone } : {}),
    }).format(value);
  }
  if (typeof value === "number") {
    return new Intl.NumberFormat(localeTag, {
      maximumFractionDigits: 2,
    }).format(value);
  }
  if (typeof value === "boolean") {
    return value
      ? localized(options.locale, "Sí", "Yes")
      : localized(options.locale, "No", "No");
  }
  return String(value);
}

/** Etiqueta localizada de estado para filtros/página. */
export function reportStatusLabel(
  status: BookingDisplayStatus,
  locale: ReportLocale,
): string {
  return STATUS_LABELS[status][locale];
}

/** Utilidad para que la página calcule columnas de comparación/formatos. */
export function reportColumnAlign(
  column: ReportColumn,
): ReportColumnAlign {
  if (column.align) return column.align;
  if (
    column.format === "currency" ||
    column.format === "number" ||
    column.format === "percent"
  ) {
    return "right";
  }
  return "left";
}

export type { ReportColumnFormat };
