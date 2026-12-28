import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
} from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";

import { prisma } from "../lib/prisma";
import { consumeRateLimit } from "../lib/rate-limit-store";
import {
  AUDIT_EVENT_TYPES,
  resolveAuditActor,
  writeAuditEvent,
} from "./audit";
import {
  createCustomerWithContacts,
  getPrimaryCustomerEmail,
  getPrimaryCustomerPhone,
} from "./customer-contacts";
import {
  CsvError,
  parseCsv,
  sanitizeCsvFilename,
  serializeCsv,
  type ParsedCsv,
} from "./csv";
import { hashIdempotencyRequest, IDEMPOTENCY_TTL_MS } from "./idempotency";
import { normalizePhone } from "./phone";
import { PermissionDeniedError, requireUserPermission } from "./rbac";

type DbClient = Prisma.TransactionClient | PrismaClient;

export const CUSTOMER_CSV_FIELDS = [
  "firstName",
  "lastName",
  "phone",
  "email",
  "active",
  "internalNotes",
] as const;

export type CustomerCsvField = (typeof CUSTOMER_CSV_FIELDS)[number];

export const CUSTOMER_CSV_REQUIRED_FIELDS = [
  "firstName",
  "lastName",
  "phone",
] as const satisfies readonly CustomerCsvField[];

export const CUSTOMER_CSV_MAX_ROWS = 1000;
export const CUSTOMER_CSV_MAX_BYTES = 2 * 1024 * 1024;
export const CUSTOMER_CSV_PREVIEW_TTL_MS = 30 * 60_000;
export const CUSTOMER_CSV_EXPORT_TTL_MS = 10 * 60_000;
export const CUSTOMER_CSV_EXPORT_MAX_ROWS = 1000;

const RATE_LIMIT_WINDOW_MS = 10 * 60_000;
const PREVIEW_RATE_LIMIT = 60;
const CONFIRM_RATE_LIMIT = 60;
const EXPORT_RATE_LIMIT = 30;

const MAX_NAME_LENGTH = 120;
const MAX_EMAIL_LENGTH = 254;
const MAX_NOTES_LENGTH = 4000;

const FIELD_BY_LOWER: ReadonlyMap<string, CustomerCsvField> = new Map(
  CUSTOMER_CSV_FIELDS.map((field) => [field.toLowerCase(), field]),
);

export type CustomerCsvImportMode = "atomic" | "partial";
export type CustomerCsvMapping = Partial<Record<CustomerCsvField, string>>;

/**
 * Columnas internas, de identidad/red o clínicas que nunca se aceptan en una
 * importación, aunque el archivo las deje sin mapear.
 */
const PROTECTED_HEADERS: ReadonlySet<string> = new Set([
  "id",
  "userid",
  "user_id",
  "user",
  "customerid",
  "customer_id",
  "identitystatus",
  "identity_status",
  "mergedintoid",
  "merged_into_id",
  "mergedat",
  "merged_at",
  "onlinebookingblocked",
  "online_booking_blocked",
  "onlinebookingblockeduntil",
  "online_booking_blocked_until",
  "onlinebookingblockreason",
  "online_booking_block_reason",
  "onlinebookingblockedat",
  "online_booking_blocked_at",
  "onlinebookingblockedbyid",
  "online_booking_blocked_by_id",
  "createdat",
  "created_at",
  "updatedat",
  "updated_at",
  "password",
  "role",
  "emailverified",
  "email_verified",
  "contacts",
  "contactos",
  "bookings",
  "reservas",
  "health",
  "healthnotes",
  "health_notes",
  "medical",
  "medicalnotes",
  "medical_notes",
  "clinical",
  "clinicalnotes",
  "clinical_notes",
  "allergies",
  "alergias",
  "diagnosis",
  "diagnostico",
  "customfields",
  "custom_fields",
  "campos_personalizados",
  "consents",
  "consentimientos",
  "preference",
  "preferences",
  "preferencias",
  "locale",
  "accountlinks",
  "anonymizations",
  "privacyrequests",
]);

const ERROR_MESSAGES: Record<string, string> = {
  column_count_mismatch: "El número de columnas no coincide con la cabecera.",
  missing_first_name: "Falta el nombre.",
  missing_last_name: "Faltan los apellidos.",
  invalid_phone: "El teléfono no es válido.",
  invalid_email: "El correo electrónico no es válido.",
  invalid_active: "El valor de activo no es válido.",
  field_too_long: "Algún campo supera la longitud permitida.",
  duplicate_in_file: "Coincide con una fila anterior del archivo.",
  duplicate_existing: "Coincide con un cliente existente.",
};

export class CustomerCsvError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = "CustomerCsvError";
  }
}

function mapCsvError(error: unknown): never {
  if (error instanceof CustomerCsvError) throw error;
  if (error instanceof CsvError) {
    throw new CustomerCsvError(error.message, error.code);
  }
  throw error;
}

function stagingSecret(): string {
  const configured = process.env.BETTER_AUTH_SECRET?.trim();
  if (configured) return configured;
  // Fail-closed en producción: nunca se firma/cifra PII con una clave conocida.
  if (
    process.env.NODE_ENV === "production" ||
    process.env.VERCEL_ENV === "production"
  ) {
    throw new CustomerCsvError(
      "Falta BETTER_AUTH_SECRET para firmar o cifrar los datos CSV.",
      "server_misconfigured",
    );
  }
  // Fallback solo documentado para desarrollo y pruebas locales.
  return "development-only";
}

function hmacHex(label: string, value: string): string {
  return createHmac("sha256", stagingSecret())
    .update(`${label}:${value}`, "utf8")
    .digest("hex");
}

/** HMAC-SHA256 del contenido original; evita verificar PII con hash plano. */
export function hashCustomerCsvFileContent(csvText: string): string {
  return hmacHex("customer-csv-file", csvText);
}

function requireNonEmptyString(value: unknown, message: string, code: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new CustomerCsvError(message, code);
  }
  return value;
}

async function enforceRateLimit(
  actorUserId: string,
  scope: string,
  limit: number,
): Promise<void> {
  const result = await consumeRateLimit(
    actorUserId,
    scope,
    limit,
    RATE_LIMIT_WINDOW_MS,
  );
  if (!result.allowed) {
    throw new CustomerCsvError(
      "Demasiadas solicitudes. Inténtalo de nuevo en unos minutos.",
      "rate_limited",
    );
  }
}

function assertActor(actorUserId: unknown): string {
  return requireNonEmptyString(
    actorUserId,
    "Usuario no válido.",
    "invalid_actor",
  );
}

async function requireImportColumnPermissions(
  db: DbClient,
  actorUserId: string,
  columns: readonly CustomerCsvField[],
): Promise<void> {
  await requireUserPermission(db, actorUserId, "customer.import");
  if (columns.includes("phone") || columns.includes("email")) {
    await requireUserPermission(db, actorUserId, "customer.edit_contact");
  }
  if (columns.includes("internalNotes")) {
    await requireUserPermission(db, actorUserId, "customer.edit_notes");
  }
}

// ---------------------------------------------------------------------------
// Mapeo y validación pura
// ---------------------------------------------------------------------------

export interface ResolvedCustomerCsvMapping {
  mapping: Required<Pick<CustomerCsvMapping, "firstName" | "lastName" | "phone">> &
    CustomerCsvMapping;
  columns: CustomerCsvField[];
}

