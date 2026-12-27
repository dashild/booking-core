import { gunzipSync } from "node:zlib";

import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";

import {
  LATO_REGULAR_TTF_GZIP_BASE64,
  LATO_REGULAR_TTF_SHA256,
} from "./fonts/lato-regular-data";
import type {
  ReportBrand,
  ReportCellValue,
  ReportColumn,
  ReportColumnAlign,
  ReportDocument,
  ReportLocale,
  ReportPdfOptions,
  ReportTable,
} from "./types";

/**
 * BC-REP-01 — Render PDF 1.0 de informes (Fase 1).
 *
 * Fuente: Lato Regular (SIL Open Font License 1.1) desde el repositorio oficial
 * de Google Fonts (`ofl/lato/Lato-Regular.ttf`). Los bytes TTF van embebidos en
 * el bundle como gzip+base64 (`fonts/lato-regular-data.ts`), por lo que no se
 * necesita filesystem en runtime (Next serverless/standalone). El texto de la
 * fuente, su SHA-256 y la licencia OFL están en `src/domain/reports/fonts/`.
 *
 * Características:
 * - Cabecera de marca (nombre, datos legales opcionales, logo PNG/JPEG en
 *   memoria) en todas las páginas; título y subtítulo (período/filtros) en la
 *   primera.
 * - Tablas paginadas con cabecera de columnas repetida, filas que nunca se
 *   parten entre páginas, ajuste de texto por celda con truncado visible y
 *   límite configurable de filas por página (por defecto 32).
 * - Columnas numéricas alineadas a la derecha (automático si todos los valores
 *   no nulos son números, o `align: "right"`/`format: "currency"`).
 * - Pie con página/total y fecha generada en todas las páginas.
 * - Soporte de acentos ES/EN y `€` mediante la fuente OFL embebida; los campos
 *   de moneda/fecha usan `Intl` con locale del informe.
 *
 * Seguridad: no lee filesystem, env ni red; solo serializa `ReportDocument`
 * (las filas son responsabilidad del llamador de Fase 2, que ya aplica
 * permisos/filtros y evita PII no autorizada).
 */

export const REPORT_PDF_FONT_NAME = "Lato";
export const REPORT_PDF_FONT_LICENSE = "SIL Open Font License 1.1";
export const REPORT_PDF_FONT_SHA256 = LATO_REGULAR_TTF_SHA256;
export const REPORT_PDF_DEFAULT_MAX_ROWS_PER_PAGE = 32;

export interface ReportPdfOptionsResolved {
  maxRowsPerPage: number;
  fontSize: number;
  margin: number;
}

export type ReportPdfErrorCode =
  | "invalid_document"
  | "invalid_option"
  | "row_too_tall";

export class ReportPdfError extends Error {
  constructor(
    readonly code: ReportPdfErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ReportPdfError";
  }
}

const A4 = { width: 595.28, height: 841.89 };
const DEFAULT_ACCENT = "#315FAA";
const MAX_CELL_LINES = 3;
const MAX_HEADER_LINES = 2;
const ROW_PADDING_Y = 3;
const CELL_PADDING_X = 3;
const FOOTER_HEIGHT = 28;

let embeddedFontBytesCache: Uint8Array | null = null;

function loadEmbeddedFontBytes(): Uint8Array {
  if (!embeddedFontBytesCache) {
    const compressed = Buffer.from(LATO_REGULAR_TTF_GZIP_BASE64, "base64");
    embeddedFontBytesCache = new Uint8Array(gunzipSync(compressed));
  }
  return embeddedFontBytesCache;
}

interface RgbColor {
  r: number;
  g: number;
  b: number;
}

function parseHexColor(value: string | null | undefined, fallback: string): RgbColor {
  const source = (value ?? "").trim();
  const match = /^#([0-9a-fA-F]{6})$/.exec(source);
  const hex = match ? match[1] : fallback.slice(1);
  return {
    r: parseInt(hex.slice(0, 2), 16) / 255,
    g: parseInt(hex.slice(2, 4), 16) / 255,
    b: parseInt(hex.slice(4, 6), 16) / 255,
  };
}

