import {
  CSV_UTF8_BOM,
  escapeCsvCell,
} from "../csv";
import {
  REPORT_CSV_CONTENT_TYPE,
  buildReportDownloadHeaders,
  sanitizeReportFilename,
} from "./http";
import type { ReportCellValue } from "./types";

/**
 * BC-REP-01 — CSV seguro de informes (Fase 1).
 *
 * Reutiliza `escapeCsvCell`/`CSV_UTF8_BOM` de `src/domain/csv.ts`:
 * UTF-8 con BOM, comillas RFC 4180, CRLF y neutralización de fórmulas en
 * celdas de texto (incluidas las precedidas de tabulador/salto/línea).
 * Los valores numéricos tipados (`number`) no se alteran; los textos que
 * empiezan por `= + - @` sí se neutralizan.
 *
 * Límites explícitos (configurables para tests/fases):
 * - 50.000 filas, 100 columnas, 10.000 caracteres por celda y 25 MiB totales.
 * - Se rechaza antes de construir una salida excesiva; el error no incluye
 *   valores de celdas ni PII.
 */

export interface ReportCsvLimits {
  maxRows: number;
  maxColumns: number;
  maxCellChars: number;
  maxBytes: number;
}

export const REPORT_CSV_LIMITS: ReportCsvLimits = {
  maxRows: 50_000,
  maxColumns: 100,
  maxCellChars: 10_000,
  maxBytes: 25 * 1024 * 1024,
};

export type ReportCsvErrorCode =
  | "cell_too_long"
  | "duplicate_header"
  | "invalid_cell"
  | "invalid_headers"
  | "invalid_row"
  | "too_large"
  | "too_many_columns"
  | "too_many_rows";

export class ReportCsvError extends Error {
  constructor(
    readonly code: ReportCsvErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ReportCsvError";
  }
}

export interface ReportCsvInput {
  headers: readonly string[];
  /** Filas en el mismo orden que `headers`; se escapan por celda. */
  rows: readonly (readonly ReportCellValue[])[];
  filename?: string;
  limits?: Partial<ReportCsvLimits>;
}

export interface ReportCsvResult {
  /** Contenido completo con BOM UTF-8 y fin de línea CRLF. */
  content: string;
  byteLength: number;
  filename: string;
  contentType: string;
  contentDisposition: string;
  headers: Record<string, string>;
  rowCount: number;
  columnCount: number;
}

function resolveLimits(overrides?: Partial<ReportCsvLimits>): ReportCsvLimits {
  const limits = { ...REPORT_CSV_LIMITS, ...(overrides ?? {}) };
  for (const [name, value] of Object.entries(limits)) {
    if (!Number.isInteger(value) || value <= 0) {
      throw new ReportCsvError(
        "invalid_row",
        `Límite CSV no válido: ${name}.`,
      );
    }
  }
  return limits;
}

function normalizeCellText(value: string): string {
  return value.replace(/\r\n|\r|\n/g, "\r\n");
}

function formatCsvCell(
  value: ReportCellValue,
  limits: ReportCsvLimits,
  rowNumber: number,
  columnNumber: number,
): string {
  if (value === null || value === undefined) return "";
  let text: string;
  let numericOrSafe = false;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return "";
    text = value.toISOString();
    numericOrSafe = true;
  } else if (typeof value === "number") {
    if (!Number.isFinite(value)) return "";
    text = String(value);
    numericOrSafe = true;
  } else if (typeof value === "boolean") {
    text = value ? "true" : "false";
    numericOrSafe = true;
  } else if (typeof value === "string") {
    text = value;
  } else {
    throw new ReportCsvError(
      "invalid_cell",
      `Celda no soportada en fila ${rowNumber}, columna ${columnNumber}.`,
    );
  }
  if (text.length > limits.maxCellChars) {
    throw new ReportCsvError(
      "cell_too_long",
      `La celda de la fila ${rowNumber}, columna ${columnNumber} supera el máximo de ${limits.maxCellChars} caracteres.`,
    );
  }
  if (numericOrSafe) {
    return escapeCsvCell(text, { neutralizeFormulas: false });
  }
  return escapeCsvCell(normalizeCellText(text), { neutralizeFormulas: true });
}