export function resolveCustomerCsvMapping(
  headers: readonly string[],
  mapping?: CustomerCsvMapping | null,
): ResolvedCustomerCsvMapping {
  const headerByLower = new Map<string, string>();
  for (const header of headers) {
    const key = header.trim().toLowerCase();
    if (PROTECTED_HEADERS.has(key)) {
      throw new CustomerCsvError(
        "El CSV incluye una columna protegida que no se puede importar.",
        "protected_column",
      );
    }
    headerByLower.set(key, header.trim());
  }

  const resolved: CustomerCsvMapping = {};
  const usedHeaders = new Set<string>();

  if (mapping) {
    if (typeof mapping !== "object" || Array.isArray(mapping)) {
      throw new CustomerCsvError(
        "El mapeo de columnas no es válido.",
        "invalid_mapping",
      );
    }
    for (const [field, sourceHeader] of Object.entries(mapping)) {
      if (!(CUSTOMER_CSV_FIELDS as readonly string[]).includes(field)) {
        throw new CustomerCsvError(
          "El mapeo incluye un campo no permitido.",
          "invalid_mapping",
        );
      }
      if (sourceHeader === undefined || sourceHeader === null) continue;
      if (typeof sourceHeader !== "string" || sourceHeader.trim() === "") {
        throw new CustomerCsvError(
          "El mapeo incluye una columna vacía.",
          "invalid_mapping",
        );
      }
      const key = sourceHeader.trim().toLowerCase();
      const actual = headerByLower.get(key);
      if (!actual) {
        throw new CustomerCsvError(
          "El mapeo hace referencia a una columna que no existe en el CSV.",
          "unknown_column",
        );
      }
      if (usedHeaders.has(key)) {
        throw new CustomerCsvError(
          "El mapeo usa la misma columna para varios campos.",
          "invalid_mapping",
        );
      }
      usedHeaders.add(key);
      resolved[field as CustomerCsvField] = actual;
    }
    for (const header of headers) {
      const key = header.trim().toLowerCase();
      if (!usedHeaders.has(key)) {
        throw new CustomerCsvError(
          "El CSV contiene una columna sin mapear o no permitida.",
          "unknown_column",
        );
      }
    }
  } else {
    for (const header of headers) {
      const key = header.trim().toLowerCase();
      const field = FIELD_BY_LOWER.get(key);
      if (!field) {
        throw new CustomerCsvError(
          "El CSV contiene una columna no permitida. Usa un mapeo explícito o cabeceras estándar.",
          "unknown_column",
        );
      }
      resolved[field] = header.trim();
      usedHeaders.add(key);
    }
  }

  for (const required of CUSTOMER_CSV_REQUIRED_FIELDS) {
    if (!resolved[required]) {
      throw new CustomerCsvError(
        "Faltan columnas obligatorias: nombre, apellidos y teléfono.",
        "missing_required_column",
      );
    }
  }

  const columns = CUSTOMER_CSV_FIELDS.filter((field) => Boolean(resolved[field]));
  return {
    mapping: resolved as ResolvedCustomerCsvMapping["mapping"],
    columns,
  };
}

export interface CustomerCsvRowData {
  firstName: string;
  lastName: string;
  phone: string;
  email: string | null;
  active: boolean;
  internalNotes: string | null;
}

export interface NormalizedCustomerCsvRow {
  rowNumber: number;
  rowHash: string;
  status: "valid" | "error" | "duplicate";
  errorCodes: string[];
  errorMessage: string | null;
  duplicateOfCustomerId: string | null;
  data: CustomerCsvRowData | null;
}

export function hashCustomerCsvRowData(data: CustomerCsvRowData): string {
  return hmacHex(
    "customer-csv-row",
    JSON.stringify([
      data.firstName,
      data.lastName,
      data.phone,
      data.email,
      data.active,
      data.internalNotes,
    ]),
  );
}

function hashCustomerCsvRawCells(cells: readonly string[]): string {
  return hmacHex("customer-csv-row-raw", JSON.stringify(cells));
}