function resolveOptions(options: ReportPdfOptions | undefined): ReportPdfOptionsResolved {
  const maxRowsPerPage =
    options?.maxRowsPerPage ?? REPORT_PDF_DEFAULT_MAX_ROWS_PER_PAGE;
  const fontSize = options?.fontSize ?? 8.5;
  const margin = options?.margin ?? 36;
  if (
    !Number.isInteger(maxRowsPerPage) ||
    maxRowsPerPage < 1 ||
    maxRowsPerPage > 200
  ) {
    throw new ReportPdfError(
      "invalid_option",
      "maxRowsPerPage debe ser un entero entre 1 y 200.",
    );
  }
  if (!Number.isFinite(fontSize) || fontSize < 5 || fontSize > 14) {
    throw new ReportPdfError(
      "invalid_option",
      "fontSize debe estar entre 5 y 14.",
    );
  }
  if (!Number.isFinite(margin) || margin < 16 || margin > 80) {
    throw new ReportPdfError(
      "invalid_option",
      "margin debe estar entre 16 y 80.",
    );
  }
  return { maxRowsPerPage, fontSize, margin };
}

function validateDocument(document: ReportDocument): void {
  if (!document || typeof document !== "object") {
    throw new ReportPdfError("invalid_document", "Documento de informe no válido.");
  }
  if (document.locale !== "es" && document.locale !== "en") {
    throw new ReportPdfError("invalid_document", "Locale de informe no soportado.");
  }
  if (
    !document.brand ||
    typeof document.brand.name !== "string" ||
    document.brand.name.trim().length === 0
  ) {
    throw new ReportPdfError(
      "invalid_document",
      "El informe necesita el nombre del negocio.",
    );
  }
  if (typeof document.title !== "string" || document.title.trim().length === 0) {
    throw new ReportPdfError(
      "invalid_document",
      "El informe necesita un título.",
    );
  }
  if (!Array.isArray(document.tables)) {
    throw new ReportPdfError("invalid_document", "tables debe ser una lista.");
  }
  for (const table of document.tables) {
    if (!table || typeof table !== "object") {
      throw new ReportPdfError("invalid_document", "Tabla de informe no válida.");
    }
    if (!Array.isArray(table.columns) || table.columns.length === 0) {
      throw new ReportPdfError(
        "invalid_document",
        "Cada tabla necesita al menos una columna.",
      );
    }
    const keys = new Set<string>();
    for (const column of table.columns) {
      if (
        !column ||
        typeof column.key !== "string" ||
        column.key.length === 0 ||
        typeof column.label !== "string" ||
        column.label.trim().length === 0
      ) {
        throw new ReportPdfError(
          "invalid_document",
          "Columna de informe no válida.",
        );
      }
      if (keys.has(column.key)) {
        throw new ReportPdfError(
          "invalid_document",
          `Columna duplicada en la tabla ${table.key}.`,
        );
      }
      keys.add(column.key);
      if (
        column.width !== undefined &&
        (!Number.isFinite(column.width) || column.width <= 0)
      ) {
        throw new ReportPdfError(
          "invalid_document",
          `Anchura no válida en la columna ${column.key}.`,
        );
      }
    }
    if (!Array.isArray(table.rows)) {
      throw new ReportPdfError("invalid_document", "rows debe ser una lista.");
    }
  }
}

function resolveLocaleTag(locale: ReportLocale): string {
  return locale === "es" ? "es-ES" : "en-GB";
}

function sanitizePdfText(value: string): string {
  return value
    .replace(/\r\n|\r/g, "\n")
    .replace(/\t/g, " ")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ")
    .replace(/\u00a0|\u202f/g, " ");
}

function resolveTimeZone(timezone: string | null | undefined): string | undefined {
  if (!timezone) return undefined;
  try {
    new Intl.DateTimeFormat("es-ES", { timeZone: timezone }).format(new Date());
    return timezone;
  } catch {
    return undefined;
  }
}

function resolveCurrency(currency: string | null | undefined): string {
  const normalized = (currency ?? "EUR").trim().toUpperCase();
  return /^[A-Z]{3}$/.test(normalized) ? normalized : "EUR";
}

function parseGeneratedAt(value: Date | string | undefined): Date {
  if (value === undefined) return new Date();
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new ReportPdfError(
      "invalid_document",
      "generatedAt no es una fecha válida.",
    );
  }
  return date;
}

