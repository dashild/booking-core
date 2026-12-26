import { createHash } from "node:crypto";

/**
 * Parser y serializador CSV sin dependencias externas para BC-CSV-01.
 *
 * Reglas de seguridad:
 * - BOM UTF-8 opcional al inicio.
 * - Comillas dobles escapadas (`""`), comas y saltos de línea dentro de comillas.
 * - Fin de línea CRLF, LF o CR.
 * - Cabeceras vacías o duplicadas rechazadas.
 * - Límites duros de filas y bytes (1.000 filas / 2 MB por defecto).
 * - Celdas exportadas neutralizadas frente a inyección de fórmulas.
 */

export const CSV_MAX_ROWS = 1000;
export const CSV_MAX_BYTES = 2 * 1024 * 1024;
export const CSV_UTF8_BOM = "\uFEFF";

export type CsvErrorCode =
  | "too_large"
  | "too_many_rows"
  | "empty_file"
  | "empty_header"
  | "duplicate_header"
  | "invalid_header"
  | "unterminated_quote"
  | "malformed_row";

export class CsvError extends Error {
  constructor(
    message: string,
    readonly code: CsvErrorCode,
  ) {
    super(message);
    this.name = "CsvError";
  }
}

export interface ParsedCsvRow {
  /** Número de registro lógico contando la cabecera como fila 1. */
  rowNumber: number;
  cells: string[];
}

export interface ParsedCsv {
  headers: string[];
  rows: ParsedCsvRow[];
}

export interface ParseCsvOptions {
  maxRows?: number;
  maxBytes?: number;
}

function parseRecords(text: string, maxRows: number): string[][] {
  const records: string[][] = [];
  let record: string[] = [];
  let field = "";
  let inQuotes = false;
  let quoteClosed = false;
  let fieldStarted = false;

  const pushRecord = () => {
    record.push(field);
    records.push(record);
    if (records.length > maxRows + 1) {
      throw new CsvError(
        `El archivo supera el límite de ${maxRows} filas.`,
        "too_many_rows",
      );
    }
    record = [];
    field = "";
    quoteClosed = false;
    fieldStarted = false;
  };

  let index = 0;
  while (index < text.length) {
    const char = text[index];

    if (inQuotes) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 2;
          continue;
        }
        inQuotes = false;
        quoteClosed = true;
        index += 1;
        continue;
      }
      field += char;
      index += 1;
      continue;
    }

    if (quoteClosed) {
      if (char === ",") {
        record.push(field);
        field = "";
        fieldStarted = false;
        quoteClosed = false;
        index += 1;
        continue;
      }
      if (char === "\r" || char === "\n") {
        if (char === "\r" && text[index + 1] === "\n") index += 1;
        pushRecord();
        index += 1;
        continue;
      }
      throw new CsvError(
        "El CSV tiene caracteres inesperados después de una comilla de cierre.",
        "malformed_row",
      );
    }

    if (char === '"') {
      if (fieldStarted || field.length > 0) {
        throw new CsvError(
          "El CSV tiene una comilla de apertura en mitad de un campo.",
          "malformed_row",
        );
      }
      inQuotes = true;
      fieldStarted = true;
      index += 1;
      continue;
    }

    if (char === ",") {
      record.push(field);
      field = "";
      fieldStarted = false;
      index += 1;
      continue;
    }

    if (char === "\r" || char === "\n") {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      pushRecord();
      index += 1;
      continue;
    }

    field += char;
    fieldStarted = true;
    index += 1;
  }

  if (inQuotes) {
    throw new CsvError(
      "El CSV tiene una comilla sin cerrar.",
      "unterminated_quote",
    );
  }

  if (field.length > 0 || fieldStarted || quoteClosed || record.length > 0) {
    pushRecord();
  }

  return records;
}

function isBlankRecord(record: readonly string[]): boolean {
  return record.length === 1 && record[0].trim() === "";
}

/**
 * Parsea un CSV estricto. La cabecera es el primer registro lógico; las filas
 * de datos se numeran empezando en 2. No se recorta ni normaliza el contenido
 * de las celdas (solo la cabecera se recorta para detectar duplicados).
 */