function errorMessageFor(codes: readonly string[]): string | null {
  if (codes.length === 0) return null;
  const messages = codes
    .map((code) => ERROR_MESSAGES[code] ?? "Fila no válida.")
    .filter((message, index, list) => list.indexOf(message) === index);
  return messages.join(" ").slice(0, 500);
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function parseActiveValue(raw: string | undefined): boolean | null {
  if (raw === undefined) return true;
  const value = raw.trim().toLowerCase();
  if (value === "") return true;
  if (["true", "1", "si", "sí", "yes"].includes(value)) return true;
  if (["false", "0", "no"].includes(value)) return false;
  return null;
}

export function parseCustomerCsvRows(
  parsed: ParsedCsv,
  mapping: CustomerCsvMapping,
): NormalizedCustomerCsvRow[] {
  const headerIndex = new Map<string, number>();
  parsed.headers.forEach((header, index) => {
    headerIndex.set(header.trim().toLowerCase(), index);
  });
  const indexFor = (field: CustomerCsvField): number | undefined => {
    const header = mapping[field];
    if (!header) return undefined;
    return headerIndex.get(header.trim().toLowerCase());
  };
  const fieldIndexes = Object.fromEntries(
    CUSTOMER_CSV_FIELDS.map((field) => [field, indexFor(field)]),
  ) as Record<CustomerCsvField, number | undefined>;

  return parsed.rows.map((row) => {
    if (row.cells.length !== parsed.headers.length) {
      const errorCodes = ["column_count_mismatch"];
      return {
        rowNumber: row.rowNumber,
        rowHash: hashCustomerCsvRawCells(row.cells),
        status: "error",
        errorCodes,
        errorMessage: errorMessageFor(errorCodes),
        duplicateOfCustomerId: null,
        data: null,
      };
    }

    const raw = (field: CustomerCsvField): string | undefined => {
      const index = fieldIndexes[field];
      return index === undefined ? undefined : row.cells[index];
    };

    const errorCodes: string[] = [];
    const firstName = (raw("firstName") ?? "").trim();
    const lastName = (raw("lastName") ?? "").trim();
    if (!firstName) errorCodes.push("missing_first_name");
    if (!lastName) errorCodes.push("missing_last_name");
    if (firstName.length > MAX_NAME_LENGTH || lastName.length > MAX_NAME_LENGTH) {
      errorCodes.push("field_too_long");
    }

    const phoneRaw = (raw("phone") ?? "").trim();
    const phone = normalizePhone(phoneRaw);
    if (!phone) errorCodes.push("invalid_phone");

    const emailRaw = (raw("email") ?? "").trim();
    let email: string | null = null;
    if (emailRaw) {
      email = emailRaw.toLowerCase();
      if (email.length > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(email)) {
        errorCodes.push("invalid_email");
      }
    }

    const active = parseActiveValue(raw("active"));
    if (active === null) errorCodes.push("invalid_active");

    const notesIndex = fieldIndexes.internalNotes;
    const notesRaw =
      notesIndex === undefined ? "" : row.cells[notesIndex].trim();
    if (notesRaw.length > MAX_NOTES_LENGTH) {
      errorCodes.push("field_too_long");
    }

    if (errorCodes.length > 0 || !phone || active === null) {
      const uniqueCodes = [...new Set(errorCodes)];
      return {
        rowNumber: row.rowNumber,
        rowHash: hashCustomerCsvRawCells(row.cells),
        status: "error",
        errorCodes: uniqueCodes,
        errorMessage: errorMessageFor(uniqueCodes),
        duplicateOfCustomerId: null,
        data: null,
      };
    }

    const data: CustomerCsvRowData = {
      firstName,
      lastName,
      phone,
      email,
      active,
      internalNotes: notesIndex === undefined ? null : notesRaw || null,
    };
    return {
      rowNumber: row.rowNumber,
      rowHash: hashCustomerCsvRowData(data),
      status: "valid",
      errorCodes: [],
      errorMessage: null,
      duplicateOfCustomerId: null,
      data,
    };
  });
}

/**
 * Marca filas válidas que repiten email o teléfono normalizado dentro del
 * archivo. La primera aparición se conserva como válida; las siguientes pasan
 * a duplicadas para revisión manual (nunca se fusionan automáticamente).
 */
export function markIntraFileDuplicates(
  rows: NormalizedCustomerCsvRow[],
): void {
  const emailSeen = new Map<string, number>();
  const phoneSeen = new Map<string, number>();

  for (const row of rows) {
    if (row.status !== "valid" || !row.data) continue;
    const conflicts: string[] = [];
    const email = row.data.email;
    const phone = row.data.phone;
    if (email && emailSeen.has(email)) {
      conflicts.push(`fila ${emailSeen.get(email)} (email)`);
    }
    if (phone && phoneSeen.has(phone)) {
      conflicts.push(`fila ${phoneSeen.get(phone)} (teléfono)`);
    }
    if (conflicts.length > 0) {
      row.status = "duplicate";
      row.errorCodes = ["duplicate_in_file"];
      row.errorMessage = `Coincide con una fila anterior del archivo: ${conflicts.join(", ")}.`.slice(
        0,
        500,
      );
      continue;
    }
    if (email) emailSeen.set(email, row.rowNumber);
    if (phone) phoneSeen.set(phone, row.rowNumber);
  }
}

// ---------------------------------------------------------------------------
// Duplicados contra la base de datos
// ---------------------------------------------------------------------------

interface DuplicateLookup {
  byEmail: Map<string, Set<string>>;
  byPhone: Map<string, Set<string>>;
}

async function findDuplicateLookup(
  db: DbClient,
  emails: readonly string[],
  phones: readonly string[],
): Promise<DuplicateLookup> {
  const lookup: DuplicateLookup = {
    byEmail: new Map(),
    byPhone: new Map(),
  };
  if (emails.length === 0 && phones.length === 0) return lookup;

  const add = (map: Map<string, Set<string>>, key: string, customerId: string) => {
    const existing = map.get(key) ?? new Set<string>();
    existing.add(customerId);
    map.set(key, existing);
  };

  const contactMatches = await db.customerContact.findMany({
    where: {
      customer: { mergedIntoId: null },
      OR: [
        ...(emails.length > 0
          ? [{ type: "email" as const, value: { in: [...emails] } }]
          : []),
        ...(phones.length > 0
          ? [{ type: "phone" as const, value: { in: [...phones] } }]
          : []),
      ],
    },
    select: { customerId: true, type: true, value: true },
  });
  for (const match of contactMatches) {
    if (match.type === "email") {
      add(lookup.byEmail, match.value.trim().toLowerCase(), match.customerId);
    } else if (match.type === "phone") {
      add(lookup.byPhone, match.value.trim(), match.customerId);
    }
  }

  return lookup;
}

async function applyDbDuplicates(
  db: DbClient,
  rows: NormalizedCustomerCsvRow[],
): Promise<void> {
  const validRows = rows.filter((row) => row.status === "valid" && row.data);
  if (validRows.length === 0) return;
  const emails = [
    ...new Set(
      validRows
        .map((row) => row.data?.email)
        .filter((value): value is string => Boolean(value)),
    ),
  ];
  const phones = [
    ...new Set(
      validRows
        .map((row) => row.data?.phone)
        .filter((value): value is string => Boolean(value)),
    ),
  ];
  const lookup = await findDuplicateLookup(db, emails, phones);
  for (const row of validRows) {
    if (!row.data) continue;
    const matches = new Set<string>();
    const reasons = new Set<string>();
    if (row.data.email) {
      for (const id of lookup.byEmail.get(row.data.email) ?? []) {
        matches.add(id);
        reasons.add("email");
      }
    }
    for (const id of lookup.byPhone.get(row.data.phone) ?? []) {
      matches.add(id);
      reasons.add("phone");
    }
    if (matches.size === 0) continue;
    const sorted = [...matches].sort();
    row.status = "duplicate";
    row.errorCodes = ["duplicate_existing"];
    row.errorMessage =
      reasons.size === 2
        ? "Coincide con un cliente existente por email y teléfono."
        : reasons.has("email")
          ? "Coincide con un cliente existente por email."
          : "Coincide con un cliente existente por teléfono.";
    row.duplicateOfCustomerId = sorted[0] ?? null;
  }
}

// ---------------------------------------------------------------------------
// Cifrado de filas en staging (sin PII en claro en el reporte)
// ---------------------------------------------------------------------------

interface StagedCustomerCsvRow {
  rowNumber: number;
  rowHash: string;
  firstName: string;
  lastName: string;
  phone: string;
  email: string | null;
  active: boolean;
  internalNotes: string | null;
}

function serializeStagedRows(rows: readonly StagedCustomerCsvRow[]): string {
  return JSON.stringify(
    rows.map((row) => ({
      rowNumber: row.rowNumber,
      rowHash: row.rowHash,
      firstName: row.firstName,
      lastName: row.lastName,
      phone: row.phone,
      email: row.email,
      active: row.active,
      internalNotes: row.internalNotes,
    })),
  );
}

function encryptStagedPayload(plainText: string): string {
  const key = createHash("sha256")
    .update(`${stagingSecret()}:customer-csv-staging-key`)
    .digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(plainText, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64")}:${tag.toString("base64")}:${ciphertext.toString("base64")}`;
}

function decryptStagedPayload(payload: string): StagedCustomerCsvRow[] {
  if (!payload.startsWith("v1:")) {
    throw new CustomerCsvError(
      "Los datos de la vista previa no son válidos. Vuelve a previsualizar el archivo.",
      "integrity_error",
    );
  }
  const parts = payload.split(":");
  if (parts.length !== 4) {
    throw new CustomerCsvError(
      "Los datos de la vista previa no son válidos. Vuelve a previsualizar el archivo.",
      "integrity_error",
    );
  }
  try {
    const key = createHash("sha256")
      .update(`${stagingSecret()}:customer-csv-staging-key`)
      .digest();
    const iv = Buffer.from(parts[1], "base64");
    const tag = Buffer.from(parts[2], "base64");
    const ciphertext = Buffer.from(parts[3], "base64");
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]).toString("utf8");
    const parsed = JSON.parse(plain) as unknown;
    if (!Array.isArray(parsed)) throw new Error("invalid");
    return parsed.map((entry) => {
      const item = entry as Record<string, unknown>;
      return {
        rowNumber: Number(item.rowNumber),
        rowHash: String(item.rowHash),
        firstName: String(item.firstName),
        lastName: String(item.lastName),
        phone: String(item.phone),
        email: typeof item.email === "string" ? item.email : null,
        active: Boolean(item.active),
        internalNotes:
          typeof item.internalNotes === "string" ? item.internalNotes : null,
      };
    });
  } catch (error) {
    if (error instanceof CustomerCsvError) throw error;
    throw new CustomerCsvError(
      "Los datos de la vista previa no se pueden descifrar. Vuelve a previsualizar el archivo.",
      "integrity_error",
    );
  }
}

// ---------------------------------------------------------------------------
// DTOs públicos (sin PII)
// ---------------------------------------------------------------------------

export interface CustomerCsvRowSummary {
  rowNumber: number;
  status: string;
  errorCodes: string[];
  errorMessage: string | null;
  duplicateOfCustomerId: string | null;
  customerId: string | null;
}

export interface CustomerCsvSummaryCounts {
  total: number;
  imported?: number;
  valid?: number;
  error: number;
  duplicate: number;
  duplicateInFile: number;
  duplicateExisting: number;
  skipped?: number;
  statusCounts: Record<string, number>;
}

export interface CustomerCsvPreviewResult {
  jobId: string;
  status: string;
  filename: string;
  fileHash: string;
  rowCount: number;
  mode: CustomerCsvImportMode;
  mapping: CustomerCsvMapping;
  columns: CustomerCsvField[];
  summary: CustomerCsvSummaryCounts;
  expiresAt: Date;
  rows: CustomerCsvRowSummary[];
}

export interface CustomerCsvImportResult {
  jobId: string;
  status: string;
  mode: CustomerCsvImportMode;
  rowCount: number;
  importedCount: number;
  errorCount: number;
  duplicateCount: number;
  skippedCount: number;
  statusCounts: Record<string, number>;
  expiresAt: Date | null;
  completedAt: Date | null;
  rows: CustomerCsvRowSummary[];
  idempotent: boolean;
}

function parseStoredMapping(value: unknown): {
  mapping: CustomerCsvMapping;
  columns: CustomerCsvField[];
} {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new CustomerCsvError(
      "El mapeo almacenado del lote no es válido.",
      "integrity_error",
    );
  }
  const mapping: CustomerCsvMapping = {};
  for (const [key, header] of Object.entries(value as Record<string, unknown>)) {
    if (!(CUSTOMER_CSV_FIELDS as readonly string[]).includes(key)) continue;
    if (typeof header !== "string" || !header.trim()) continue;
    mapping[key as CustomerCsvField] = header.trim();
  }
  for (const required of CUSTOMER_CSV_REQUIRED_FIELDS) {
    if (!mapping[required]) {
      throw new CustomerCsvError(
        "El mapeo almacenado del lote está incompleto.",
        "integrity_error",
      );
    }
  }
  return {
    mapping,
    columns: CUSTOMER_CSV_FIELDS.filter((field) => Boolean(mapping[field])),
  };
}