function flattenSubtitle(
  subtitle: string | readonly string[] | null | undefined,
): string[] {
  if (!subtitle) return [];
  if (typeof subtitle === "string") {
    return subtitle
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
  }
  return subtitle
    .flatMap((line) => String(line).split(/\r?\n/))
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

interface IntlFormatters {
  localeTag: string;
  currency: string;
  timezone?: string;
  formatDate: (date: Date) => string;
  formatDateTime: (date: Date) => string;
  formatNumber: (value: number) => string;
  formatCurrency: (value: number) => string;
  formatPercent: (value: number) => string;
}

function createFormatters(document: ReportDocument): IntlFormatters {
  const localeTag = resolveLocaleTag(document.locale);
  const timezone = resolveTimeZone(document.timezone);
  const currency = resolveCurrency(document.currency);
  const dateOptions: Intl.DateTimeFormatOptions = {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    ...(timezone ? { timeZone: timezone } : {}),
  };
  const dateTimeOptions: Intl.DateTimeFormatOptions = {
    ...dateOptions,
    hour: "2-digit",
    minute: "2-digit",
  };
  const formatNumberWith = (value: number, options: Intl.NumberFormatOptions) =>
    sanitizePdfText(new Intl.NumberFormat(localeTag, options).format(value));
  const dateFormat = new Intl.DateTimeFormat(localeTag, dateOptions);
  const dateTimeFormat = new Intl.DateTimeFormat(localeTag, dateTimeOptions);
  return {
    localeTag,
    currency,
    timezone,
    formatDate: (date) => sanitizePdfText(dateFormat.format(date)),
    formatDateTime: (date) => sanitizePdfText(dateTimeFormat.format(date)),
    formatNumber: (value) =>
      formatNumberWith(value, {
        maximumFractionDigits: 2,
        minimumFractionDigits: 0,
      }),
    formatCurrency: (value) =>
      formatNumberWith(value, {
        style: "currency",
        currency,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }),
    formatPercent: (value) =>
      formatNumberWith(value, { style: "percent", maximumFractionDigits: 1 }),
  };
}

function formatDateValue(
  value: ReportCellValue,
  format: "date" | "datetime",
  formatters: IntlFormatters,
): string {
  const date =
    value instanceof Date
      ? value
      : typeof value === "string" || typeof value === "number"
        ? new Date(value)
        : null;
  if (!date || Number.isNaN(date.getTime())) {
    return value === null || value === undefined ? "" : String(value);
  }
  return format === "datetime"
    ? formatters.formatDateTime(date)
    : formatters.formatDate(date);
}

function formatCellValue(
  value: ReportCellValue,
  column: ReportColumn,
  document: ReportDocument,
  formatters: IntlFormatters,
): string {
  if (value === null || value === undefined) return "";
  const format = column.format;
  if (format === "date" || format === "datetime") {
    return formatDateValue(value, format, formatters);
  }
  if (format === "currency") {
    if (typeof value === "number" && Number.isFinite(value)) {
      return formatters.formatCurrency(value);
    }
    return sanitizePdfText(String(value));
  }
  if (format === "number" || format === "percent") {
    if (typeof value === "number" && Number.isFinite(value)) {
      return format === "percent"
        ? formatters.formatPercent(value)
        : formatters.formatNumber(value);
    }
    return sanitizePdfText(String(value));
  }
  if (value instanceof Date) {
    return formatDateValue(value, "date", formatters);
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? formatters.formatNumber(value) : "";
  }
  if (typeof value === "boolean") {
    return value
      ? document.locale === "es"
        ? "Sí"
        : "Yes"
      : document.locale === "es"
        ? "No"
        : "No";
  }
  return sanitizePdfText(String(value));
}

function resolveColumnAlign(
  column: ReportColumn,
  table: ReportTable,
): ReportColumnAlign {
  if (column.align) return column.align;
  if (
    column.format === "currency" ||
    column.format === "number" ||
    column.format === "percent"
  ) {
    return "right";
  }
  const values = table.rows
    .map((row) => row[column.key])
    .filter((value) => value !== null && value !== undefined);
  if (
    values.length > 0 &&
    values.every((value) => typeof value === "number" && Number.isFinite(value))
  ) {
    return "right";
  }
  return "left";
}

function fitSingleLine(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number,
): string {
  const clean = sanitizePdfText(text).replace(/\n/g, " ").trim();
  if (!clean) return "";
  if (font.widthOfTextAtSize(clean, size) <= maxWidth) return clean;
  const chars = Array.from(clean);
  let low = 0;
  let high = chars.length;
  let best = "";
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const candidate = `${chars.slice(0, mid).join("").trimEnd()}...`;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      best = candidate;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return best || "...";
}

function wrapText(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number,
  maxLines: number,
): string[] {
  const clean = sanitizePdfText(text);
  if (!clean) return [""];
  if (maxWidth <= 0) return ["..."];

  const lines: string[] = [];

  const wrapParagraph = (paragraph: string) => {
    if (paragraph.length === 0) {
      if (lines.length < maxLines) lines.push("");
      return;
    }
    const words = paragraph.split(" ");
    let current = "";
    const flush = () => {
      if (lines.length >= maxLines) return;
      lines.push(current);
    };
    for (const word of words) {
      if (lines.length >= maxLines) return;
      if (word.length === 0) {
        if (current.length > 0 && !current.endsWith(" ")) current += " ";
        continue;
      }
      const candidate = current.length === 0 ? word : `${current} ${word}`;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        current = candidate;
        continue;
      }
      if (current.length > 0) {
        flush();
        current = "";
        if (lines.length >= maxLines) return;
      }
      if (font.widthOfTextAtSize(word, size) <= maxWidth) {
        current = word;
        continue;
      }
      // Palabra más ancha que la columna: partir por caracteres.
      let chunk = "";
      for (const char of Array.from(word)) {
        const next = chunk + char;
        if (font.widthOfTextAtSize(next, size) <= maxWidth || chunk.length === 0) {
          chunk = next;
        } else {
          if (lines.length >= maxLines) return;
          lines.push(chunk);
          chunk = char;
        }
      }
      current = chunk;
    }
    if (lines.length < maxLines && current.length > 0) {
      lines.push(current);
    } else if (lines.length > 0 && current.length > 0) {
      // Hay contenido pendiente: truncar la última línea visible.
      const lastIndex = Math.min(lines.length, maxLines) - 1;
      lines[lastIndex] = fitSingleLine(`${lines[lastIndex]}...`, font, size, maxWidth);
    }
  };

  const paragraphs = clean.split("\n");
  for (const paragraph of paragraphs) {
    if (lines.length >= maxLines) break;
    wrapParagraph(paragraph);
  }
  while (lines.length < maxLines && lines.length === 0) {
    lines.push("");
  }
  return lines.slice(0, maxLines);
}