export function renderReportCsv(input: ReportCsvInput): ReportCsvResult {
  const limits = resolveLimits(input.limits);
  if (!Array.isArray(input.headers) || input.headers.length === 0) {
    throw new ReportCsvError(
      "invalid_headers",
      "El informe CSV necesita al menos una cabecera.",
    );
  }
  if (input.headers.length > limits.maxColumns) {
    throw new ReportCsvError(
      "too_many_columns",
      `El CSV supera el máximo de ${limits.maxColumns} columnas.`,
    );
  }
  const seenHeaders = new Set<string>();
  const headerCells: string[] = [];
  for (let index = 0; index < input.headers.length; index += 1) {
    const rawHeader = input.headers[index];
    if (typeof rawHeader !== "string") {
      throw new ReportCsvError(
        "invalid_headers",
        `Cabecera no válida en la columna ${index + 1}.`,
      );
    }
    const header = rawHeader.trim();
    if (header.length === 0) {
      throw new ReportCsvError(
        "invalid_headers",
        `Cabecera vacía en la columna ${index + 1}.`,
      );
    }
    if (header.length > limits.maxCellChars) {
      throw new ReportCsvError(
        "cell_too_long",
        `La cabecera de la columna ${index + 1} supera el máximo de ${limits.maxCellChars} caracteres.`,
      );
    }
    const normalized = header.toLowerCase();
    if (seenHeaders.has(normalized)) {
      throw new ReportCsvError(
        "duplicate_header",
        `Cabecera duplicada en la columna ${index + 1}.`,
      );
    }
    seenHeaders.add(normalized);
    headerCells.push(
      escapeCsvCell(normalizeCellText(header), { neutralizeFormulas: true }),
    );
  }

  if (!Array.isArray(input.rows)) {
    throw new ReportCsvError("invalid_row", "Las filas del CSV no son una lista.");
  }
  if (input.rows.length > limits.maxRows) {
    throw new ReportCsvError(
      "too_many_rows",
      `El CSV supera el máximo de ${limits.maxRows} filas.`,
    );
  }

  let totalBytes = Buffer.byteLength(CSV_UTF8_BOM, "utf8");
  const headerLine = headerCells.join(",");
  totalBytes += Buffer.byteLength(headerLine, "utf8") + 2;
  if (totalBytes > limits.maxBytes) {
    throw new ReportCsvError(
      "too_large",
      `El CSV supera el tamaño máximo permitido (${limits.maxBytes} bytes).`,
    );
  }
  const lines: string[] = [headerLine];

  for (let rowIndex = 0; rowIndex < input.rows.length; rowIndex += 1) {
    const row = input.rows[rowIndex];
    if (!Array.isArray(row) || row.length !== input.headers.length) {
      throw new ReportCsvError(
        "invalid_row",
        `La fila ${rowIndex + 1} no tiene ${input.headers.length} celdas.`,
      );
    }
    const cells: string[] = [];
    for (let columnIndex = 0; columnIndex < row.length; columnIndex += 1) {
      cells.push(
        formatCsvCell(
          row[columnIndex],
          limits,
          rowIndex + 1,
          columnIndex + 1,
        ),
      );
    }
    const line = cells.join(",");
    const lineBytes = Buffer.byteLength(line, "utf8") + 2;
    if (totalBytes + lineBytes > limits.maxBytes) {
      throw new ReportCsvError(
        "too_large",
        `El CSV supera el tamaño máximo permitido (${limits.maxBytes} bytes).`,
      );
    }
    totalBytes += lineBytes;
    lines.push(line);
  }

  const content = `${CSV_UTF8_BOM}${lines.join("\r\n")}\r\n`;
  const filename = input.filename ?? "informe.csv";
  const safeName = sanitizeReportFilename(filename, "csv").ascii;
  const headers = buildReportDownloadHeaders({
    filename,
    contentType: REPORT_CSV_CONTENT_TYPE,
    extension: "csv",
  });
  return {
    content,
    byteLength: totalBytes,
    filename: safeName,
    contentType: REPORT_CSV_CONTENT_TYPE,
    contentDisposition: headers["Content-Disposition"],
    headers,
    rowCount: input.rows.length,
    columnCount: input.headers.length,
  };
}