function summaryForDto(value: unknown): CustomerCsvSummaryCounts {
  const raw =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const statusCountsRaw =
    raw.statusCounts &&
    typeof raw.statusCounts === "object" &&
    !Array.isArray(raw.statusCounts)
      ? (raw.statusCounts as Record<string, unknown>)
      : {};
  const statusCounts: Record<string, number> = {};
  for (const [key, count] of Object.entries(statusCountsRaw)) {
    if (typeof count === "number" && Number.isFinite(count)) {
      statusCounts[key] = count;
    }
  }
  const numberOr = (key: string, fallback = 0) =>
    typeof raw[key] === "number" && Number.isFinite(raw[key])
      ? (raw[key] as number)
      : fallback;
  const summary: CustomerCsvSummaryCounts = {
    total: numberOr("total"),
    error: numberOr("error"),
    duplicate: numberOr("duplicate"),
    duplicateInFile: numberOr("duplicateInFile"),
    duplicateExisting: numberOr("duplicateExisting"),
    statusCounts,
  };
  if (typeof raw.imported === "number") summary.imported = raw.imported;
  if (typeof raw.valid === "number") summary.valid = raw.valid;
  if (typeof raw.skipped === "number") summary.skipped = raw.skipped;
  return summary;
}

function rowSummary(row: {
  rowNumber: number;
  status: string;
  errorCodes: unknown;
  errorMessage: string | null;
  duplicateOfCustomerId: string | null;
  customerId: string | null;
}): CustomerCsvRowSummary {
  return {
    rowNumber: row.rowNumber,
    status: row.status,
    errorCodes: Array.isArray(row.errorCodes)
      ? row.errorCodes.filter((code): code is string => typeof code === "string")
      : [],
    errorMessage: row.errorMessage,
    duplicateOfCustomerId: row.duplicateOfCustomerId,
    customerId: row.customerId,
  };
}

/**
 * Cancela previews caducados y elimina el payload cifrado de staging. Mantiene
 * el job (estado `expired`) y las filas sanitizadas (solo códigos/hashes) para
 * trazabilidad sin conservar PII recuperable.
 */
export async function cleanupExpiredCsvImports(
  input: { now?: Date } = {},
): Promise<{ expired: number }> {
  const now = input.now ?? new Date();
  const jobs = await prisma.csvImportJob.findMany({
    where: {
      status: "preview",
      expiresAt: { lte: now },
    },
    select: { id: true, summary: true },
  });
  let expired = 0;
  for (const job of jobs) {
    const base = summaryForDto(job.summary);
    const raw =
      job.summary && typeof job.summary === "object" && !Array.isArray(job.summary)
        ? (job.summary as Record<string, unknown>)
        : {};
    const cleared = {
      total: base.total,
      error: base.error,
      duplicate: base.duplicate,
      duplicateInFile: base.duplicateInFile,
      duplicateExisting: base.duplicateExisting,
      skipped: base.error + base.duplicate,
      status: "expired",
      ...(typeof raw.fileHash === "string" ? { fileHash: raw.fileHash } : {}),
      ...(typeof raw.mode === "string" ? { mode: raw.mode } : {}),
    };
    const updated = await prisma.csvImportJob.updateMany({
      where: { id: job.id, status: "preview" },
      data: {
        status: "expired",
        summary: cleared as unknown as Prisma.InputJsonValue,
      },
    });
    expired += updated.count;
  }
  return { expired };
}

// ---------------------------------------------------------------------------
// Caso de uso: preview
// ---------------------------------------------------------------------------

export async function previewCustomerCsv(input: {
  actorUserId: string;
  csvText: string;
  filename: string;
  mapping?: CustomerCsvMapping | null;
  mode?: CustomerCsvImportMode;
  now?: Date;
}): Promise<CustomerCsvPreviewResult> {
  const actorUserId = assertActor(input.actorUserId);
  const now = input.now ?? new Date();
  const mode: CustomerCsvImportMode = input.mode ?? "partial";
  if (mode !== "atomic" && mode !== "partial") {
    throw new CustomerCsvError("Modo de importación no válido.", "invalid_mode");
  }
  if (typeof input.csvText !== "string") {
    throw new CustomerCsvError("El contenido CSV no es válido.", "empty_file");
  }
  const filename = sanitizeCsvFilename(
    requireNonEmptyString(input.filename, "Indica un nombre de archivo.", "invalid_filename"),
  );

  await requireUserPermission(prisma, actorUserId, "customer.import");
  await enforceRateLimit(actorUserId, "customer-csv-preview", PREVIEW_RATE_LIMIT);
  await cleanupExpiredCsvImports({ now });

  let parsed: ParsedCsv;
  try {
    parsed = parseCsv(input.csvText, {
      maxRows: CUSTOMER_CSV_MAX_ROWS,
      maxBytes: CUSTOMER_CSV_MAX_BYTES,
    });
  } catch (error) {
    mapCsvError(error);
  }

  const resolved = resolveCustomerCsvMapping(parsed.headers, input.mapping);
  await requireImportColumnPermissions(prisma, actorUserId, resolved.columns);

  const rows = parseCustomerCsvRows(parsed, resolved.mapping);
  markIntraFileDuplicates(rows);

  const fileHash = hashCustomerCsvFileContent(input.csvText);
  const fileSize = Buffer.byteLength(input.csvText, "utf8");

  const created = await prisma.$transaction(async (tx) => {
    await applyDbDuplicates(tx, rows);

    const duplicateInFile = rows.filter((row) =>
      row.errorCodes.includes("duplicate_in_file"),
    ).length;
    const duplicateExisting = rows.filter((row) =>
      row.errorCodes.includes("duplicate_existing"),
    ).length;
    const error = rows.filter((row) => row.status === "error").length;
    const validRows = rows.filter((row) => row.status === "valid" && row.data);
    const valid = validRows.length;
    const duplicate = duplicateInFile + duplicateExisting;

    const stagedRows: StagedCustomerCsvRow[] = validRows.map((row) => ({
      rowNumber: row.rowNumber,
      rowHash: row.rowHash,
      firstName: row.data!.firstName,
      lastName: row.data!.lastName,
      phone: row.data!.phone,
      email: row.data!.email,
      active: row.data!.active,
      internalNotes: row.data!.internalNotes,
    }));
    const stagedPlain = serializeStagedRows(stagedRows);
    const stagedHash = hmacHex("customer-csv-staged", stagedPlain);
    const stagedPayload = encryptStagedPayload(stagedPlain);

    const summary = {
      total: rows.length,
      valid,
      error,
      duplicate,
      duplicateInFile,
      duplicateExisting,
      statusCounts: { valid, error, duplicate },
      columns: resolved.columns,
      fileHash,
      staged: { payload: stagedPayload, hash: stagedHash },
    };

    const job = await tx.csvImportJob.create({
      data: {
        actorUserId,
        kind: "customer",
        filename,
        fileHash,
        fileSize,
        rowCount: rows.length,
        mode,
        status: "preview",
        mapping: resolved.mapping as unknown as Prisma.InputJsonValue,
        summary: summary as unknown as Prisma.InputJsonValue,
        expiresAt: new Date(now.getTime() + CUSTOMER_CSV_PREVIEW_TTL_MS),
      },
      select: {
        id: true,
        status: true,
        filename: true,
        fileHash: true,
        rowCount: true,
        mode: true,
        expiresAt: true,
      },
    });

    if (rows.length > 0) {
      await tx.csvImportRow.createMany({
        data: rows.map((row) => ({
          jobId: job.id,
          rowNumber: row.rowNumber,
          rowHash: row.rowHash,
          status: row.status,
          errorCodes: row.errorCodes as Prisma.InputJsonValue,
          errorMessage: row.errorMessage,
          duplicateOfCustomerId: row.duplicateOfCustomerId,
          customerId: null,
        })),
      });
    }

    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.customerCsvPreviewed,
      entityType: "CsvImportJob",
      entityId: job.id,
      actor: await resolveAuditActor(tx, {
        actorUserId,
        channel: "panel",
      }),
      reason: "Vista previa de importación CSV de clientes",
      newValues: {
        mode,
        status: "preview",
        fileHash,
        rowCount: rows.length,
        rowsProcessed: rows.length,
        validCount: valid,
        errorCount: error,
        duplicateCount: duplicate,
        duplicateInFile,
        duplicateExisting,
        skippedCount: duplicate,
        expiresAt: job.expiresAt?.toISOString() ?? null,
      },
      customerVisible: false,
      createdAt: now,
    });

    return {
      job,
      summary: {
        total: rows.length,
        valid,
        error,
        duplicate,
        duplicateInFile,
        duplicateExisting,
        statusCounts: { valid, error, duplicate },
      } satisfies CustomerCsvSummaryCounts,
      rows: rows.map((row) => ({
        rowNumber: row.rowNumber,
        status: row.status,
        errorCodes: row.errorCodes,
        errorMessage: row.errorMessage,
        duplicateOfCustomerId: row.duplicateOfCustomerId,
        customerId: null,
      })),
    };
  });

  return {
    jobId: created.job.id,
    status: created.job.status,
    filename: created.job.filename,
    fileHash: created.job.fileHash,
    rowCount: created.job.rowCount,
    mode: created.job.mode as CustomerCsvImportMode,
    mapping: resolved.mapping,
    columns: resolved.columns,
    summary: created.summary,
    expiresAt: created.job.expiresAt ?? new Date(now.getTime() + CUSTOMER_CSV_PREVIEW_TTL_MS),
    rows: created.rows,
  };
}