interface ColumnLayout {
  column: ReportColumn;
  x: number;
  width: number;
  align: ReportColumnAlign;
}

interface TableLayout {
  columns: ColumnLayout[];
  table: ReportTable;
}

function layoutTable(
  table: ReportTable,
  pageWidth: number,
  margin: number,
): TableLayout {
  const available = pageWidth - margin * 2;
  const weights = table.columns.map((column) => column.width ?? 1);
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  let x = margin;
  const columns: ColumnLayout[] = [];
  table.columns.forEach((column, index) => {
    const width = (available * weights[index]) / totalWeight;
    columns.push({
      column,
      x,
      width,
      align: resolveColumnAlign(column, table),
    });
    x += width;
  });
  return { columns, table };
}

interface HeaderSegment {
  layout: TableLayout;
  linesByColumn: string[][];
  height: number;
}

function measureHeader(
  layout: TableLayout,
  font: PDFFont,
  fontSize: number,
): HeaderSegment {
  const headerFontSize = Math.max(6, fontSize - 0.5);
  const lineHeight = headerFontSize * 1.25;
  const linesByColumn = layout.columns.map((column) =>
    wrapText(
      column.column.label,
      font,
      headerFontSize,
      Math.max(4, column.width - CELL_PADDING_X * 2),
      MAX_HEADER_LINES,
    ),
  );
  const maxLines = Math.max(
    1,
    ...linesByColumn.map((lines) => lines.length),
  );
  const height = maxLines * lineHeight + ROW_PADDING_Y * 2;
  return { layout, linesByColumn, height };
}

interface RowSegment {
  linesByColumn: string[][];
  height: number;
}

