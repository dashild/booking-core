/**
 * BC-REP-01 — Contrato de informes (Fase 1: infraestructura reproducible).
 *
 * Contrato para Fase 2 (aún no implementado; no crear páginas/rutas aquí):
 * - Página `/dashboard/reports` (panel) con selector de informe, filtros
 *   (fecha desde/hasta, profesional, servicio, recurso, categoría, estado) y
 *   acciones de exportación CSV/PDF.
 * - Permisos RBAC: `report.view` para ver, `report.export` para exportar y
 *   `report.financial` para importes/indicadores financieros. Las rutas/acciones
 *   de Fase 2 deben exigir el permiso correspondiente y filtrar datos antes de
 *   construir `ReportDocument`/filas CSV.
 * - `src/domain/reports.ts` consumirá `src/domain/dashboard-metrics.ts` cuando
 *   exista la API completa de métricas y devolverá `ReportDocument`/tablas con
 *   filtros ya aplicados (owner/recepción/staff/recursos; sin duplicar métricas
 *   ni consultas de negocio aquí).
 * - Auditoría Fase 2: añadir evento `report.exported` (y el tipo seguro en
 *   `audit.ts`) con metadatos sin PII ni secretos: `reportKey`, `format`
 *   (`csv`/`pdf`), `rowCount`, `filterKeys`/hash de filtros, `generatedAt`.
 * - Exportación HTTP Fase 2 (Node runtime): usar `renderReportPdf` y
 *   `renderReportCsv`; responder con los headers de `buildReportDownloadHeaders`
 *   (no-store, Content-Type, Content-Disposition, nosniff). Las exportaciones
 *   son en memoria/stream temporal: no escribir en filesystem persistente ni
 *   en `public`.
 * - El dominio no incluye PII más allá de las filas recibidas en el informe; no
 *   debe leer env/secretos ni credenciales. Los importes solo se incluyen si
 *   el llamador ya verificó `report.financial`.
 */

export type ReportLocale = "es" | "en";

export type ReportColumnAlign = "left" | "right" | "center";

export type ReportColumnFormat =
  | "text"
  | "number"
  | "percent"
  | "currency"
  | "date"
  | "datetime";

export type ReportCellValue =
  | string
  | number
  | boolean
  | Date
  | null
  | undefined;

export type ReportTableRow = Readonly<Record<string, ReportCellValue>>;

export interface ReportColumn {
  /** Clave de la fila que alimenta la columna. */
  key: string;
  /** Etiqueta ya localizada por el llamador (o texto de negocio). */
  label: string;
  align?: ReportColumnAlign;
  format?: ReportColumnFormat;
  /** Peso relativo de anchura (> 0); si se omite se reparte por igual. */
  width?: number;
}

export interface ReportTable {
  /** Clave estable del informe/tabla (para URL/auditoría en Fase 2). */
  key: string;
  title?: string | null;
  columns: readonly ReportColumn[];
  rows: readonly ReportTableRow[];
  /** Texto para tabla sin filas; por defecto localizado ES/EN. */
  emptyText?: string | null;
}

export interface ReportBrandLogo {
  bytes: Uint8Array;
  mimeType: "image/png" | "image/jpeg";
}

export interface ReportBrand {
  /** Nombre comercial visible del negocio (cabecera de marca). */
  name: string;
  legalName?: string | null;
  taxId?: string | null;
  /** Logo opcional en memoria; nunca se lee del filesystem en runtime. */
  logo?: ReportBrandLogo | null;
  /** Color de acento hex `#RRGGBB`; si es inválido se usa el color por defecto. */
  accentColor?: string | null;
}

export interface ReportDocument {
  locale: ReportLocale;
  brand: ReportBrand;
  title: string;
  /** Período/filtros ya formateados; una línea o varias. */
  subtitle?: string | readonly string[] | null;
  generatedAt?: Date | string;
  /** Zona horaria IANA para fechas del documento y pie. */
  timezone?: string | null;
  /** Código ISO 4217 para columnas `currency`; por defecto EUR. */
  currency?: string | null;
  orientation?: "portrait" | "landscape";
  tables: readonly ReportTable[];
  footerNote?: string | null;
}

export interface ReportPdfOptions {
  /** Límite duro de filas de datos por página (cabecera se repite). */
  maxRowsPerPage?: number;
  /** Tamaño base de fuente de tabla en pt. */
  fontSize?: number;
  /** Margen de página en pt. */
  margin?: number;
}