// ---------------------------------------------------------------------------
// Caso de uso: confirmación de importación
// ---------------------------------------------------------------------------

class AtomicImportRollbackError extends CustomerCsvError {}

async function fetchRowSummaries(
  db: DbClient,
  jobId: string,
): Promise<CustomerCsvRowSummary[]> {
  const rows = await db.csvImportRow.findMany({
    where: { jobId },
    orderBy: { rowNumber: "asc" },
    select: {
      rowNumber: true,
      status: true,
      errorCodes: true,
      errorMessage: true,
      duplicateOfCustomerId: true,
      customerId: true,
    },
  });
  return rows.map(rowSummary);
}

async function markAtomicFailure(jobId: string, code: string, now: Date) {
  try {
    const job = await prisma.csvImportJob.findUnique({
      where: { id: jobId },
      select: { id: true, status: true, summary: true, fileHash: true, rowCount: true, actorUserId: true, mode: true },
    });
    if (!job || job.status !== "preview") return;
    const base = summaryForDto(job.summary);
    const summary = {
      total: base.total,
      error: base.error,
      duplicate: base.duplicate,
      duplicateInFile: base.duplicateInFile,
      duplicateExisting: base.duplicateExisting,
      imported: 0,
      skipped: base.total,
      statusCounts: { imported: 0, error: base.error, duplicate: base.duplicate },
      fileHash: job.fileHash,
      failureCode: code,
    };
    await prisma.csvImportJob.update({
      where: { id: job.id },
      data: {
        status: "failed",
        completedAt: now,
        summary: summary as unknown as Prisma.InputJsonValue,
      },
    });
    await writeAuditEvent(prisma, {
      eventType: AUDIT_EVENT_TYPES.customerCsvImported,
      entityType: "CsvImportJob",
      entityId: job.id,
      actor: await resolveAuditActor(prisma, {
        actorUserId: job.actorUserId,
        channel: "panel",
      }),
      reason: "Importación CSV atómica abortada y revertida",
      newValues: {
        mode: job.mode,
        status: "failed",
        fileHash: job.fileHash,
        rowCount: job.rowCount,
        rowsProcessed: job.rowCount,
        importedCount: 0,
        skippedCount: job.rowCount,
        errorCount: 1,
        duplicateCount: base.duplicate,
      },
      customerVisible: false,
      createdAt: now,
    });
  } catch (error) {
    console.error("No se pudo marcar el lote CSV como fallido", {
      jobId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

export async function confirmCustomerCsvImport(input: {
  actorUserId: string;
  jobId: string;
  mode: CustomerCsvImportMode;
  idempotencyKey?: string | null;
  now?: Date;
}): Promise<CustomerCsvImportResult> {
  const actorUserId = assertActor(input.actorUserId);
  const jobId = requireNonEmptyString(
    input.jobId,
    "Lote de importación no válido.",
    "invalid_job",
  );
  const now = input.now ?? new Date();
  if (input.mode !== "atomic" && input.mode !== "partial") {
    throw new CustomerCsvError("Modo de importación no válido.", "invalid_mode");
  }
  const idempotencyKey =
    typeof input.idempotencyKey === "string" && input.idempotencyKey.trim()
      ? input.idempotencyKey.trim().slice(0, 200)
      : null;

  await requireUserPermission(prisma, actorUserId, "customer.import");
  await enforceRateLimit(actorUserId, "customer-csv-confirm", CONFIRM_RATE_LIMIT);
  await cleanupExpiredCsvImports({ now });

  try {
    return await prisma.$transaction(
      async (tx) => {
        // Serializa todas las confirmaciones CSV para evitar que dos lotes
        // concurrentes creen el mismo contacto duplicado.
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('customer-csv-import'))::text AS locked`;
        const locked = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "CsvImportJob" WHERE "id" = ${jobId} FOR UPDATE
        `;
        if (locked.length === 0) {
          throw new CustomerCsvError(
            "Lote de importación no encontrado.",
            "not_found",
          );
        }
        const job = await tx.csvImportJob.findUnique({
          where: { id: jobId },
          select: {
            id: true,
            actorUserId: true,
            kind: true,
            filename: true,
            fileHash: true,
            fileSize: true,
            rowCount: true,
            mode: true,
            status: true,
            mapping: true,
            summary: true,
            idempotencyKey: true,
            expiresAt: true,
            confirmedAt: true,
            completedAt: true,
          },
        });
        if (!job || job.actorUserId !== actorUserId || job.kind !== "customer") {
          throw new CustomerCsvError(
            "Lote de importación no encontrado.",
            "not_found",
          );
        }

        const { columns } = parseStoredMapping(job.mapping);
        await requireImportColumnPermissions(tx, actorUserId, columns);
        const hasNotesColumn = columns.includes("internalNotes");

        if (job.mode !== input.mode) {
          throw new CustomerCsvError(
            "El modo de importación no coincide con el de la vista previa. Vuelve a previsualizar o usa el mismo modo.",
            "mode_conflict",
          );
        }

        const effectiveIdempotencyKey = idempotencyKey ?? `job:${job.id}`;
        const requestHash = hashIdempotencyRequest({
          jobId: job.id,
          actorUserId,
          mode: input.mode,
          fileHash: job.fileHash,
        });
        const existingIdempotency = await tx.idempotencyRecord.findUnique({
          where: {
            scope_key: {
              scope: "customer.csv_import",
              key: effectiveIdempotencyKey,
            },
          },
          select: { requestHash: true, resultJson: true },
        });
        if (existingIdempotency) {
          if (existingIdempotency.requestHash !== requestHash) {
            throw new CustomerCsvError(
              "La clave de idempotencia ya se usó con otra solicitud.",
              "idempotency_conflict",
            );
          }
          const rows = await fetchRowSummaries(tx, job.id);
          const stored =
            existingIdempotency.resultJson &&
            typeof existingIdempotency.resultJson === "object" &&
            !Array.isArray(existingIdempotency.resultJson)
              ? (existingIdempotency.resultJson as Record<string, unknown>)
              : {};
          const importedCount =
            typeof stored.importedCount === "number" ? stored.importedCount : 0;
          const errorCount =
            typeof stored.errorCount === "number" ? stored.errorCount : 0;
          const duplicateCount =
            typeof stored.duplicateCount === "number" ? stored.duplicateCount : 0;
          const skippedCount =
            typeof stored.skippedCount === "number" ? stored.skippedCount : 0;
          return {
            jobId: job.id,
            status: typeof stored.status === "string" ? stored.status : "completed",
            mode:
              stored.mode === "atomic" || stored.mode === "partial"
                ? stored.mode
                : input.mode,
            rowCount: job.rowCount,
            importedCount,
            errorCount,
            duplicateCount,
            skippedCount,
            statusCounts: {
              imported: importedCount,
              error: errorCount,
              duplicate: duplicateCount,
            },
            expiresAt: job.expiresAt,
            completedAt: job.completedAt,
            rows,
            idempotent: true,
          } satisfies CustomerCsvImportResult;
        }

        if (job.status === "completed") {
          const rows = await fetchRowSummaries(tx, job.id);
          const summary = summaryForDto(job.summary);
          const importedCount = summary.imported ?? 0;
          const skippedCount = summary.skipped ?? summary.error + summary.duplicate;
          return {
            jobId: job.id,
            status: "completed",
            mode: job.mode as CustomerCsvImportMode,
            rowCount: job.rowCount,
            importedCount,
            errorCount: summary.error,
            duplicateCount: summary.duplicate,
            skippedCount,
            statusCounts: {
              imported: importedCount,
              error: summary.error,
              duplicate: summary.duplicate,
            },
            expiresAt: job.expiresAt,
            completedAt: job.completedAt,
            rows,
            idempotent: true,
          } satisfies CustomerCsvImportResult;
        }

        if (
          job.status === "expired" ||
          (job.expiresAt && job.expiresAt.getTime() <= now.getTime())
        ) {
          throw new CustomerCsvError(
            "La vista previa ha caducado. Vuelve a previsualizar el archivo.",
            "expired",
          );
        }
        if (job.status !== "preview") {
          throw new CustomerCsvError(
            "El lote de importación no está pendiente de confirmar.",
            "invalid_status",
          );
        }
        if (idempotencyKey) {
          const otherJob = await tx.csvImportJob.findFirst({
            where: {
              idempotencyKey,
              NOT: { id: job.id },
            },
            select: { id: true },
          });
          if (otherJob) {
            throw new CustomerCsvError(
              "La clave de idempotencia ya está en uso por otro lote.",
              "idempotency_conflict",
            );
          }
        }

        if (!/^[0-9a-f]{64}$/.test(job.fileHash)) {
          throw new CustomerCsvError(
            "El hash del archivo no es válido.",
            "integrity_error",
          );
        }

        const rawSummary =
          job.summary &&
          typeof job.summary === "object" &&
          !Array.isArray(job.summary)
            ? (job.summary as Record<string, unknown>)
            : {};
        if (
          typeof rawSummary.fileHash === "string" &&
          rawSummary.fileHash !== job.fileHash
        ) {
          throw new CustomerCsvError(
            "El hash almacenado no coincide con el lote.",
            "integrity_error",
          );
        }
        const staged =
          rawSummary.staged &&
          typeof rawSummary.staged === "object" &&
          !Array.isArray(rawSummary.staged)
            ? (rawSummary.staged as Record<string, unknown>)
            : null;
        if (
          !staged ||
          typeof staged.payload !== "string" ||
          typeof staged.hash !== "string"
        ) {
          throw new CustomerCsvError(
            "La vista previa no tiene datos pendientes de importar.",
            "integrity_error",
          );
        }
        const stagedRows = decryptStagedPayload(staged.payload);
        if (
          hmacHex("customer-csv-staged", serializeStagedRows(stagedRows)) !==
          staged.hash
        ) {
          throw new CustomerCsvError(
            "La integridad de los datos de vista previa no se pudo verificar.",
            "integrity_error",
          );
        }

        const storedRows = await tx.csvImportRow.findMany({
          where: { jobId: job.id },
          orderBy: { rowNumber: "asc" },
        });
        const storedByNumber = new Map(
          storedRows.map((row) => [row.rowNumber, row]),
        );
        for (const stagedRow of stagedRows) {
          const storedRow = storedByNumber.get(stagedRow.rowNumber);
          if (!storedRow) {
            throw new CustomerCsvError(
              "Una fila de la vista previa ya no existe.",
              "integrity_error",
            );
          }
          const recomputed = hashCustomerCsvRowData({
            firstName: stagedRow.firstName,
            lastName: stagedRow.lastName,
            phone: stagedRow.phone,
            email: stagedRow.email,
            active: stagedRow.active,
            internalNotes: stagedRow.internalNotes,
          });
          if (
            recomputed !== stagedRow.rowHash ||
            storedRow.rowHash !== stagedRow.rowHash
          ) {
            throw new CustomerCsvError(
              "La integridad de una fila no se pudo verificar. Vuelve a previsualizar.",
              "integrity_error",
            );
          }
        }
        if (stagedRows.length !== (rawSummary.valid ?? stagedRows.length)) {
          throw new CustomerCsvError(
            "El número de filas válidas no coincide con la vista previa.",
            "integrity_error",
          );
        }

        // Revalidación de duplicados contra la base de datos en el momento de confirmar.
        const recheckRows: NormalizedCustomerCsvRow[] = stagedRows.map((row) => ({
          rowNumber: row.rowNumber,
          rowHash: row.rowHash,
          status: "valid",
          errorCodes: [],
          errorMessage: null,
          duplicateOfCustomerId: null,
          data: {
            firstName: row.firstName,
            lastName: row.lastName,
            phone: row.phone,
            email: row.email,
            active: row.active,
            internalNotes: row.internalNotes,
          },
        }));
        await applyDbDuplicates(tx, recheckRows);
        const newDuplicates = recheckRows.filter(
          (row) => row.status === "duplicate",
        );

        if (newDuplicates.length > 0 && input.mode === "atomic") {
          throw new AtomicImportRollbackError(
            "Hay filas que ahora coinciden con clientes existentes. La importación atómica se revirtió.",
            "duplicate_existing",
          );
        }

        const actor = await resolveAuditActor(tx, {
          actorUserId,
          channel: "panel",
        });
        let importedCount = 0;

        const duplicateRowNumbers = new Set(
          newDuplicates.map((duplicate) => duplicate.rowNumber),
        );
        for (const duplicate of newDuplicates) {
          const storedRow = storedByNumber.get(duplicate.rowNumber);
          if (!storedRow) continue;
          await tx.csvImportRow.update({
            where: {
              jobId_rowNumber: { jobId: job.id, rowNumber: duplicate.rowNumber },
            },
            data: {
              status: "duplicate",
              errorCodes: ["duplicate_existing"] as Prisma.InputJsonValue,
              errorMessage: duplicate.errorMessage,
              duplicateOfCustomerId: duplicate.duplicateOfCustomerId,
            },
          });
        }

        for (const row of stagedRows) {
          if (row.rowNumber <= 0) continue;
          if (duplicateRowNumbers.has(row.rowNumber)) continue;
          const storedRow = storedByNumber.get(row.rowNumber);
          if (!storedRow) continue;
          if (storedRow.status === "imported" && storedRow.customerId) {
            // Idempotencia por fila: nunca se crea dos veces el mismo cliente.
            continue;
          }
          if (storedRow.status === "duplicate") continue;

          try {
            const created = await createCustomerWithContacts(tx, {
              firstName: row.firstName,
              lastName: row.lastName,
              phone: row.phone,
              email: row.email,
              ...(hasNotesColumn ? { internalNotes: row.internalNotes } : {}),
              actor,
            });
            if (!row.active) {
              await tx.customer.update({
                where: { id: created.id },
                data: { active: false },
              });
              await writeAuditEvent(tx, {
                eventType: AUDIT_EVENT_TYPES.customerUpdated,
                entityType: "Customer",
                entityId: created.id,
                actor,
                reason: "Cliente importado como inactivo desde CSV",
                oldValues: { active: true },
                newValues: { active: false, changedFields: ["active"] },
                customerVisible: false,
                createdAt: now,
              });
            }
            await tx.csvImportRow.update({
              where: {
                jobId_rowNumber: { jobId: job.id, rowNumber: row.rowNumber },
              },
              data: {
                status: "imported",
                customerId: created.id,
                errorCodes: [] as Prisma.InputJsonValue,
                errorMessage: null,
                duplicateOfCustomerId: null,
              },
            });
            importedCount += 1;
          } catch (error) {
            if (input.mode === "atomic") {
              throw new AtomicImportRollbackError(
                "No se pudo importar una fila válida. La importación atómica se revirtió.",
                "import_failed",
              );
            }
            throw error;
          }
        }

        const finalRows = await fetchRowSummaries(tx, job.id);
        const errorCount = finalRows.filter((row) => row.status === "error").length;
        const duplicateCount = finalRows.filter(
          (row) => row.status === "duplicate",
        ).length;
        const duplicateInFile = finalRows.filter((row) =>
          row.errorCodes.includes("duplicate_in_file"),
        ).length;
        const duplicateExisting = finalRows.filter((row) =>
          row.errorCodes.includes("duplicate_existing"),
        ).length;
        const skippedCount = errorCount + duplicateCount;
        const statusCounts = {
          imported: importedCount,
          error: errorCount,
          duplicate: duplicateCount,
        };
        const finalSummary = {
          total: job.rowCount,
          imported: importedCount,
          error: errorCount,
          duplicate: duplicateCount,
          duplicateInFile,
          duplicateExisting,
          skipped: skippedCount,
          statusCounts,
          columns,
          fileHash: job.fileHash,
          mode: input.mode,
        };

        const completedAt = now;
        await tx.csvImportJob.update({
          where: { id: job.id },
          data: {
            status: "completed",
            confirmedAt: job.confirmedAt ?? now,
            completedAt,
            mode: input.mode,
            summary: finalSummary as unknown as Prisma.InputJsonValue,
            ...(idempotencyKey ? { idempotencyKey } : {}),
          },
        });

        const resultJson = {
          jobId: job.id,
          status: "completed",
          mode: input.mode,
          importedCount,
          errorCount,
          duplicateCount,
          skippedCount,
          statusCounts,
          fileHash: job.fileHash,
          rowCount: job.rowCount,
        };
        await tx.idempotencyRecord.upsert({
          where: {
            scope_key: {
              scope: "customer.csv_import",
              key: effectiveIdempotencyKey,
            },
          },
          create: {
            scope: "customer.csv_import",
            key: effectiveIdempotencyKey,
            actorKey: actorUserId,
            requestHash,
            resultJson: resultJson as unknown as Prisma.InputJsonValue,
            expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS),
          },
          update: {
            requestHash,
            resultJson: resultJson as unknown as Prisma.InputJsonValue,
            expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS),
          },
        });

        await writeAuditEvent(tx, {
          eventType: AUDIT_EVENT_TYPES.customerCsvImported,
          entityType: "CsvImportJob",
          entityId: job.id,
          actor,
          reason: "Importación CSV de clientes confirmada",
          newValues: {
            mode: input.mode,
            status: "completed",
            fileHash: job.fileHash,
            rowCount: job.rowCount,
            rowsProcessed: job.rowCount,
            importedCount,
            skippedCount,
            errorCount,
            duplicateCount,
            duplicateInFile,
            duplicateExisting,
          },
          customerVisible: false,
          createdAt: now,
        });

        return {
          jobId: job.id,
          status: "completed",
          mode: input.mode,
          rowCount: job.rowCount,
          importedCount,
          errorCount,
          duplicateCount,
          skippedCount,
          statusCounts,
          expiresAt: job.expiresAt,
          completedAt,
          rows: finalRows,
          idempotent: false,
        } satisfies CustomerCsvImportResult;
      },
      { timeout: 120_000, maxWait: 10_000 },
    );
  } catch (error) {
    if (error instanceof AtomicImportRollbackError) {
      await markAtomicFailure(jobId, error.code, now);
      throw new CustomerCsvError(error.message, error.code);
    }
    if (error instanceof CustomerCsvError) throw error;
    if (error instanceof CsvError) mapCsvError(error);
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Exportación segura con token temporal de un solo uso
// ---------------------------------------------------------------------------

export type CustomerCsvExportColumn = CustomerCsvField;

export interface CustomerCsvExportFilters {
  active?: boolean;
  hasEmail?: boolean;
  createdFrom?: string;
  createdTo?: string;
}

export interface CreateCustomerCsvExportResult {
  exportTokenId: string;
  url: string;
  expiresAt: Date;
  columns: CustomerCsvExportColumn[];
  filters: CustomerCsvExportFilters;
}

function normalizeExportColumns(
  columns: readonly string[] | undefined,
): CustomerCsvExportColumn[] {
  const requested = columns === undefined ? ["firstName", "lastName", "active"] : columns;
  if (!Array.isArray(requested) || requested.length === 0) {
    throw new CustomerCsvError(
      "Selecciona al menos una columna para exportar.",
      "invalid_column",
    );
  }
  const result: CustomerCsvExportColumn[] = [];
  for (const column of requested) {
    if (
      typeof column !== "string" ||
      !(CUSTOMER_CSV_FIELDS as readonly string[]).includes(column)
    ) {
      throw new CustomerCsvError(
        "La exportación incluye una columna no permitida.",
        "invalid_column",
      );
    }
    if (result.includes(column as CustomerCsvExportColumn)) {
      throw new CustomerCsvError(
        "La exportación incluye columnas duplicadas.",
        "invalid_column",
      );
    }
    result.push(column as CustomerCsvExportColumn);
  }
  return result;
}

function normalizeExportFilters(
  filters: unknown,
): CustomerCsvExportFilters {
  if (filters === undefined || filters === null) return {};
  if (typeof filters !== "object" || Array.isArray(filters)) {
    throw new CustomerCsvError(
      "Los filtros de exportación no son válidos.",
      "invalid_filter",
    );
  }
  const input = filters as Record<string, unknown>;
  const allowedKeys = new Set([
    "active",
    "hasEmail",
    "createdFrom",
    "createdTo",
  ]);
  for (const key of Object.keys(input)) {
    if (!allowedKeys.has(key)) {
      throw new CustomerCsvError(
        "Los filtros de exportación incluyen un campo no permitido.",
        "invalid_filter",
      );
    }
  }
  const result: CustomerCsvExportFilters = {};
  if (input.active !== undefined) {
    if (typeof input.active !== "boolean") {
      throw new CustomerCsvError(
        "El filtro de estado no es válido.",
        "invalid_filter",
      );
    }
    result.active = input.active;
  }
  if (input.hasEmail !== undefined) {
    if (typeof input.hasEmail !== "boolean") {
      throw new CustomerCsvError(
        "El filtro de correo no es válido.",
        "invalid_filter",
      );
    }
    result.hasEmail = input.hasEmail;
  }
  const parseDate = (key: "createdFrom" | "createdTo"): string | undefined => {
    const raw = input[key];
    if (raw === undefined) return undefined;
    if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      throw new CustomerCsvError(
        "La fecha del filtro no es válida.",
        "invalid_filter",
      );
    }
    const parsed = new Date(`${raw}T00:00:00.000Z`);
    if (
      Number.isNaN(parsed.getTime()) ||
      parsed.toISOString().slice(0, 10) !== raw
    ) {
      throw new CustomerCsvError(
        "La fecha del filtro no es válida.",
        "invalid_filter",
      );
    }
    return raw;
  };
  const createdFrom = parseDate("createdFrom");
  const createdTo = parseDate("createdTo");
  if (createdFrom && createdTo && createdFrom > createdTo) {
    throw new CustomerCsvError(
      "El rango de fechas del filtro no es válido.",
      "invalid_filter",
    );
  }
  if (createdFrom) result.createdFrom = createdFrom;
  if (createdTo) result.createdTo = createdTo;
  return result;
}

export async function createCustomerCsvExport(input: {
  actorUserId: string;
  filters?: CustomerCsvExportFilters | null;
  columns?: readonly string[] | null;
  now?: Date;
}): Promise<CreateCustomerCsvExportResult> {
  const actorUserId = assertActor(input.actorUserId);
  const now = input.now ?? new Date();
  await requireUserPermission(prisma, actorUserId, "customer.export");
  await enforceRateLimit(actorUserId, "customer-csv-export", EXPORT_RATE_LIMIT);

  const columns = normalizeExportColumns(input.columns ?? undefined);
  if (columns.includes("phone") || columns.includes("email")) {
    await requireUserPermission(prisma, actorUserId, "customer.view_contact");
  }
  if (columns.includes("internalNotes")) {
    await requireUserPermission(prisma, actorUserId, "customer.view_notes");
  }
  const filters = normalizeExportFilters(input.filters);

  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token, "utf8").digest("hex");
  const expiresAt = new Date(now.getTime() + CUSTOMER_CSV_EXPORT_TTL_MS);

  const record = await prisma.$transaction(async (tx) => {
    const created = await tx.csvExportToken.create({
      data: {
        tokenHash,
        actorUserId,
        kind: "customer",
        columns: columns as unknown as Prisma.InputJsonValue,
        filters: filters as unknown as Prisma.InputJsonValue,
        expiresAt,
      },
      select: { id: true },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.customerCsvExported,
      entityType: "CsvExportToken",
      entityId: created.id,
      actor: await resolveAuditActor(tx, {
        actorUserId,
        channel: "panel",
      }),
      reason: "Exportación CSV de clientes preparada",
      newValues: {
        exportTokenId: created.id,
        scope: "customer",
        fields: columns,
        expiresAt: expiresAt.toISOString(),
      },
      customerVisible: false,
      createdAt: now,
    });
    return created;
  });

  return {
    exportTokenId: record.id,
    url: `/api/csv-export/${token}`,
    expiresAt,
    columns,
    filters,
  };
}

interface ConsumedExportToken {
  tokenId: string;
  actorUserId: string;
  columns: CustomerCsvExportColumn[];
  filters: CustomerCsvExportFilters;
}

function parseStoredExportColumns(value: unknown): CustomerCsvExportColumn[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new CustomerCsvError(
      "Las columnas de la exportación no son válidas.",
      "invalid_column",
    );
  }
  return normalizeExportColumns(
    value.filter((entry): entry is string => typeof entry === "string"),
  );
}