function measureRow(
  table: ReportTable,
  row: Record<string, ReportCellValue>,
  layout: TableLayout,
  document: ReportDocument,
  formatters: IntlFormatters,
  font: PDFFont,
  fontSize: number,
): RowSegment {
  const lineHeight = fontSize * 1.25;
  const linesByColumn = layout.columns.map((column) =>
    wrapText(
      formatCellValue(row[column.column.key], column.column, document, formatters),
      font,
      fontSize,
      Math.max(4, column.width - CELL_PADDING_X * 2),
      MAX_CELL_LINES,
    ),
  );
  const maxLines = Math.max(1, ...linesByColumn.map((lines) => lines.length));
  const height = maxLines * lineHeight + ROW_PADDING_Y * 2;
  return { linesByColumn, height };
}

interface PdfLayoutContext {
  pdf: PDFDocument;
  page: PDFPage;
  pages: PDFPage[];
  font: PDFFont;
  document: ReportDocument;
  formatters: IntlFormatters;
  options: ReportPdfOptionsResolved;
  pageWidth: number;
  pageHeight: number;
  accent: RgbColor;
  logo: PDFImage | null;
  cursorY: number;
  contentBottom: number;
}

function pageContentWidth(ctx: PdfLayoutContext): number {
  return ctx.pageWidth - ctx.options.margin * 2;
}

function drawBrandHeader(
  ctx: PdfLayoutContext,
  firstPage: boolean,
): void {
  const { page, font, options, pageHeight, pageWidth, accent } = ctx;
  const topY = pageHeight - options.margin;
  let textX = options.margin;
  let headerHeight = 28;

  if (ctx.logo) {
    const dims = ctx.logo.scaleToFit(96, 38);
    page.drawImage(ctx.logo, {
      x: options.margin,
      y: topY - dims.height,
      width: dims.width,
      height: dims.height,
    });
    textX = options.margin + dims.width + 10;
    headerHeight = Math.max(headerHeight, dims.height);
  }

  const brandName = fitSingleLine(
    ctx.document.brand.name,
    font,
    12,
    Math.max(40, pageWidth - options.margin - textX),
  );
  page.drawText(brandName, {
    x: textX,
    y: topY - 12,
    size: 12,
    font,
    color: rgb(accent.r, accent.g, accent.b),
  });
  const legalBits = [
    ctx.document.brand.legalName,
    ctx.document.brand.taxId ? `NIF ${ctx.document.brand.taxId}` : null,
  ].filter((value): value is string => Boolean(value && value.trim()));
  if (firstPage && legalBits.length > 0) {
    page.drawText(
      fitSingleLine(
        legalBits.join(" · "),
        font,
        7.5,
        Math.max(40, pageWidth - options.margin - textX),
      ),
      {
        x: textX,
        y: topY - 24,
        size: 7.5,
        font,
        color: rgb(0.35, 0.38, 0.42),
      },
    );
    headerHeight = Math.max(headerHeight, 28);
  }

  const lineY = topY - Math.max(headerHeight, 26) - 4;
  page.drawLine({
    start: { x: options.margin, y: lineY },
    end: { x: pageWidth - options.margin, y: lineY },
    thickness: 0.8,
    color: rgb(accent.r, accent.g, accent.b),
  });
  ctx.cursorY = lineY - 10;

  if (firstPage) {
    page.drawText(
      fitSingleLine(
        ctx.document.title,
        font,
        18,
        pageContentWidth(ctx),
      ),
      {
        x: options.margin,
        y: ctx.cursorY - 14,
        size: 18,
        font,
        color: rgb(0.12, 0.15, 0.2),
      },
    );
    ctx.cursorY -= 24;

    const subtitleLines = flattenSubtitle(ctx.document.subtitle);
    let subtitleCount = 0;
    for (const line of subtitleLines) {
      if (subtitleCount >= 6) break;
      const wrapped = wrapText(
        line,
        font,
        9,
        pageContentWidth(ctx),
        2,
      );
      for (const wrappedLine of wrapped) {
        if (subtitleCount >= 6) break;
        page.drawText(wrappedLine, {
          x: options.margin,
          y: ctx.cursorY - 9,
          size: 9,
          font,
          color: rgb(0.35, 0.38, 0.42),
        });
        ctx.cursorY -= 11.5;
        subtitleCount += 1;
      }
    }
    if (subtitleCount > 0) ctx.cursorY -= 4;
  } else {
    const continuation = fitSingleLine(
      `${ctx.document.title}${ctx.document.locale === "es" ? " (continuación)" : " (continued)"}`,
      font,
      9,
      pageContentWidth(ctx),
    );
    page.drawText(continuation, {
      x: options.margin,
      y: ctx.cursorY - 9,
      size: 9,
      font,
      color: rgb(0.35, 0.38, 0.42),
    });
    ctx.cursorY -= 15;
  }
  ctx.contentBottom = options.margin + FOOTER_HEIGHT;
}