export function parseCsv(input: string, options: ParseCsvOptions = {}): ParsedCsv {
  if (typeof input !== "string") {
    throw new CsvError("El contenido CSV no es válido.", "empty_file");
  }
  const maxRows = options.maxRows ?? CSV_MAX_ROWS;
  const maxBytes = options.maxBytes ?? CSV_MAX_BYTES;
  if (!Number.isFinite(maxRows) || maxRows <= 0) {
    throw new CsvError("El límite de filas no es válido.", "too_many_rows");
  }
  if (Buffer.byteLength(input, "utf8") > maxBytes) {
    throw new CsvError(
      `El archivo supera el límite de ${Math.floor(maxBytes / (1024 * 1024))} MB.`,
      "too_large",
    );
  }

  const text = input.startsWith(CSV_UTF8_BOM) ? input.slice(1) : input;
  if (text.trim().length === 0) {
    throw new CsvError("El archivo CSV está vacío.", "empty_file");
  }

  const records = parseRecords(text, maxRows);
  while (records.length > 0 && isBlankRecord(records[records.length - 1])) {
    records.pop();
  }
  if (records.length === 0) {
    throw new CsvError("El archivo CSV está vacío.", "empty_file");
  }

  const rawHeaders = records[0];
  const seen = new Set<string>();
  const headers = rawHeaders.map((rawHeader) => {
    const header = rawHeader.trim();
    if (!header) {
      throw new CsvError(
        "El CSV tiene una cabecera vacía.",
        "empty_header",
      );
    }
    if (header.length > 200 || /[\u0000-\u001f\u007f]/.test(header)) {
      throw new CsvError(
        "El CSV tiene una cabecera no válida.",
        "invalid_header",
      );
    }
    const normalized = header.toLowerCase();
    if (seen.has(normalized)) {
      throw new CsvError(
        "El CSV tiene cabeceras duplicadas.",
        "duplicate_header",
      );
    }
    seen.add(normalized);
    return header;
  });

  const dataRecords = records.slice(1);
  if (dataRecords.length === 0) {
    throw new CsvError("El CSV no contiene filas de datos.", "empty_file");
  }

  const rows: ParsedCsvRow[] = dataRecords.map((cells, position) => ({
    rowNumber: position + 2,
    cells,
  }));

  return { headers, rows };
}

/**
 * Neutraliza celdas que Excel/Sheets podrían interpretar como fórmula.
 * Documentado: se prefija una comilla simple a valores que empiezan por
 * `=`, `+`, `-`, `@`, tabulador o retorno de carro, incluso precedidos de
 * espacios o saltos de línea (`\n`).
 */
export function neutralizeCsvFormula(value: string): string {
  if (!value) return value;
  if (/^[\t\r]/.test(value) || /^[ \t\r\n]*[=+\-@]/.test(value)) {
    return `'${value}`;
  }
  return value;
}

export interface SerializeCsvOptions {
  bom?: boolean;
  eol?: "\r\n" | "\n";
  neutralizeFormulas?: boolean;
}

export function escapeCsvCell(
  value: unknown,
  options: { neutralizeFormulas?: boolean } = {},
): string {
  let text = value === null || value === undefined ? "" : String(value);
  if (options.neutralizeFormulas ?? true) {
    text = neutralizeCsvFormula(text);
  }
  if (/[",\r\n]/.test(text) || /^\s|\s$/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/**
 * Serializa filas a CSV UTF-8 con BOM por defecto, comillas escapadas y
 * neutralización de fórmulas activada por defecto.
 */
export function serializeCsv(
  rows: ReadonlyArray<ReadonlyArray<unknown>>,
  options: SerializeCsvOptions = {},
): string {
  const eol = options.eol ?? "\r\n";
  const neutralizeFormulas = options.neutralizeFormulas ?? true;
  const body = rows
    .map((row) =>
      row
        .map((cell) => escapeCsvCell(cell, { neutralizeFormulas }))
        .join(","),
    )
    .join(eol);
  const bom = options.bom ?? true ? CSV_UTF8_BOM : "";
  return body.length > 0 ? `${bom}${body}${eol}` : bom;
}

/**
 * Sanea un nombre de archivo de descarga: sin rutas, control, comillas ni
 * caracteres problemáticos, con extensión .csv y longitud acotada.
 */
export function sanitizeCsvFilename(input: string | null | undefined): string {
  const raw = (input ?? "").trim();
  const base = raw.split(/[\\/]/).pop() ?? "";
  let cleaned = base
    .replace(/[\u0000-\u001f\u007f"]/g, "-")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "");
  if (!cleaned) cleaned = "exportacion";
  if (!/\.csv$/i.test(cleaned)) {
    cleaned = `${cleaned}.csv`;
  }
  if (cleaned.length > 80) {
    cleaned = `${cleaned.slice(0, 75).replace(/[.-]+$/g, "")}.csv`;
  }
  return cleaned;
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}