function parseStoredExportFilters(value: unknown): CustomerCsvExportFilters {
  if (value === null || value === undefined) return {};
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new CustomerCsvError(
      "Los filtros almacenados no son válidos.",
      "invalid_filter",
    );
  }
  const raw = value as Record<string, unknown>;
  const filters: CustomerCsvExportFilters = {};
  if (typeof raw.active === "boolean") filters.active = raw.active;
  if (typeof raw.hasEmail === "boolean") filters.hasEmail = raw.hasEmail;
  if (typeof raw.createdFrom === "string") filters.createdFrom = raw.createdFrom;
  if (typeof raw.createdTo === "string") filters.createdTo = raw.createdTo;
  return filters;
}

async function assertExportActorPermissions(
  actorUserId: string,
  columns: readonly CustomerCsvExportColumn[],
): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { id: actorUserId },
    select: {
      id: true,
      staff: { select: { active: true, archivedAt: true } },
    },
  });
  if (!user) {
    throw new PermissionDeniedError("Usuario no encontrado.");
  }
  if (user.staff && (!user.staff.active || user.staff.archivedAt)) {
    throw new PermissionDeniedError();
  }
  await requireUserPermission(prisma, actorUserId, "customer.export");
  if (columns.includes("phone") || columns.includes("email")) {
    await requireUserPermission(prisma, actorUserId, "customer.view_contact");
  }
  if (columns.includes("internalNotes")) {
    await requireUserPermission(prisma, actorUserId, "customer.view_notes");
  }
}