async function embedLogo(
  pdf: PDFDocument,
  brand: ReportBrand,
): Promise<PDFImage | null> {
  if (!brand.logo?.bytes || brand.logo.bytes.length === 0) return null;
  try {
    if (brand.logo.mimeType === "image/png") {
      return await pdf.embedPng(brand.logo.bytes);
    }
    if (brand.logo.mimeType === "image/jpeg") {
      return await pdf.embedJpg(brand.logo.bytes);
    }
  } catch {
    return null;
  }
  return null;
}

function addPage(ctx: PdfLayoutContext, firstPage: boolean): void {
  const page = ctx.pdf.addPage([ctx.pageWidth, ctx.pageHeight]);
  ctx.pages.push(page);
  ctx.page = page;
  drawBrandHeader(ctx, firstPage);
}

function ensureSpace(ctx: PdfLayoutContext, needed: number): void {
  if (ctx.cursorY - needed < ctx.contentBottom) {
    addPage(ctx, false);
  }
}

function drawTableSegmentHeader(
  ctx: PdfLayoutContext,
  segment: HeaderSegment,
  headerFontSize: number,
): void {
  const { page, font, options } = ctx;
  const top = ctx.cursorY;
  page.drawRectangle({
    x: options.margin,
    y: top - segment.height,
    width: pageContentWidth(ctx),
    height: segment.height,
    color: rgb(0.93, 0.95, 0.98),
  });
  const lineHeight = headerFontSize * 1.25;
  segment.layout.columns.forEach((column, index) => {
    const lines = segment.linesByColumn[index];
    lines.forEach((line, lineIndex) => {
      const width = font.widthOfTextAtSize(line, headerFontSize);
      const textX =
        column.align === "right"
          ? column.x + column.width - CELL_PADDING_X - width
          : column.align === "center"
            ? column.x + (column.width - width) / 2
            : column.x + CELL_PADDING_X;
      page.drawText(line, {
        x: Math.max(column.x + 1, textX),
        y: top - ROW_PADDING_Y - headerFontSize - lineIndex * lineHeight,
        size: headerFontSize,
        font,
        color: rgb(0.15, 0.18, 0.23),
      });
    });
  });
  page.drawLine({
    start: { x: options.margin, y: top - segment.height },
    end: { x: options.margin + pageContentWidth(ctx), y: top - segment.height },
    thickness: 0.5,
    color: rgb(0.7, 0.74, 0.8),
  });
  ctx.cursorY = top - segment.height;
}

function drawTableTitle(
  ctx: PdfLayoutContext,
  table: ReportTable,
  continued: boolean,
): void {
  if (!table.title) return;
  ensureSpace(ctx, 16);
  const label = continued
    ? `${table.title}${ctx.document.locale === "es" ? " (continuación)" : " (continued)"}`
    : table.title;
  ctx.page.drawText(
    fitSingleLine(label, ctx.font, 10.5, pageContentWidth(ctx)),
    {
      x: ctx.options.margin,
      y: ctx.cursorY - 11,
      size: 10.5,
      font: ctx.font,
      color: rgb(0.15, 0.18, 0.23),
    },
  );
  ctx.cursorY -= 15;
}

function drawRow(
  ctx: PdfLayoutContext,
  rowSegment: RowSegment,
  columns: ColumnLayout[],
  stripe: boolean,
  lineHeight: number,
): void {
  const { page, font, options } = ctx;
  const top = ctx.cursorY;
  if (stripe) {
    page.drawRectangle({
      x: options.margin,
      y: top - rowSegment.height,
      width: pageContentWidth(ctx),
      height: rowSegment.height,
      color: rgb(0.975, 0.98, 0.99),
    });
  }
  columns.forEach((column, index) => {
    const lines = rowSegment.linesByColumn[index];
    lines.forEach((line, lineIndex) => {
      if (!line) return;
      const width = font.widthOfTextAtSize(line, options.fontSize);
      const textX =
        column.align === "right"
          ? column.x + column.width - CELL_PADDING_X - width
          : column.align === "center"
            ? column.x + (column.width - width) / 2
            : column.x + CELL_PADDING_X;
      page.drawText(line, {
        x: Math.max(column.x + 1, textX),
        y: top - ROW_PADDING_Y - options.fontSize - lineIndex * lineHeight,
        size: options.fontSize,
        font,
        color: rgb(0.12, 0.15, 0.2),
      });
    });
  });
  page.drawLine({
    start: { x: options.margin, y: top - rowSegment.height },
    end: { x: options.margin + pageContentWidth(ctx), y: top - rowSegment.height },
    thickness: 0.25,
    color: rgb(0.87, 0.89, 0.92),
  });
  ctx.cursorY = top - rowSegment.height;
}

function renderTable(
  ctx: PdfLayoutContext,
  table: ReportTable,
): void {
  const layout = layoutTable(table, ctx.pageWidth, ctx.options.margin);
  const fontSize = ctx.options.fontSize;
  const headerFontSize = Math.max(6, fontSize - 0.5);
  const lineHeight = fontSize * 1.25;
  const segment = measureHeader(layout, ctx.font, fontSize);

  const startNewPage = (continued: boolean) => {
    addPage(ctx, false);
    drawTableTitle(ctx, table, continued);
    ensureSpace(ctx, segment.height + Math.min(lineHeight, 12));
    drawTableSegmentHeader(ctx, segment, headerFontSize);
  };

  // Deja espacio para título + cabecera + al menos una fila si se puede.
  const firstRowHeight =
    table.rows.length > 0
      ? measureRow(
          table,
          table.rows[0],
          layout,
          ctx.document,
          ctx.formatters,
          ctx.font,
          fontSize,
        ).height
      : lineHeight + ROW_PADDING_Y * 2;
  const titleHeight = table.title ? 15 : 0;
  if (
    ctx.cursorY - (titleHeight + segment.height + firstRowHeight) <
    ctx.contentBottom
  ) {
    addPage(ctx, false);
  }
  drawTableTitle(ctx, table, false);
  drawTableSegmentHeader(ctx, segment, headerFontSize);
  let rowsOnPage = 0;

  if (table.rows.length === 0) {
    const emptyLabel =
      table.emptyText ??
      (ctx.document.locale === "es" ? "Sin datos" : "No data");
    const emptyHeight = lineHeight + ROW_PADDING_Y * 2;
    if (ctx.cursorY - emptyHeight < ctx.contentBottom) {
      startNewPage(true);
      rowsOnPage = 0;
    }
    ctx.page.drawText(
      fitSingleLine(emptyLabel, ctx.font, fontSize, pageContentWidth(ctx)),
      {
        x: ctx.options.margin + CELL_PADDING_X,
        y: ctx.cursorY - ROW_PADDING_Y - fontSize,
        size: fontSize,
        font: ctx.font,
        color: rgb(0.4, 0.43, 0.48),
      },
    );
    ctx.cursorY -= emptyHeight;
  } else {
    for (let index = 0; index < table.rows.length; index += 1) {
      const rowSegment = measureRow(
        table,
        table.rows[index],
        layout,
        ctx.document,
        ctx.formatters,
        ctx.font,
        fontSize,
      );
      // Reserva conservadora de cabecera de marca + continuación + título +
      // cabecera de tabla para garantizar que la fila cabe entera en página nueva.
      const freshPageRowCapacity =
        ctx.pageHeight -
        ctx.options.margin -
        88 -
        titleHeight -
        segment.height -
        ctx.contentBottom;
      if (rowSegment.height > freshPageRowCapacity) {
        throw new ReportPdfError(
          "row_too_tall",
          "Una fila del informe no cabe en una página.",
        );
      }
      if (
        rowsOnPage >= ctx.options.maxRowsPerPage ||
        ctx.cursorY - rowSegment.height < ctx.contentBottom
      ) {
        startNewPage(true);
        rowsOnPage = 0;
      }
      drawRow(
        ctx,
        rowSegment,
        layout.columns,
        index % 2 === 1,
        lineHeight,
      );
      rowsOnPage += 1;
    }
  }
  ctx.cursorY -= 12;
}