/**
 * Consume atómicamente un token de exportación (single-use). Devuelve null si
 * no existe, está revocado, caducado, ya se consumió o el actor perdió
 * permisos (se revalida contra User/RBAC actuales antes de consumir).
 */
async function consumeCustomerCsvExportToken(
  token: string,
  now: Date,
): Promise<ConsumedExportToken | null> {
  if (!token || !/^[A-Za-z0-9_-]{20,200}$/.test(token)) return null;
  const tokenHash = createHash("sha256").update(token, "utf8").digest("hex");
  const record = await prisma.csvExportToken.findUnique({
    where: { tokenHash },
    select: {
      id: true,
      actorUserId: true,
      kind: true,
      columns: true,
      filters: true,
      expiresAt: true,
      revokedAt: true,
      consumedAt: true,
    },
  });
  if (
    !record ||
    record.kind !== "customer" ||
    record.revokedAt ||
    record.consumedAt ||
    record.expiresAt.getTime() <= now.getTime()
  ) {
    return null;
  }
  let columns: CustomerCsvExportColumn[];
  let filters: CustomerCsvExportFilters;
  try {
    columns = parseStoredExportColumns(record.columns);
    filters = parseStoredExportFilters(record.filters);
    await assertExportActorPermissions(record.actorUserId, columns);
  } catch {
    return null;
  }
  const consumed = await prisma.csvExportToken.updateMany({
    where: {
      id: record.id,
      consumedAt: null,
      revokedAt: null,
      expiresAt: { gt: now },
    },
    data: { consumedAt: now },
  });
  if (consumed.count !== 1) return null;
  return {
    tokenId: record.id,
    actorUserId: record.actorUserId,
    columns,
    filters,
  };
}