function drawFooters(
  ctx: PdfLayoutContext,
  generatedAt: Date,
): void {
  const totalPages = ctx.pages.length;
  const dateText = ctx.formatters.formatDate(generatedAt);
  const pageLabel = (pageNumber: number) =>
    ctx.document.locale === "es"
      ? `Página ${pageNumber} de ${totalPages}`
      : `Page ${pageNumber} of ${totalPages}`;
  const generatedLabel =
    ctx.document.locale === "es"
      ? `Generado: ${dateText}`
      : `Generated: ${dateText}`;
  const footerNote = flattenSubtitle(ctx.document.footerNote).join(" · ");

  ctx.pages.forEach((page, index) => {
    const lineY = ctx.options.margin + 20;
    page.drawLine({
      start: { x: ctx.options.margin, y: lineY },
      end: { x: ctx.pageWidth - ctx.options.margin, y: lineY },
      thickness: 0.4,
      color: rgb(0.8, 0.82, 0.86),
    });
    const rightText = fitSingleLine(
      `${pageLabel(index + 1)} · ${generatedLabel}`,
      ctx.font,
      7.5,
      pageContentWidth(ctx) * 0.62,
    );
    const rightWidth = ctx.font.widthOfTextAtSize(rightText, 7.5);
    page.drawText(rightText, {
      x: ctx.pageWidth - ctx.options.margin - rightWidth,
      y: ctx.options.margin + 7,
      size: 7.5,
      font: ctx.font,
      color: rgb(0.4, 0.43, 0.48),
    });
    if (footerNote) {
      const maxLeftWidth = pageContentWidth(ctx) - rightWidth - 14;
      if (maxLeftWidth > 30) {
        page.drawText(
          fitSingleLine(footerNote, ctx.font, 7, maxLeftWidth),
          {
            x: ctx.options.margin,
            y: ctx.options.margin + 7,
            size: 7,
            font: ctx.font,
            color: rgb(0.4, 0.43, 0.48),
          },
        );
      }
    }
  });
}

/**
 * Genera un PDF A4 (o A4 apaisado) en memoria con el informe indicado.
 * Devuelve `Uint8Array` con cabecera `%PDF-`; no escribe en disco.
 */
export async function renderReportPdf(
  document: ReportDocument,
  options?: ReportPdfOptions,
): Promise<Uint8Array> {
  validateDocument(document);
  const resolvedOptions = resolveOptions(options);
  const generatedAt = parseGeneratedAt(document.generatedAt);
  const formatters = createFormatters(document);
  const landscape = document.orientation === "landscape";
  const pageWidth = landscape ? A4.height : A4.width;
  const pageHeight = landscape ? A4.width : A4.height;

  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(loadEmbeddedFontBytes(), { subset: true });
  const logo = await embedLogo(pdf, document.brand);

  pdf.setTitle(document.title);
  pdf.setAuthor(document.brand.name);
  pdf.setSubject(flattenSubtitle(document.subtitle).join(" · "));
  pdf.setCreator("BookingCore");
  pdf.setProducer("BookingCore (pdf-lib)");
  pdf.setCreationDate(generatedAt);
  pdf.setModificationDate(generatedAt);
  pdf.setLanguage(document.locale === "es" ? "es-ES" : "en-GB");

  const accent = parseHexColor(document.brand.accentColor, DEFAULT_ACCENT);
  const context: PdfLayoutContext = {
    pdf,
    page: null as unknown as PDFPage,
    pages: [],
    font,
    document,
    formatters,
    options: resolvedOptions,
    pageWidth,
    pageHeight,
    accent,
    logo,
    cursorY: pageHeight - resolvedOptions.margin,
    contentBottom: resolvedOptions.margin + FOOTER_HEIGHT,
  };
  addPage(context, true);

  if (document.tables.length === 0) {
    ensureSpace(context, 16);
    context.page.drawText(
      fitSingleLine(
        document.locale === "es"
          ? "El informe no contiene tablas."
          : "The report has no tables.",
        font,
        10,
        pageContentWidth(context),
      ),
      {
        x: resolvedOptions.margin,
        y: context.cursorY - 12,
        size: 10,
        font,
        color: rgb(0.4, 0.43, 0.48),
      },
    );
    context.cursorY -= 16;
  } else {
    for (const table of document.tables) {
      renderTable(context, table);
    }
  }

  drawFooters(context, generatedAt);
  return pdf.save();
}