async function queryCustomersForExport(
  columns: readonly CustomerCsvExportColumn[],
  filters: CustomerCsvExportFilters,
): Promise<Array<Record<CustomerCsvExportColumn, unknown>>> {
  const where: Prisma.CustomerWhereInput = { mergedIntoId: null };
  if (filters.active !== undefined) where.active = filters.active;
  if (filters.hasEmail !== undefined) {
    where.contacts = filters.hasEmail
      ? { some: { type: "email" } }
      : { none: { type: "email" } };
  }
  if (filters.createdFrom || filters.createdTo) {
    where.createdAt = {
      ...(filters.createdFrom
        ? { gte: new Date(`${filters.createdFrom}T00:00:00.000Z`) }
        : {}),
      ...(filters.createdTo
        ? { lte: new Date(`${filters.createdTo}T23:59:59.999Z`) }
        : {}),
    };
  }

  const needsContacts = columns.includes("phone") || columns.includes("email");
  const select: Prisma.CustomerSelect = { id: true };
  for (const column of columns) {
    switch (column) {
      case "firstName":
        select.firstName = true;
        break;
      case "lastName":
        select.lastName = true;
        break;
      case "phone":
      case "email":
        // La autoridad de contacto es CustomerContact; se resuelve abajo.
        break;
      case "active":
        select.active = true;
        break;
      case "internalNotes":
        select.internalNotes = true;
        break;
    }
  }
  if (needsContacts) {
    select.contacts = {
      where: { isPrimary: true },
      select: { type: true, value: true, isPrimary: true },
    };
  }

  const rows = await prisma.customer.findMany({
    where,
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: CUSTOMER_CSV_EXPORT_MAX_ROWS + 1,
    select,
  });
  if (rows.length > CUSTOMER_CSV_EXPORT_MAX_ROWS) {
    throw new CustomerCsvError(
      `La exportación supera el límite de ${CUSTOMER_CSV_EXPORT_MAX_ROWS} filas. Añade filtros para reducirla.`,
      "export_too_large",
    );
  }
  return rows.map((row) => {
    const record = row as unknown as Record<string, unknown>;
    const contacts = Array.isArray(record.contacts)
      ? (record.contacts as Array<{
          type: string;
          value: string;
          isPrimary: boolean;
        }>)
      : [];
    const result = {} as Record<CustomerCsvExportColumn, unknown>;
    for (const column of columns) {
      if (column === "phone") {
        result[column] = getPrimaryCustomerPhone(contacts) ?? "";
      } else if (column === "email") {
        result[column] = getPrimaryCustomerEmail(contacts) ?? "";
      } else {
        result[column] = record[column] ?? "";
      }
    }
    return result;
  });
}

export interface CustomerCsvExportDownload {
  csv: string;
  filename: string;
  rowCount: number;
}

/**
 * Construye el CSV de una exportación consumiendo el token de un solo uso.
 * Devuelve null si el token no es válido, ha caducado, está revocado o ya se
 * usó. El CSV sale con BOM UTF-8 y neutralización de fórmulas.
 */
export async function buildCustomerCsvExport(
  token: string,
  now: Date = new Date(),
): Promise<CustomerCsvExportDownload | null> {
  const consumed = await consumeCustomerCsvExportToken(token, now);
  if (!consumed) return null;
  const rows = await queryCustomersForExport(consumed.columns, consumed.filters);
  const matrix: unknown[][] = [
    [...consumed.columns],
    ...rows.map((row) => consumed.columns.map((column) => row[column] ?? "")),
  ];
  const csv = serializeCsv(matrix, { bom: true, neutralizeFormulas: true });
  const date = now.toISOString().slice(0, 10);
  const filename = sanitizeCsvFilename(`clientes-${date}.csv`);
  await writeAuditEvent(prisma, {
    eventType: AUDIT_EVENT_TYPES.customerCsvExported,
    entityType: "CsvExportToken",
    entityId: consumed.tokenId,
    actor: await resolveAuditActor(prisma, {
      actorUserId: consumed.actorUserId,
      channel: "panel",
    }),
    reason: "Descarga CSV de clientes consumida (enlace de un solo uso)",
    newValues: {
      exportTokenId: consumed.tokenId,
      consumed: true,
      changedFields: ["consumed"],
      status: "consumed",
      scope: "customer",
      fields: consumed.columns,
      rowCount: rows.length,
    },
    customerVisible: false,
    createdAt: now,
  });
  return { csv, filename, rowCount: rows.length };
}
