import { createHash } from "node:crypto";

import { Prisma, type PrismaClient } from "@prisma/client";

import { prisma } from "../lib/prisma";
import {
  AUDIT_EVENT_TYPES,
  actorTypeForRole,
  systemAuditActor,
  writeAuditEvent,
  type AuditActorInput,
} from "./audit";
import {
  BUSINESS_EXPORT_APP,
  BUSINESS_EXPORT_BATCH_SIZE,
  BUSINESS_EXPORT_DEFAULT_VERSION,
  BUSINESS_EXPORT_ENTITIES,
  BUSINESS_EXPORT_FORMAT_VERSION,
  BUSINESS_EXPORT_MAX_MEDIA_BYTES,
  BUSINESS_ENTITY_BY_NAME,
  EXCLUDED_BUSINESS_ENTITY_NAMES,
  businessEntityDelegateName,
  compositeKeyOf,
  getBusinessEntityColumnInfo,
  getBusinessEntityColumns,
  getBusinessEntityDefinition,
  isBusinessDateOnlyField,
  isExcludedBusinessEntityName,
  isForbiddenBusinessField,
  type BusinessEntityDefinition,
} from "./business-export-entities";
import { requireUserPermission } from "./rbac";

/**
 * BC-DIST-01 — Exportación e importación portable del negocio.
 *
 * Formato del paquete (formatVersion 2 — modelo único):
 * - `manifest.json`: manifiesto versionado con `source` sin secretos,
 *   `entities` (fichero NDJSON, count y checksum SHA-256 por entidad),
 *   `media` (metadatos y checksums de bytes) y la lista completa y exacta de
 *   entidades excluidas (incluida `Hold`). Los paquetes v1 se rechazan con
 *   error `unsupported_version` porque contienen entidades/columnas legacy
 *   (p. ej. `StaffServiceLegacyLink`/`_ServiceToStaff`) que ya no existen.
 * - `entities/<Entidad>.ndjson`: una fila JSON canónica por línea (claves
 *   ordenadas, fechas ISO UTC y fechas `@db.Date` como YYYY-MM-DD).
 * - `media/<id>.bin`: bytes binarios de `MediaAsset` (nunca base64 en NDJSON).
 *
 * Garantías:
 * - `exportBusinessData` exige `actorUserId` con permiso `settings.manage`
 *   (o modo system explícito para CLI/operación) y audita `business.exported`
 *   con counts, manifestVersion, mediaCount y `fileHash` (SHA-256 del
 *   manifiesto), sin PII ni secretos. La exportación es transaccional
 *   (snapshot repeatable-read) y no depende de licencia/mantenimiento.
 * - `importBusinessData` valida manifiesto, versión, checksums, conteos,
 *   secretos/campos prohibidos, referencias y, antes de escribir, las
 *   invariantes semánticas del modelo único (Booking con ≥1 item y envelope,
 *   snapshots/currency completos, suma de `priceCents` de items no cancelados
 *   igual a `Booking.priceCents`, coherencia de allocations/items/envelope/gaps,
 *   `StaffService` para los pares usados y contactos primarios únicos con
 *   teléfono primario en clientes activos); soporta `dryRun` (sin escrituras),
 *   base vacía o `replace` confirmado, importa todo en una transacción,
 *   verifica checksums/conteos/media antes de commit y audita
 *   `business.imported`.
 * - No hay almacén persistente ni filesystem local implícito en dominio: la
 *   salida se dirige mediante `BusinessExportSink` (memoria o el directorio que
 *   indique el CLI). No se implementa ruta HTTP temporal en esta tarea; quien
 *   la necesite puede usar el sink en streaming/memoria con TTL corto y nunca
 *   un `store` persistente.
 * - Límites de importación (`BUSINESS_IMPORT_LIMITS`, M7): manifiesto ≤5 MiB,
 *   NDJSON por entidad ≤200 MiB, línea ≤2 MiB, ≤500.000 registros por entidad,
 *   media total ≤1 GiB, media por fichero ≤2 MiB y ≤10.000 elementos. Si el
 *   reader expone `stat`, el tamaño se comprueba antes de leer; siempre se
 *   revalida en memoria tras leer y se rechaza antes de `JSON.parse`. La CLI
 *   crea directorios 0o700 y ficheros 0o600 (M3).
 * - Las cuentas auth (`User`/sesiones/credenciales) no viajan: al importar,
 *   `Customer`/`Staff` quedan sin `userId` y las cuentas web se recrean o
 *   invitan después. Los IDs originales del negocio se conservan.
 * - `Hold` permanece excluido de la portabilidad: su ocupación es efímera y
 *   se recalcula en destino; no viaja en el paquete ni se reimporta.
 */

export type BusinessExportErrorCode =
  | "actor_required"
  | "invalid_source_data"
  | "unsupported_version";

export class BusinessExportError extends Error {
  constructor(
    readonly code: BusinessExportErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "BusinessExportError";
  }
}

export type BusinessImportErrorCode =
  | "actor_required"
  | "checksum_mismatch"
  | "confirmation_required"
  | "count_mismatch"
  | "duplicate_key"
  | "entity_file_too_large"
  | "forbidden_entity"
  | "forbidden_field"
  | "invalid_manifest"
  | "invalid_record"
  | "invalid_reference"
  | "invalid_semantics"
  | "invalid_resource"
  | "line_too_long"
  | "manifest_too_large"
  | "media_mismatch"
  | "media_too_large"
  | "missing_entity"
  | "missing_field"
  | "missing_file"
  | "post_import_mismatch"
  | "target_not_empty"
  | "too_many_records"
  | "unknown_entity"
  | "unknown_field"
  | "unsupported_version";

export class BusinessImportError extends Error {
  constructor(
    readonly code: BusinessImportErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "BusinessImportError";
  }
}

export interface BusinessExportEntityManifest {
  file: string;
  format: "ndjson";
  count: number;
  checksum: string;
}

export interface BusinessExportMediaItem {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
  checksum: string;
  file: string;
}

export interface BusinessExportMediaManifest {
  count: number;
  totalBytes: number;
  items: BusinessExportMediaItem[];
}

export interface BusinessExportManifest {
  formatVersion: typeof BUSINESS_EXPORT_FORMAT_VERSION;
  manifestVersion: string;
  exportedAt: string;
  source: {
    app: string;
    packageVersion: string;
    templateSlug: string | null;
  };
  entities: Record<string, BusinessExportEntityManifest>;
  media: BusinessExportMediaManifest;
  excludedEntities: string[];
}

export interface BusinessExportWriter {
  write(chunk: string | Uint8Array): Promise<void> | void;
  close(): Promise<void> | void;
}

export interface BusinessExportSink {
  open(path: string): Promise<BusinessExportWriter>;
}

export interface BusinessImportFileStat {
  size: number;
  isFile?: boolean;
}

export interface BusinessImportReader {
  readFile(path: string): Promise<Buffer | Uint8Array | string>;
  /**
   * Tamaño previo opcional para rechazar paquetes enormes antes de leerlos.
   * El CLI lo implementa con `stat`; los readers sin `stat` se validan en
   * memoria tras leer el contenido.
   */
  stat?(path: string): Promise<BusinessImportFileStat | null>;
}

/**
 * Límites duros de importación (M7). Valores documentados y pensados para
 * instalaciones 1.0 de un solo negocio: 5 MiB de manifiesto, 200 MiB por
 * NDJSON, 2 MiB por línea, 500.000 registros por entidad, 1 GiB de media total
 * y 10.000 elementos de media (cada imagen ≤2 MB).
 */
export interface BusinessImportLimits {
  manifestBytes: number;
  entityFileBytes: number;
  ndjsonLineBytes: number;
  recordsPerEntity: number;
  mediaTotalBytes: number;
  mediaFileBytes: number;
  mediaItems: number;
}

export const BUSINESS_IMPORT_LIMITS: BusinessImportLimits = {
  manifestBytes: 5 * 1024 * 1024,
  entityFileBytes: 200 * 1024 * 1024,
  ndjsonLineBytes: 2 * 1024 * 1024,
  recordsPerEntity: 500_000,
  mediaTotalBytes: 1024 * 1024 * 1024,
  mediaFileBytes: BUSINESS_EXPORT_MAX_MEDIA_BYTES,
  mediaItems: 10_000,
};

export class MemoryBusinessExportSink implements BusinessExportSink {
  private readonly chunks = new Map<string, Buffer[]>();

  async open(path: string): Promise<BusinessExportWriter> {
    const parts: Buffer[] = [];
    this.chunks.set(path, parts);
    return {
      write: (chunk) => {
        parts.push(
          typeof chunk === "string" ? Buffer.from(chunk, "utf8") : Buffer.from(chunk),
        );
      },
      close: () => undefined,
    };
  }

  getFiles(): Map<string, Buffer> {
    const files = new Map<string, Buffer>();
    for (const [path, parts] of this.chunks) {
      files.set(path, Buffer.concat(parts));
    }
    return files;
  }
}

export class MemoryBusinessImportReader implements BusinessImportReader {
  constructor(
    private readonly files: ReadonlyMap<string, Buffer | Uint8Array | string>,
  ) {}

  async readFile(path: string): Promise<Buffer> {
    const value = this.files.get(path);
    if (value === undefined) {
      throw new BusinessImportError(
        "missing_file",
        `No existe el fichero requerido ${path}.`,
      );
    }
    if (Buffer.isBuffer(value)) return value;
    if (typeof value === "string") return Buffer.from(value, "utf8");
    return Buffer.from(value);
  }

  async stat(path: string): Promise<BusinessImportFileStat | null> {
    const value = this.files.get(path);
    if (value === undefined) return null;
    if (typeof value === "string") {
      return { size: Buffer.byteLength(value, "utf8"), isFile: true };
    }
    if (Buffer.isBuffer(value)) {
      return { size: value.byteLength, isFile: true };
    }
    return { size: value.byteLength, isFile: true };
  }
}

export interface ExportBusinessDataInput {
  /** Usuario con permiso `settings.manage` (obligatorio salvo modo system). */
  actorUserId?: string | null;
  /** Modo operativo CLI; audita con actor system en lugar de usuario. */
  system?: boolean;
  systemChannel?: string;
  sink?: BusinessExportSink;
  db?: PrismaClient;
  now?: Date;
  manifestVersion?: string;
}

export interface BusinessExportResult {
  manifest: BusinessExportManifest;
  manifestChecksum: string;
  auditEventId: string;
  entityCounts: Record<string, number>;
  /** Presente solo si no se pasó un sink externo (salida en memoria). */
  files?: Map<string, Buffer>;
}

export interface ImportBusinessDataInput {
  reader: BusinessImportReader;
  actorUserId?: string | null;
  system?: boolean;
  systemChannel?: string;
  dryRun?: boolean;
  replace?: boolean;
  /** Obligatorio para `replace` en modo escritura. */
  confirmed?: boolean;
  db?: PrismaClient;
  now?: Date;
}

export interface BusinessImportSummary {
  ok: true;
  dryRun: boolean;
  replaced: boolean;
  manifestVersion: string;
  exportedAt: string;
  entityCounts: Record<string, number>;
  mediaCount: number;
  verifiedEntities: number;
  verifiedMedia: number;
  manifestChecksum: string;
  auditEventId: string | null;
}

interface ValidatedBusinessImportPackage {
  manifest: BusinessExportManifest;
  manifestChecksum: string;
  entityCounts: Record<string, number>;
  totalRecords: number;
  mediaItemsById: Map<string, BusinessExportMediaItem>;
}

type DbClient = Prisma.TransactionClient | PrismaClient;

const HEX_64 = /^[0-9a-f]{64}$/;
const SAFE_ID = /^[A-Za-z0-9_-]{1,128}$/;
const SEMVER = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;
const ISO_TIMESTAMP =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

function sha256Bytes(value: Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

function sha256Text(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function sortedKeys(input: Record<string, unknown>): string[] {
  return Object.keys(input).sort((left, right) =>
    left < right ? -1 : left > right ? 1 : 0,
  );
}

function canonicalizeValue(value: unknown, dateOnly = false): unknown {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    const iso = value.toISOString();
    return dateOnly ? iso.slice(0, 10) : iso;
  }
  if (value instanceof Uint8Array) {
    return Buffer.from(value).toString("base64");
  }
  if (typeof value === "string") {
    return dateOnly ? value.slice(0, 10) : value;
  }
  if (Array.isArray(value)) {
    return value.map((entry) => canonicalizeValue(entry));
  }
  if (typeof value === "object") {
    const output: Record<string, unknown> = {};
    const source = value as Record<string, unknown>;
    for (const key of sortedKeys(source)) {
      output[key] = canonicalizeValue(source[key]);
    }
    return output;
  }
  return value;
}

/**
 * Proyecta una fila a las columnas allowlisted y serializa de forma canónica
 * (claves ordenadas, fechas normalizadas). Determinista para checksums.
 */
export function canonicalizeBusinessRecord(
  definitionOrName: BusinessEntityDefinition | string,
  record: Record<string, unknown>,
): Record<string, unknown> {
  const definition =
    typeof definitionOrName === "string"
      ? getBusinessEntityDefinition(definitionOrName)
      : definitionOrName;
  const columns = getBusinessEntityColumns(definition);
  const output: Record<string, unknown> = {};
  for (const column of columns) {
    output[column] = canonicalizeValue(
      record[column],
      isBusinessDateOnlyField(definition, column),
    );
  }
  return output;
}

function serializeBusinessRecord(
  definition: BusinessEntityDefinition,
  record: Record<string, unknown>,
): string {
  return JSON.stringify(canonicalizeBusinessRecord(definition, record));
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

function asNonNegativeInteger(value: unknown): number | null {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0
    ? value
    : null;
}

async function writeAll(
  sink: BusinessExportSink,
  path: string,
  content: string | Uint8Array,
): Promise<void> {
  const writer = await sink.open(path);
  try {
    await writer.write(content);
  } finally {
    await writer.close();
  }
}

interface EntityDelegate {
  findMany(args: Record<string, unknown>): Promise<Array<Record<string, unknown>>>;
  findUnique?(args: Record<string, unknown>): Promise<Record<string, unknown> | null>;
}

function entityDelegate(db: DbClient, definition: BusinessEntityDefinition): EntityDelegate {
  const name = businessEntityDelegateName(definition);
  const delegate = (db as unknown as Record<string, unknown>)[name];
  if (!delegate || typeof delegate !== "object") {
    throw new Error(`Delegate Prisma no encontrado para ${definition.name}.`);
  }
  return delegate as EntityDelegate;
}

async function iterateEntityRecords(
  db: DbClient,
  definition: BusinessEntityDefinition,
  onRecord: (record: Record<string, unknown>) => Promise<void> | void,
): Promise<void> {
  if (!definition.model) {
    const columns = definition.explicitColumns ?? [];
    if (columns.length === 0) {
      throw new Error(`Entidad raw sin columnas: ${definition.name}.`);
    }
    const selectSql = columns
      .map((column) => {
        const physical = definition.columnMap?.[column] ?? column;
        return `"${physical}" AS "${column}"`;
      })
      .join(", ");
    const orderSql = definition.primaryKey
      .map((field) => {
        const physical = definition.columnMap?.[field] ?? field;
        return `"${physical}" ASC`;
      })
      .join(", ");
    const rows = await db.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT ${selectSql} FROM "${definition.table}" ORDER BY ${orderSql}`,
    );
    for (const row of rows) {
      await onRecord(row);
    }
    return;
  }

  const delegate = entityDelegate(db, definition);
  const columnInfo = getBusinessEntityColumnInfo(definition);
  const select: Record<string, true> = {};
  for (const column of Object.keys(columnInfo)) select[column] = true;
  const orderBy = definition.primaryKey.map((field) => ({ [field]: "asc" }));

  if (definition.primaryKey.length !== 1) {
    const args: Record<string, unknown> = { select, orderBy };
    if (definition.where) args.where = definition.where;
    const rows = await delegate.findMany(args);
    for (const row of rows) await onRecord(row);
    return;
  }

  const primaryKey = definition.primaryKey[0];
  let cursor: unknown;
  for (;;) {
    const args: Record<string, unknown> = {
      select,
      orderBy,
      take: BUSINESS_EXPORT_BATCH_SIZE,
    };
    if (definition.where) args.where = definition.where;
    if (cursor !== undefined) {
      args.cursor = { [primaryKey]: cursor };
      args.skip = 1;
    }
    const rows = await delegate.findMany(args);
    if (rows.length === 0) break;
    for (const row of rows) await onRecord(row);
    if (rows.length < BUSINESS_EXPORT_BATCH_SIZE) break;
    const last = rows[rows.length - 1];
    const nextCursor = last[primaryKey];
    if (nextCursor === undefined || nextCursor === null) break;
    cursor = nextCursor;
  }
}

async function computeEntityDigest(
  db: DbClient,
  definition: BusinessEntityDefinition,
): Promise<{ count: number; checksum: string }> {
  const hash = createHash("sha256");
  let count = 0;
  await iterateEntityRecords(db, definition, (record) => {
    hash.update(serializeBusinessRecord(definition, record), "utf8");
    hash.update("\n", "utf8");
    count += 1;
  });
  return { count, checksum: hash.digest("hex") };
}

async function writeEntityFile(
  db: DbClient,
  definition: BusinessEntityDefinition,
  sink: BusinessExportSink,
): Promise<BusinessExportEntityManifest> {
  const file = `entities/${definition.name}.ndjson`;
  const hash = createHash("sha256");
  let count = 0;
  const writer = await sink.open(file);
  try {
    await iterateEntityRecords(db, definition, async (record) => {
      const line = `${serializeBusinessRecord(definition, record)}\n`;
      hash.update(line, "utf8");
      count += 1;
      await writer.write(line);
    });
  } finally {
    await writer.close();
  }
  return {
    file,
    format: "ndjson",
    count,
    checksum: hash.digest("hex"),
  };
}

async function exportMediaFiles(
  tx: Prisma.TransactionClient,
  sink: BusinessExportSink,
): Promise<BusinessExportMediaManifest> {
  const delegate = entityDelegate(tx, {
    name: "MediaAsset",
    model: "MediaAsset",
    table: "MediaAsset",
    primaryKey: ["id"],
    excludeFields: ["data"],
  });
  const rows = await delegate.findMany({
    select: { id: true, filename: true, mimeType: true, size: true },
    orderBy: [{ id: "asc" }],
  });
  const items: BusinessExportMediaItem[] = [];
  let totalBytes = 0;
  for (const row of rows) {
    const id = String(row.id);
    if (!SAFE_ID.test(id)) {
      throw new BusinessExportError(
        "invalid_source_data",
        `Id de MediaAsset no válido para exportación: ${id}.`,
      );
    }
    const found = delegate.findUnique
      ? await delegate.findUnique({
          where: { id },
          select: { data: true },
        })
      : null;
    const raw = found?.data;
    if (!(raw instanceof Uint8Array)) {
      throw new BusinessExportError(
        "invalid_source_data",
        `MediaAsset ${id} no tiene bytes válidos.`,
      );
    }
    const bytes = Buffer.from(raw);
    const declaredSize = Number(row.size);
    if (!Number.isInteger(declaredSize) || declaredSize !== bytes.length) {
      throw new BusinessExportError(
        "invalid_source_data",
        `El tamaño de MediaAsset ${id} no coincide con sus bytes.`,
      );
    }
    if (bytes.length > BUSINESS_EXPORT_MAX_MEDIA_BYTES) {
      throw new BusinessExportError(
        "invalid_source_data",
        `MediaAsset ${id} supera el límite permitido.`,
      );
    }
    const checksum = sha256Bytes(bytes);
    const file = `media/${id}.bin`;
    await writeAll(sink, file, bytes);
    totalBytes += bytes.length;
    items.push({
      id,
      filename: String(row.filename),
      mimeType: String(row.mimeType),
      size: bytes.length,
      checksum,
      file,
    });
  }
  return { count: items.length, totalBytes, items };
}

function formatAuditEntityCounts(
  counts: Record<string, number>,
): string[] {
  const entries = Object.entries(counts)
    .filter(([, count]) => count > 0)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
  const tags = entries.map(([name, count]) => `${name}=${count}`);
  if (tags.length <= 50) return tags;
  const head = tags.slice(0, 49);
  const tailTotal = entries
    .slice(49)
    .reduce((sum, [, count]) => sum + count, 0);
  return [...head, `other=${tailTotal}`];
}

async function actorForUser(
  db: DbClient,
  actorUserId: string,
  channel = "panel",
): Promise<AuditActorInput> {
  const authorization = await requireUserPermission(db, actorUserId, "settings.manage");
  return {
    type: actorTypeForRole(authorization.role),
    userId: authorization.userId,
    staffId: null,
    role: authorization.role,
    requestId: null,
    channel,
  };
}

function serializeManifest(manifest: BusinessExportManifest): string {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

/**
 * Exporta los datos portables del negocio. Si no se indica `sink`, devuelve los
 * ficheros en memoria (`result.files`), útil para tests o para enviar por un
 * stream temporal; el CLI usa un sink de directorio.
 */
export async function exportBusinessData(
  input: ExportBusinessDataInput = {},
): Promise<BusinessExportResult> {
  if (!input.actorUserId && !input.system) {
    throw new BusinessExportError(
      "actor_required",
      "Indica actorUserId con permiso settings.manage o el modo system de operación.",
    );
  }
  const now = input.now ?? new Date();
  const manifestVersion =
    input.manifestVersion?.trim() || BUSINESS_EXPORT_DEFAULT_VERSION;
  if (!SEMVER.test(manifestVersion)) {
    throw new BusinessExportError(
      "invalid_source_data",
      "manifestVersion debe ser una versión semver válida.",
    );
  }
  const ownSink = input.sink === undefined;
  const sink = input.sink ?? new MemoryBusinessExportSink();
  const db = input.db ?? prisma;

  const transactionResult = await db.$transaction(
    async (tx) => {
      const actor = input.actorUserId
        ? await actorForUser(tx, input.actorUserId)
        : systemAuditActor(input.systemChannel ?? "cli");

      const entities: Record<string, BusinessExportEntityManifest> = {};
      const entityCounts: Record<string, number> = {};
      let totalRecords = 0;

      for (const definition of BUSINESS_EXPORT_ENTITIES) {
        const entry = await writeEntityFile(tx, definition, sink);
        entities[definition.name] = entry;
        entityCounts[definition.name] = entry.count;
        totalRecords += entry.count;
      }

      const media = await exportMediaFiles(tx, sink);
      const settings = await tx.businessSettings.findUnique({
        where: { id: 1 },
        select: { templateSlug: true },
      });

      const sortedEntities: Record<string, BusinessExportEntityManifest> = {};
      for (const name of sortedKeys(entities as unknown as Record<string, unknown>)) {
        sortedEntities[name] = entities[name];
      }
      const sortedCounts: Record<string, number> = {};
      for (const name of sortedKeys(entityCounts as unknown as Record<string, unknown>)) {
        sortedCounts[name] = entityCounts[name];
      }

      const manifest: BusinessExportManifest = {
        formatVersion: BUSINESS_EXPORT_FORMAT_VERSION,
        manifestVersion,
        exportedAt: now.toISOString(),
        source: {
          app: BUSINESS_EXPORT_APP,
          packageVersion: manifestVersion,
          templateSlug: settings?.templateSlug ?? null,
        },
        entities: sortedEntities,
        media,
        excludedEntities: [...EXCLUDED_BUSINESS_ENTITY_NAMES].sort((left, right) =>
          left < right ? -1 : left > right ? 1 : 0,
        ),
      };
      const manifestText = serializeManifest(manifest);
      const manifestChecksum = sha256Text(manifestText);

      const audit = await writeAuditEvent(tx, {
        eventType: AUDIT_EVENT_TYPES.businessExported,
        entityType: "Business",
        entityId: "business",
        actor,
        reason: "Exportación portable de datos del negocio",
        newValues: {
          manifestVersion,
          entityCounts: formatAuditEntityCounts(sortedCounts),
          mediaCount: media.count,
          fileHash: manifestChecksum,
          count: totalRecords,
        },
        customerVisible: false,
        createdAt: now,
      });

      await writeAll(sink, "manifest.json", manifestText);

      return {
        manifest,
        manifestChecksum,
        auditEventId: audit.id,
        entityCounts: sortedCounts,
      };
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
      timeout: 180_000,
      maxWait: 20_000,
    },
  );

  const files =
    ownSink && sink instanceof MemoryBusinessExportSink
      ? sink.getFiles()
      : undefined;
  return files ? { ...transactionResult, files } : transactionResult;
}

// ---------------------------------------------------------------------------
// Validación de manifiesto y paquete
// ---------------------------------------------------------------------------

function invalidManifest(message: string): never {
  throw new BusinessImportError("invalid_manifest", message);
}

function requireString(
  value: unknown,
  label: string,
  options: { max: number; allowEmpty?: boolean } = { max: 255 },
): string {
  if (typeof value !== "string") invalidManifest(`${label} debe ser texto.`);
  const trimmed = value.trim();
  if (!options.allowEmpty && trimmed.length === 0) {
    invalidManifest(`${label} no puede estar vacío.`);
  }
  if (trimmed.length > options.max) {
    invalidManifest(`${label} supera la longitud permitida.`);
  }
  return trimmed;
}

/**
 * Valida y normaliza un manifiesto v2. Rechaza versiones no soportadas
 * (incluido el formato v1 legacy con error explícito), entidades
 * prohibidas/desconocidas, campos extra (incluidos secretos), una lista de
 * entidades excluidas incompleta y checksums/rutas mal formadas.
 */
export function parseBusinessExportManifest(
  raw: string | unknown,
  limits: BusinessImportLimits = BUSINESS_IMPORT_LIMITS,
): BusinessExportManifest {
  let parsed: unknown = raw;
  if (typeof raw === "string") {
    const size = Buffer.byteLength(raw, "utf8");
    if (size > limits.manifestBytes) {
      throw new BusinessImportError(
        "manifest_too_large",
        `El manifiesto supera el tamaño máximo permitido (${limits.manifestBytes} bytes).`,
      );
    }
    try {
      parsed = JSON.parse(raw);
    } catch {
      invalidManifest("El manifiesto no es JSON válido.");
    }
  }
  if (!isPlainObject(parsed)) invalidManifest("El manifiesto debe ser un objeto JSON.");

  const allowedTopLevel = new Set([
    "formatVersion",
    "manifestVersion",
    "exportedAt",
    "source",
    "entities",
    "media",
    "excludedEntities",
  ]);
  for (const key of Object.keys(parsed)) {
    if (isForbiddenBusinessField(key)) {
      throw new BusinessImportError(
        "forbidden_field",
        `El manifiesto contiene un campo prohibido: ${key}.`,
      );
    }
    if (!allowedTopLevel.has(key)) {
      invalidManifest(`Campo desconocido en el manifiesto: ${key}.`);
    }
  }

  if (parsed.formatVersion !== BUSINESS_EXPORT_FORMAT_VERSION) {
    if (String(parsed.formatVersion) === "1") {
      throw new BusinessImportError(
        "unsupported_version",
        "Paquete de formato v1 no soportado: el formato actual es v2 (modelo único de reservas y contactos, sin StaffServiceLegacyLink). Exporta de nuevo con esta versión.",
      );
    }
    throw new BusinessImportError(
      "unsupported_version",
      `Versión de formato no soportada: ${String(parsed.formatVersion)}. Se espera ${BUSINESS_EXPORT_FORMAT_VERSION}.`,
    );
  }
  const manifestVersion = requireString(parsed.manifestVersion, "manifestVersion", {
    max: 64,
  });
  if (!SEMVER.test(manifestVersion)) {
    invalidManifest("manifestVersion no es una versión semver válida.");
  }
  const exportedAt = requireString(parsed.exportedAt, "exportedAt", { max: 40 });
  if (Number.isNaN(Date.parse(exportedAt))) {
    invalidManifest("exportedAt no es una fecha válida.");
  }

  if (!isPlainObject(parsed.source)) {
    invalidManifest("source debe ser un objeto.");
  }
  const source = parsed.source;
  const allowedSourceKeys = new Set(["app", "packageVersion", "templateSlug"]);
  for (const key of Object.keys(source)) {
    if (isForbiddenBusinessField(key)) {
      throw new BusinessImportError(
        "forbidden_field",
        `source contiene un campo prohibido: ${key}.`,
      );
    }
    if (!allowedSourceKeys.has(key)) {
      invalidManifest(`Campo desconocido en source: ${key}.`);
    }
  }
  if (source.app !== BUSINESS_EXPORT_APP) {
    invalidManifest(`source.app no reconocido: ${String(source.app)}.`);
  }
  const packageVersion = requireString(
    source.packageVersion,
    "source.packageVersion",
    { max: 64 },
  );
  if (!SEMVER.test(packageVersion)) {
    invalidManifest("source.packageVersion no es semver válido.");
  }
  if (
    source.templateSlug !== null &&
    (typeof source.templateSlug !== "string" || source.templateSlug.length > 120)
  ) {
    invalidManifest("source.templateSlug no es válido.");
  }

  if (!isPlainObject(parsed.entities)) {
    invalidManifest("entities debe ser un objeto.");
  }
  const normalizedEntities: Record<string, BusinessExportEntityManifest> = {};
  for (const [name, entry] of Object.entries(parsed.entities)) {
    if (isForbiddenBusinessField(name) || isExcludedBusinessEntityName(name)) {
      throw new BusinessImportError(
        "forbidden_entity",
        `Entidad prohibida en el paquete: ${name}.`,
      );
    }
    if (name === "StaffServiceLegacyLink" || name === "_ServiceToStaff") {
      throw new BusinessImportError(
        "unsupported_version",
        `El paquete incluye la entidad legacy ${name}, eliminada del formato v2. Exporta de nuevo con la versión actual.`,
      );
    }
    const definition = BUSINESS_ENTITY_BY_NAME.get(name);
    if (!definition) {
      throw new BusinessImportError(
        "unknown_entity",
        `Entidad desconocida en el paquete: ${name}.`,
      );
    }
    if (!isPlainObject(entry)) {
      invalidManifest(`La entrada de entidad ${name} debe ser un objeto.`);
    }
    const allowedEntryKeys = new Set(["file", "format", "count", "checksum"]);
    for (const key of Object.keys(entry)) {
      if (isForbiddenBusinessField(key)) {
        throw new BusinessImportError(
          "forbidden_field",
          `La entrada de ${name} contiene un campo prohibido: ${key}.`,
        );
      }
      if (!allowedEntryKeys.has(key)) {
        invalidManifest(`Campo desconocido en entities.${name}: ${key}.`);
      }
    }
    if (entry.format !== "ndjson") {
      invalidManifest(`Formato no soportado para ${name}: ${String(entry.format)}.`);
    }
    const expectedFile = `entities/${name}.ndjson`;
    if (entry.file !== expectedFile) {
      invalidManifest(
        `Ruta de entidad no válida para ${name}; se esperaba ${expectedFile}.`,
      );
    }
    const count = asNonNegativeInteger(entry.count);
    if (count === null) {
      invalidManifest(`count no válido para ${name}.`);
    }
    if (count > limits.recordsPerEntity) {
      throw new BusinessImportError(
        "too_many_records",
        `La entidad ${name} supera el máximo de ${limits.recordsPerEntity} registros.`,
      );
    }
    if (typeof entry.checksum !== "string" || !HEX_64.test(entry.checksum)) {
      invalidManifest(`checksum no válido para ${name}.`);
    }
    if (normalizedEntities[name]) {
      invalidManifest(`Entidad duplicada en el manifiesto: ${name}.`);
    }
    normalizedEntities[name] = {
      file: expectedFile,
      format: "ndjson",
      count,
      checksum: entry.checksum,
    };
  }
  for (const definition of BUSINESS_EXPORT_ENTITIES) {
    if (!normalizedEntities[definition.name]) {
      throw new BusinessImportError(
        "missing_entity",
        `Falta la entidad requerida ${definition.name} en el manifiesto.`,
      );
    }
  }

  if (!isPlainObject(parsed.media)) {
    invalidManifest("media debe ser un objeto.");
  }
  const mediaRaw = parsed.media;
  const allowedMediaKeys = new Set(["count", "totalBytes", "items"]);
  for (const key of Object.keys(mediaRaw)) {
    if (isForbiddenBusinessField(key)) {
      throw new BusinessImportError(
        "forbidden_field",
        `media contiene un campo prohibido: ${key}.`,
      );
    }
    if (!allowedMediaKeys.has(key)) {
      invalidManifest(`Campo desconocido en media: ${key}.`);
    }
  }
  const mediaCount = asNonNegativeInteger(mediaRaw.count);
  const mediaTotalBytes = asNonNegativeInteger(mediaRaw.totalBytes);
  if (mediaCount === null || mediaTotalBytes === null) {
    invalidManifest("media.count/media.totalBytes no son válidos.");
  }
  if (!Array.isArray(mediaRaw.items)) {
    invalidManifest("media.items debe ser un array.");
  }
  if (mediaRaw.items.length > limits.mediaItems) {
    throw new BusinessImportError(
      "media_too_large",
      `media.items supera el máximo de ${limits.mediaItems} elementos.`,
    );
  }
  const mediaItems: BusinessExportMediaItem[] = [];
  const seenMediaIds = new Set<string>();
  let summedBytes = 0;
  const allowedItemKeys = new Set([
    "id",
    "filename",
    "mimeType",
    "size",
    "checksum",
    "file",
  ]);
  for (const rawItem of mediaRaw.items) {
    if (!isPlainObject(rawItem)) invalidManifest("media.items contiene un elemento no válido.");
    for (const key of Object.keys(rawItem)) {
      if (isForbiddenBusinessField(key)) {
        throw new BusinessImportError(
          "forbidden_field",
          `media.items contiene un campo prohibido: ${key}.`,
        );
      }
      if (!allowedItemKeys.has(key)) {
        invalidManifest(`Campo desconocido en media.items: ${key}.`);
      }
    }
    if (typeof rawItem.id !== "string" || !SAFE_ID.test(rawItem.id)) {
      invalidManifest("media.items.id no es válido.");
    }
    if (seenMediaIds.has(rawItem.id)) {
      invalidManifest(`Id de media duplicado: ${rawItem.id}.`);
    }
    seenMediaIds.add(rawItem.id);
    const filename = requireString(rawItem.filename, "media.filename", {
      max: 255,
    });
    const mimeType = requireString(rawItem.mimeType, "media.mimeType", {
      max: 200,
    });
    const size = asNonNegativeInteger(rawItem.size);
    if (size === null) {
      invalidManifest("media.items.size no es válido.");
    }
    if (size > limits.mediaFileBytes) {
      throw new BusinessImportError(
        "media_too_large",
        `Un elemento de media supera el máximo permitido (${limits.mediaFileBytes} bytes).`,
      );
    }
    if (
      typeof rawItem.checksum !== "string" ||
      !HEX_64.test(rawItem.checksum)
    ) {
      invalidManifest("media.items.checksum no es válido.");
    }
    const expectedFile = `media/${rawItem.id}.bin`;
    if (rawItem.file !== expectedFile) {
      invalidManifest(
        `Ruta de media no válida para ${rawItem.id}; se esperaba ${expectedFile}.`,
      );
    }
    summedBytes += size;
    mediaItems.push({
      id: rawItem.id,
      filename,
      mimeType,
      size,
      checksum: rawItem.checksum,
      file: expectedFile,
    });
  }
  if (summedBytes > limits.mediaTotalBytes) {
    throw new BusinessImportError(
      "media_too_large",
      `La media total supera el máximo permitido (${limits.mediaTotalBytes} bytes).`,
    );
  }
  if (mediaCount !== mediaItems.length || mediaTotalBytes !== summedBytes) {
    invalidManifest("Los totales de media no coinciden con sus elementos.");
  }

  if (!Array.isArray(parsed.excludedEntities)) {
    invalidManifest("excludedEntities debe ser un array.");
  }
  const excludedEntities: string[] = [];
  for (const value of parsed.excludedEntities) {
    if (typeof value !== "string" || value.length > 100) {
      invalidManifest("excludedEntities contiene un elemento no válido.");
    }
    if (!isExcludedBusinessEntityName(value)) {
      invalidManifest(`excludedEntities contiene una entidad no reconocida: ${value}.`);
    }
    if (excludedEntities.includes(value)) {
      invalidManifest(`excludedEntities contiene una entidad duplicada: ${value}.`);
    }
    excludedEntities.push(value);
  }
  // Archives created before these ephemeral tables existed cannot list them.
  // They remain excluded from import regardless of the archive's manifest.
  const addedEphemeral = new Set(["WaitlistOfferEmail", "WaitlistAccessToken"]);
  const requiredExcluded = EXCLUDED_BUSINESS_ENTITY_NAMES.filter(
    (name) => !addedEphemeral.has(name),
  );
  if (requiredExcluded.some((name) => !excludedEntities.includes(name))) {
    invalidManifest(
      "excludedEntities debe declarar las entidades excluidas obligatorias del formato v2 (incluida Hold).",
    );
  }

  return {
    formatVersion: BUSINESS_EXPORT_FORMAT_VERSION,
    manifestVersion,
    exportedAt,
    source: {
      app: BUSINESS_EXPORT_APP,
      packageVersion,
      templateSlug: (source.templateSlug ?? null) as string | null,
    },
    entities: normalizedEntities,
    media: {
      count: mediaCount,
      totalBytes: mediaTotalBytes,
      items: mediaItems,
    },
    excludedEntities,
  };
}

async function assertReaderFileSize(
  reader: BusinessImportReader,
  path: string,
  maxBytes: number,
  code: BusinessImportErrorCode,
  label: string,
): Promise<void> {
  if (!reader.stat) return;
  let info: BusinessImportFileStat | null;
  try {
    info = await reader.stat(path);
  } catch (error) {
    if (error instanceof BusinessImportError) throw error;
    const isMissing =
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: string }).code === "ENOENT";
    throw new BusinessImportError(
      "missing_file",
      isMissing ? `No existe el fichero requerido ${path}.` : `No se pudo consultar ${path} del paquete.`,
    );
  }
  if (info === null) {
    throw new BusinessImportError(
      "missing_file",
      `No existe el fichero requerido ${path}.`,
    );
  }
  if (
    !Number.isFinite(info.size) ||
    info.size < 0 ||
    (info.isFile !== undefined && info.isFile === false)
  ) {
    throw new BusinessImportError(
      "invalid_resource",
      `${label} no es un fichero legible del paquete.`,
    );
  }
  if (info.size > maxBytes) {
    throw new BusinessImportError(
      code,
      `${label} supera el tamaño máximo permitido (${maxBytes} bytes).`,
    );
  }
}

async function readReaderFile(
  reader: BusinessImportReader,
  path: string,
  limits?: { maxBytes: number; code: BusinessImportErrorCode; label: string },
): Promise<Buffer> {
  if (limits) {
    await assertReaderFileSize(
      reader,
      path,
      limits.maxBytes,
      limits.code,
      limits.label,
    );
  }
  let value: Buffer | Uint8Array | string;
  try {
    value = await reader.readFile(path);
  } catch (error) {
    if (error instanceof BusinessImportError) throw error;
    throw new BusinessImportError(
      "missing_file",
      `No se pudo leer ${path} del paquete.`,
    );
  }
  const buffer = Buffer.isBuffer(value)
    ? value
    : typeof value === "string"
      ? Buffer.from(value, "utf8")
      : Buffer.from(value);
  if (limits && buffer.length > limits.maxBytes) {
    throw new BusinessImportError(
      limits.code,
      `${limits.label} supera el tamaño máximo permitido (${limits.maxBytes} bytes).`,
    );
  }
  return buffer;
}

function validateBusinessRecordShape(
  definition: BusinessEntityDefinition,
  record: Record<string, unknown>,
  lineNumber: number,
): void {
  const columns = getBusinessEntityColumns(definition);
  const columnSet = new Set(columns);
  const columnInfo = getBusinessEntityColumnInfo(definition);
  const where = `${definition.name} (línea ${lineNumber})`;

  for (const key of Object.keys(record)) {
    if (isForbiddenBusinessField(key)) {
      throw new BusinessImportError(
        "forbidden_field",
        `${where}: campo prohibido ${key}.`,
      );
    }
    if (!columnSet.has(key)) {
      throw new BusinessImportError(
        "unknown_field",
        `${where}: campo desconocido ${key}.`,
      );
    }
  }
  for (const column of columns) {
    if (!(column in record)) {
      throw new BusinessImportError(
        "missing_field",
        `${where}: falta el campo ${column}.`,
      );
    }
    const value = record[column];
    if (value === null) continue;
    if (isBusinessDateOnlyField(definition, column)) {
      if (
        typeof value !== "string" ||
        !DATE_ONLY.test(value) ||
        Number.isNaN(Date.parse(`${value}T00:00:00.000Z`))
      ) {
        throw new BusinessImportError(
          "invalid_record",
          `${where}: fecha inválida en ${column}.`,
        );
      }
      continue;
    }
    const info = columnInfo[column];
    if (!info) continue;
    if (info.kind === "enum") {
      if (typeof value !== "string") {
        throw new BusinessImportError(
          "invalid_record",
          `${where}: valor de enum inválido en ${column}.`,
        );
      }
      continue;
    }
    switch (info.type) {
      case "String":
        if (typeof value !== "string") {
          throw new BusinessImportError(
            "invalid_record",
            `${where}: ${column} debe ser texto.`,
          );
        }
        break;
      case "Boolean":
        if (typeof value !== "boolean") {
          throw new BusinessImportError(
            "invalid_record",
            `${where}: ${column} debe ser booleano.`,
          );
        }
        break;
      case "Int":
        if (
          typeof value !== "number" ||
          !Number.isInteger(value) ||
          !Number.isSafeInteger(value)
        ) {
          throw new BusinessImportError(
            "invalid_record",
            `${where}: ${column} debe ser entero.`,
          );
        }
        break;
      case "Float":
        if (typeof value !== "number" || !Number.isFinite(value)) {
          throw new BusinessImportError(
            "invalid_record",
            `${where}: ${column} debe ser numérico.`,
          );
        }
        break;
      case "DateTime":
        if (
          typeof value !== "string" ||
          !ISO_TIMESTAMP.test(value) ||
          Number.isNaN(Date.parse(value))
        ) {
          throw new BusinessImportError(
            "invalid_record",
            `${where}: ${column} debe ser fecha ISO UTC.`,
          );
        }
        break;
      case "Json":
        break;
      case "Bytes":
        if (typeof value !== "string") {
          throw new BusinessImportError(
            "invalid_record",
            `${where}: ${column} debe ser binario/base64.`,
          );
        }
        break;
      default:
        break;
    }
  }
}

async function forEachEntityRecordFromReader(
  reader: BusinessImportReader,
  definition: BusinessEntityDefinition,
  entry: BusinessExportEntityManifest,
  onRecord: (record: Record<string, unknown>, lineNumber: number) => Promise<void> | void,
  limits: BusinessImportLimits = BUSINESS_IMPORT_LIMITS,
): Promise<void> {
  if (entry.count > limits.recordsPerEntity) {
    throw new BusinessImportError(
      "too_many_records",
      `La entidad ${definition.name} supera el máximo de ${limits.recordsPerEntity} registros.`,
    );
  }
  const buffer = await readReaderFile(reader, entry.file, {
    maxBytes: limits.entityFileBytes,
    code: "entity_file_too_large",
    label: `El fichero de entidad ${definition.name}`,
  });
  const actualChecksum = sha256Bytes(buffer);
  if (actualChecksum !== entry.checksum) {
    throw new BusinessImportError(
      "checksum_mismatch",
      `Checksum no coincide para ${definition.name}.`,
    );
  }
  if (buffer.length === 0) {
    if (entry.count !== 0) {
      throw new BusinessImportError(
        "count_mismatch",
        `El fichero vacío de ${definition.name} no coincide con count=${entry.count}.`,
      );
    }
    return;
  }
  if (buffer[buffer.length - 1] !== 0x0a) {
    throw new BusinessImportError(
      "invalid_record",
      `El NDJSON de ${definition.name} debe terminar en salto de línea.`,
    );
  }

  let lineNumber = 0;
  let start = 0;
  while (start < buffer.length) {
    const newlineIndex = buffer.indexOf(0x0a, start);
    if (newlineIndex === -1) {
      throw new BusinessImportError(
        "invalid_record",
        `El NDJSON de ${definition.name} debe terminar en salto de línea.`,
      );
    }
    lineNumber += 1;
    const lineBytes = newlineIndex - start;
    if (lineBytes > limits.ndjsonLineBytes) {
      throw new BusinessImportError(
        "line_too_long",
        `Línea ${lineNumber} de ${definition.name} supera el máximo de ${limits.ndjsonLineBytes} bytes.`,
      );
    }
    if (lineNumber > limits.recordsPerEntity) {
      throw new BusinessImportError(
        "too_many_records",
        `La entidad ${definition.name} supera el máximo de ${limits.recordsPerEntity} registros.`,
      );
    }
    if (lineNumber > entry.count) {
      throw new BusinessImportError(
        "count_mismatch",
        `El número de filas de ${definition.name} no coincide con el manifiesto.`,
      );
    }
    if (lineBytes === 0) {
      throw new BusinessImportError(
        "invalid_record",
        `Línea vacía en ${definition.name} (línea ${lineNumber}).`,
      );
    }
    // Se decodifica solo la línea actual (sin copiar el fichero completo).
    const line = buffer.toString("utf8", start, newlineIndex);
    if (line.trim().length === 0) {
      throw new BusinessImportError(
        "invalid_record",
        `Línea vacía en ${definition.name} (línea ${lineNumber}).`,
      );
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      throw new BusinessImportError(
        "invalid_record",
        `JSON no válido en ${definition.name} (línea ${lineNumber}).`,
      );
    }
    if (!isPlainObject(parsed)) {
      throw new BusinessImportError(
        "invalid_record",
        `La fila de ${definition.name} (línea ${lineNumber}) no es un objeto.`,
      );
    }
    validateBusinessRecordShape(definition, parsed, lineNumber);
    await onRecord(parsed, lineNumber);
    start = newlineIndex + 1;
  }
  if (lineNumber !== entry.count) {
    throw new BusinessImportError(
      "count_mismatch",
      `El número de filas de ${definition.name} no coincide con el manifiesto.`,
    );
  }
}

// ---------------------------------------------------------------------------
// Validación semántica del modelo único (pre-escritura)
// ---------------------------------------------------------------------------

interface SemanticBookingState {
  priceCents: number;
  currency: string;
  itemCount: number;
  activePriceCents: number;
  hasEnvelope: boolean;
  envelopeFromMs: number | null;
  envelopeUntilMs: number | null;
  minItemStartMs: number | null;
  maxItemEndMs: number | null;
  minAllocationFromMs: number | null;
  maxAllocationUntilMs: number | null;
  orders: Set<number>;
}

interface SemanticBookingItemState {
  bookingId: string;
  staffId: string | null;
  serviceId: string;
}

interface BusinessSemanticState {
  customers: Map<string, boolean>;
  primaryContactTypes: Set<string>;
  customersWithPrimaryPhone: Set<string>;
  staffServicePairs: Set<string>;
  bookings: Map<string, SemanticBookingState>;
  bookingItems: Map<string, SemanticBookingItemState>;
}

function semanticError(message: string): never {
  throw new BusinessImportError("invalid_semantics", message);
}

function contactTypeKey(customerId: string, type: string): string {
  return `${customerId}\u0000${type}`;
}

function staffServicePairKey(staffId: string, serviceId: string): string {
  return `${staffId}\u0000${serviceId}`;
}

function requireSemanticString(
  value: unknown,
  label: string,
  lineNumber: number,
): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    semanticError(`${label} (línea ${lineNumber}) es obligatorio.`);
  }
  return value;
}

function requireSemanticTimestamp(
  value: unknown,
  label: string,
  lineNumber: number,
): number {
  if (typeof value !== "string") {
    semanticError(`${label} (línea ${lineNumber}) debe ser una fecha ISO.`);
  }
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) {
    semanticError(`${label} (línea ${lineNumber}) no es una fecha ISO válida.`);
  }
  return ms;
}

function isCompletePolicySnapshot(value: unknown): boolean {
  if (!isPlainObject(value)) return false;
  const raw = value as Record<string, unknown>;
  return (
    typeof raw.allowCancellation === "boolean" &&
    typeof raw.allowRescheduling === "boolean" &&
    typeof raw.cancellationMinutes === "number" &&
    Number.isInteger(raw.cancellationMinutes) &&
    raw.cancellationMinutes >= 0 &&
    typeof raw.reschedulingMinutes === "number" &&
    Number.isInteger(raw.reschedulingMinutes) &&
    raw.reschedulingMinutes >= 0
  );
}

function trackBusinessSemantics(
  entityName: string,
  record: Record<string, unknown>,
  lineNumber: number,
  state: BusinessSemanticState,
): void {
  const where = `${entityName} (línea ${lineNumber})`;
  switch (entityName) {
    case "Customer": {
      state.customers.set(String(record.id), record.active === true);
      return;
    }
    case "CustomerContact": {
      if (record.isPrimary !== true) return;
      const customerId = requireSemanticString(
        record.customerId,
        `${where}: customerId`,
        lineNumber,
      );
      const type = requireSemanticString(
        record.type,
        `${where}: type`,
        lineNumber,
      );
      if (type !== "phone" && type !== "email") {
        semanticError(`${where}: tipo de contacto no válido.`);
      }
      const key = contactTypeKey(customerId, type);
      if (state.primaryContactTypes.has(key)) {
        semanticError(
          `${where}: hay más de un contacto primario de tipo ${type} para el cliente.`,
        );
      }
      state.primaryContactTypes.add(key);
      if (type === "phone") state.customersWithPrimaryPhone.add(customerId);
      return;
    }
    case "StaffService": {
      const staffId = requireSemanticString(
        record.staffId,
        `${where}: staffId`,
        lineNumber,
      );
      const serviceId = requireSemanticString(
        record.serviceId,
        `${where}: serviceId`,
        lineNumber,
      );
      state.staffServicePairs.add(staffServicePairKey(staffId, serviceId));
      return;
    }
    case "Booking": {
      const id = requireSemanticString(record.id, `${where}: id`, lineNumber);
      const currency = requireSemanticString(
        record.currency,
        `${where}: currency`,
        lineNumber,
      ).trim();
      if (!isCompletePolicySnapshot(record.policySnapshot)) {
        semanticError(
          `${where}: policySnapshot debe ser un snapshot completo de política.`,
        );
      }
      const priceCents = record.priceCents;
      if (typeof priceCents !== "number" || !Number.isInteger(priceCents)) {
        semanticError(`${where}: priceCents debe ser entero.`);
      }
      state.bookings.set(id, {
        priceCents,
        currency,
        itemCount: 0,
        activePriceCents: 0,
        hasEnvelope: false,
        envelopeFromMs: null,
        envelopeUntilMs: null,
        minItemStartMs: null,
        maxItemEndMs: null,
        minAllocationFromMs: null,
        maxAllocationUntilMs: null,
        orders: new Set<number>(),
      });
      return;
    }
    case "BookingItem": {
      const id = requireSemanticString(record.id, `${where}: id`, lineNumber);
      const bookingId = requireSemanticString(
        record.bookingId,
        `${where}: bookingId`,
        lineNumber,
      );
      const booking = state.bookings.get(bookingId);
      if (!booking) {
        semanticError(`${where}: el item referencia una reserva inexistente.`);
      }
      const itemCurrency = requireSemanticString(
        record.currency,
        `${where}: currency`,
        lineNumber,
      ).trim();
      if (itemCurrency !== booking.currency) {
        semanticError(
          `${where}: la moneda del item no coincide con la de la reserva.`,
        );
      }
      requireSemanticString(
        record.serviceNameSnapshot,
        `${where}: serviceNameSnapshot`,
        lineNumber,
      );
      if (!isCompletePolicySnapshot(record.policySnapshot)) {
        semanticError(
          `${where}: policySnapshot debe ser un snapshot completo de política.`,
        );
      }
      const serviceId = requireSemanticString(
        record.serviceId,
        `${where}: serviceId`,
        lineNumber,
      );
      const staffId =
        typeof record.staffId === "string" && record.staffId.length > 0
          ? record.staffId
          : null;
      if (staffId !== null) {
        requireSemanticString(
          record.staffNameSnapshot,
          `${where}: staffNameSnapshot`,
          lineNumber,
        );
        if (!state.staffServicePairs.has(staffServicePairKey(staffId, serviceId))) {
          semanticError(
            `${where}: no existe StaffService para el par staff/servicio usado.`,
          );
        }
      }
      const startsMs = requireSemanticTimestamp(
        record.startsAt,
        `${where}: startsAt`,
        lineNumber,
      );
      const endsMs = requireSemanticTimestamp(
        record.endsAt,
        `${where}: endsAt`,
        lineNumber,
      );
      if (startsMs >= endsMs) {
        semanticError(
          `${where}: startsAt debe ser anterior a endsAt.`,
        );
      }
      const order = record.order;
      if (
        typeof order !== "number" ||
        !Number.isInteger(order)
      ) {
        semanticError(`${where}: order debe ser entero.`);
      }
      if (booking.orders.has(order)) {
        semanticError(`${where}: order duplicado en la reserva.`);
      }
      booking.orders.add(order);
      booking.itemCount += 1;
      booking.minItemStartMs =
        booking.minItemStartMs === null
          ? startsMs
          : Math.min(booking.minItemStartMs, startsMs);
      booking.maxItemEndMs =
        booking.maxItemEndMs === null
          ? endsMs
          : Math.max(booking.maxItemEndMs, endsMs);
      if (record.fulfillment !== "cancelled") {
        const itemPriceCents = record.priceCents;
        if (
          typeof itemPriceCents !== "number" ||
          !Number.isInteger(itemPriceCents)
        ) {
          semanticError(`${where}: priceCents debe ser entero.`);
        }
        booking.activePriceCents += itemPriceCents;
      }
      state.bookingItems.set(id, { bookingId, staffId, serviceId });
      return;
    }
    case "StaffAllocation": {
      const bookingId = requireSemanticString(
        record.bookingId,
        `${where}: bookingId`,
        lineNumber,
      );
      const booking = state.bookings.get(bookingId);
      if (!booking) {
        semanticError(
          `${where}: la asignación referencia una reserva inexistente.`,
        );
      }
      const occupiedFrom = requireSemanticTimestamp(
        record.occupiedFrom,
        `${where}: occupiedFrom`,
        lineNumber,
      );
      const occupiedUntil = requireSemanticTimestamp(
        record.occupiedUntil,
        `${where}: occupiedUntil`,
        lineNumber,
      );
      if (occupiedFrom >= occupiedUntil) {
        semanticError(
          `${where}: occupiedFrom debe ser anterior a occupiedUntil.`,
        );
      }
      booking.minAllocationFromMs =
        booking.minAllocationFromMs === null
          ? occupiedFrom
          : Math.min(booking.minAllocationFromMs, occupiedFrom);
      booking.maxAllocationUntilMs =
        booking.maxAllocationUntilMs === null
          ? occupiedUntil
          : Math.max(booking.maxAllocationUntilMs, occupiedUntil);
      if (record.bookingItemId !== null && record.bookingItemId !== undefined) {
        const itemId = requireSemanticString(
          record.bookingItemId,
          `${where}: bookingItemId`,
          lineNumber,
        );
        const item = state.bookingItems.get(itemId);
        if (!item) {
          semanticError(`${where}: bookingItemId no existe.`);
        }
        if (item.bookingId !== bookingId) {
          semanticError(
            `${where}: el item asignado pertenece a otra reserva.`,
          );
        }
        const allocationStaffId = requireSemanticString(
          record.staffId,
          `${where}: staffId`,
          lineNumber,
        );
        if (item.staffId !== null && item.staffId !== allocationStaffId) {
          semanticError(
            `${where}: el staff de la asignación no coincide con el item.`,
          );
        }
        if (
          item.staffId === null &&
          !state.staffServicePairs.has(
            staffServicePairKey(allocationStaffId, item.serviceId),
          )
        ) {
          semanticError(
            `${where}: no existe StaffService para el par staff/servicio asignado.`,
          );
        }
      }
      return;
    }
    case "BookingEnvelope": {
      const bookingId = requireSemanticString(
        record.bookingId,
        `${where}: bookingId`,
        lineNumber,
      );
      const booking = state.bookings.get(bookingId);
      if (!booking) {
        semanticError(
          `${where}: el envelope referencia una reserva inexistente.`,
        );
      }
      if (booking.hasEnvelope) {
        semanticError(`${where}: la reserva ya tiene otro envelope.`);
      }
      const fromMs = requireSemanticTimestamp(
        record.envelopeFrom,
        `${where}: envelopeFrom`,
        lineNumber,
      );
      const untilMs = requireSemanticTimestamp(
        record.envelopeUntil,
        `${where}: envelopeUntil`,
        lineNumber,
      );
      if (fromMs >= untilMs) {
        semanticError(
          `${where}: envelopeFrom debe ser anterior a envelopeUntil.`,
        );
      }
      if (
        typeof record.gapMinutes === "number" &&
        record.gapMinutes < 0
      ) {
        semanticError(`${where}: gapMinutes no puede ser negativo.`);
      }
      if (
        booking.minItemStartMs !== null &&
        fromMs > booking.minItemStartMs
      ) {
        semanticError(
          `${where}: envelopeFrom es posterior al inicio del primer item.`,
        );
      }
      if (booking.maxItemEndMs !== null && untilMs < booking.maxItemEndMs) {
        semanticError(
          `${where}: envelopeUntil es anterior al fin del último item.`,
        );
      }
      if (
        booking.minAllocationFromMs !== null &&
        fromMs > booking.minAllocationFromMs
      ) {
        semanticError(
          `${where}: envelopeFrom es posterior al inicio de la primera asignación.`,
        );
      }
      if (
        booking.maxAllocationUntilMs !== null &&
        untilMs < booking.maxAllocationUntilMs
      ) {
        semanticError(
          `${where}: envelopeUntil es anterior al fin de la última asignación.`,
        );
      }
      booking.hasEnvelope = true;
      booking.envelopeFromMs = fromMs;
      booking.envelopeUntilMs = untilMs;
      return;
    }
    case "BookingGap": {
      const bookingId = requireSemanticString(
        record.bookingId,
        `${where}: bookingId`,
        lineNumber,
      );
      const booking = state.bookings.get(bookingId);
      if (!booking) {
        semanticError(
          `${where}: el gap referencia una reserva inexistente.`,
        );
      }
      if (
        !booking.hasEnvelope ||
        booking.envelopeFromMs === null ||
        booking.envelopeUntilMs === null
      ) {
        semanticError(`${where}: el gap no tiene envelope en la reserva.`);
      }
      const startsMs = requireSemanticTimestamp(
        record.startsAt,
        `${where}: startsAt`,
        lineNumber,
      );
      const endsMs = requireSemanticTimestamp(
        record.endsAt,
        `${where}: endsAt`,
        lineNumber,
      );
      if (startsMs >= endsMs) {
        semanticError(`${where}: startsAt debe ser anterior a endsAt.`);
      }
      if (
        startsMs < booking.envelopeFromMs ||
        endsMs > booking.envelopeUntilMs
      ) {
        semanticError(
          `${where}: el gap queda fuera del envelope de la reserva.`,
        );
      }
      return;
    }
    default:
      return;
  }
}

function finalizeBusinessSemantics(state: BusinessSemanticState): void {
  for (const [customerId, active] of state.customers) {
    if (active && !state.customersWithPrimaryPhone.has(customerId)) {
      semanticError(
        "Hay un cliente activo sin teléfono primario en CustomerContact.",
      );
    }
  }
  for (const booking of state.bookings.values()) {
    if (booking.itemCount < 1) {
      semanticError("Hay una reserva sin ningún BookingItem.");
    }
    if (!booking.hasEnvelope) {
      semanticError("Hay una reserva sin BookingEnvelope.");
    }
    if (booking.activePriceCents !== booking.priceCents) {
      semanticError(
        "La suma de priceCents de los items no cancelados no coincide con Booking.priceCents.",
      );
    }
  }
}

/**
 * Valida completamente un paquete sin tocar la base de datos: manifiesto,
 * versión, checksums, conteos, campos prohibidos, tipos, claves primarias,
 * referencias, unicidad de claves naturales, invariantes semánticas del modelo
 * único y bytes/checksums de media.
 */
export async function validateBusinessImportPackage(
  reader: BusinessImportReader,
  limits: BusinessImportLimits = BUSINESS_IMPORT_LIMITS,
): Promise<ValidatedBusinessImportPackage> {
  const manifestBuffer = await readReaderFile(reader, "manifest.json", {
    maxBytes: limits.manifestBytes,
    code: "manifest_too_large",
    label: "El manifiesto",
  });
  const manifestChecksum = sha256Bytes(manifestBuffer);
  const manifest = parseBusinessExportManifest(
    manifestBuffer.toString("utf8"),
    limits,
  );

  const idSets = new Map<string, Set<string>>();
  const uniqueKeySets = new Map<string, Set<string>>();
  const mediaEntityRecords = new Map<
    string,
    { filename: string; mimeType: string; size: number }
  >();
  const entityCounts: Record<string, number> = {};
  let totalRecords = 0;
  const semantics: BusinessSemanticState = {
    customers: new Map(),
    primaryContactTypes: new Set(),
    customersWithPrimaryPhone: new Set(),
    staffServicePairs: new Set(),
    bookings: new Map(),
    bookingItems: new Map(),
  };

  for (const definition of BUSINESS_EXPORT_ENTITIES) {
    const entry = manifest.entities[definition.name];
    const pkSeen = new Set<string>();
    const selfReferences: Array<{ value: string; line: number }> = [];
    entityCounts[definition.name] = entry.count;
    totalRecords += entry.count;

    await forEachEntityRecordFromReader(
      reader,
      definition,
      entry,
      (record, lineNumber) => {
        const pkValues = definition.primaryKey.map((field) => record[field]);
        for (const value of pkValues) {
          if (
            value === null ||
            value === undefined ||
            (typeof value !== "string" && typeof value !== "number")
          ) {
            throw new BusinessImportError(
              "invalid_record",
              `${definition.name} (línea ${lineNumber}) tiene clave primaria incompleta.`,
            );
          }
        }
        const pkKey = JSON.stringify(pkValues);
        if (pkSeen.has(pkKey)) {
          throw new BusinessImportError(
            "duplicate_key",
            `Clave primaria duplicada en ${definition.name} (línea ${lineNumber}).`,
          );
        }
        pkSeen.add(pkKey);

        if (definition.singletonId !== undefined) {
          if (record.id !== definition.singletonId) {
            throw new BusinessImportError(
              "invalid_record",
              `${definition.name} debe tener id ${definition.singletonId}.`,
            );
          }
        }

        if (definition.primaryKey.length === 1) {
          let set = idSets.get(definition.name);
          if (!set) {
            set = new Set<string>();
            idSets.set(definition.name, set);
          }
          set.add(String(pkValues[0]));
        }

        for (const fields of definition.uniqueKeys ?? []) {
          const key = `${definition.name}:${fields.join(",")}`;
          let set = uniqueKeySets.get(key);
          if (!set) {
            set = new Set<string>();
            uniqueKeySets.set(key, set);
          }
          const tuple = compositeKeyOf(record, fields);
          if (set.has(tuple)) {
            throw new BusinessImportError(
              "duplicate_key",
              `Clave única duplicada en ${definition.name} (${fields.join(",")}) línea ${lineNumber}.`,
            );
          }
          set.add(tuple);
        }

        for (const reference of definition.references ?? []) {
          const value = record[reference.field];
          if (value === null || value === undefined) {
            if (!reference.optional) {
              throw new BusinessImportError(
                "invalid_reference",
                `${definition.name}.${reference.field} es obligatorio (línea ${lineNumber}).`,
              );
            }
            continue;
          }
          if (typeof value !== "string") {
            throw new BusinessImportError(
              "invalid_record",
              `${definition.name}.${reference.field} debe ser texto (línea ${lineNumber}).`,
            );
          }
          if (reference.entity === definition.name) {
            selfReferences.push({ value, line: lineNumber });
            continue;
          }
          const targetSet = idSets.get(reference.entity);
          if (!targetSet) {
            throw new BusinessImportError(
              "invalid_reference",
              `Referencia a entidad no disponible en ${definition.name}.${reference.field}.`,
            );
          }
          if (!targetSet.has(value)) {
            throw new BusinessImportError(
              "invalid_reference",
              `Referencia huérfana en ${definition.name}.${reference.field} (línea ${lineNumber}).`,
            );
          }
        }

        for (const composite of definition.compositeReferences ?? []) {
          const tuple = compositeKeyOf(record, composite.fields);
          const key = `${composite.entity}:${composite.targetFields.join(",")}`;
          const targetSet = uniqueKeySets.get(key);
          if (!targetSet || !targetSet.has(tuple)) {
            throw new BusinessImportError(
              "invalid_reference",
              `Referencia compuesta huérfana en ${definition.name} (línea ${lineNumber}).`,
            );
          }
        }

        if (definition.name === "MediaAsset") {
          const id = String(record.id);
          if (mediaEntityRecords.has(id)) {
            throw new BusinessImportError(
              "duplicate_key",
              `MediaAsset duplicado: ${id}.`,
            );
          }
          mediaEntityRecords.set(id, {
            filename: String(record.filename),
            mimeType: String(record.mimeType),
            size: Number(record.size),
          });
        }

        trackBusinessSemantics(
          definition.name,
          record,
          lineNumber,
          semantics,
        );
      },
      limits,
    );

    if (definition.name === "Customer") {
      const ownIds = idSets.get("Customer") ?? new Set<string>();
      for (const reference of selfReferences) {
        if (!ownIds.has(reference.value)) {
          throw new BusinessImportError(
            "invalid_reference",
            `Referencia huérfana en Customer.mergedIntoId (línea ${reference.line}).`,
          );
        }
      }
    }
  }

  finalizeBusinessSemantics(semantics);

  if (mediaEntityRecords.size !== manifest.media.count) {
    throw new BusinessImportError(
      "media_mismatch",
      "El número de MediaAsset no coincide con manifest.media.",
    );
  }
  const mediaItemsById = new Map<string, BusinessExportMediaItem>();
  let summedBytes = 0;
  for (const item of manifest.media.items) {
    const metadata = mediaEntityRecords.get(item.id);
    if (!metadata) {
      throw new BusinessImportError(
        "media_mismatch",
        `El elemento de media ${item.id} no existe en la entidad MediaAsset.`,
      );
    }
    if (
      metadata.filename !== item.filename ||
      metadata.mimeType !== item.mimeType ||
      metadata.size !== item.size
    ) {
      throw new BusinessImportError(
        "media_mismatch",
        `Los metadatos de media no coinciden para ${item.id}.`,
      );
    }
    const bytes = await readReaderFile(reader, item.file, {
      maxBytes: limits.mediaFileBytes,
      code: "media_too_large",
      label: `El fichero de media ${item.id}`,
    });
    if (bytes.length !== item.size) {
      throw new BusinessImportError(
        "media_mismatch",
        `El tamaño del fichero de media no coincide para ${item.id}.`,
      );
    }
    if (sha256Bytes(bytes) !== item.checksum) {
      throw new BusinessImportError(
        "checksum_mismatch",
        `Checksum de media no coincide para ${item.id}.`,
      );
    }
    summedBytes += bytes.length;
    if (summedBytes > limits.mediaTotalBytes) {
      throw new BusinessImportError(
        "media_too_large",
        `La media total supera el máximo permitido (${limits.mediaTotalBytes} bytes).`,
      );
    }
    mediaItemsById.set(item.id, item);
  }
  if (summedBytes !== manifest.media.totalBytes) {
    throw new BusinessImportError(
      "media_mismatch",
      "Los bytes totales de media no coinciden con el manifiesto.",
    );
  }

  return {
    manifest,
    manifestChecksum,
    entityCounts,
    totalRecords,
    mediaItemsById,
  };
}

// ---------------------------------------------------------------------------
// Importación transaccional
// ---------------------------------------------------------------------------

async function findNonEmptyEntityTables(
  db: DbClient,
): Promise<string[]> {
  const nonEmpty: string[] = [];
  for (const definition of BUSINESS_EXPORT_ENTITIES) {
    const rows = await db.$queryRawUnsafe<Array<{ present: boolean }>>(
      `SELECT EXISTS(SELECT 1 FROM "${definition.table}" LIMIT 1) AS "present"`,
    );
    if (rows[0]?.present) nonEmpty.push(definition.name);
  }
  return nonEmpty;
}

const TRUNCATE_TABLES_SQL = `TRUNCATE TABLE ${BUSINESS_EXPORT_ENTITIES.map(
  (definition) => `"${definition.table}"`,
).join(", ")} RESTART IDENTITY CASCADE`;

function sqlValue(
  info: { kind: string; type: string },
  value: unknown,
  index: number,
  dateOnly: boolean,
): { placeholder: string; value: unknown } {
  const placeholder = `$${index}`;
  if (info.kind === "enum") {
    return { placeholder: `${placeholder}::"${info.type}"`, value };
  }
  if (info.type === "Json") {
    return {
      placeholder: `${placeholder}::jsonb`,
      value: value === null ? null : JSON.stringify(value),
    };
  }
  if (info.type === "DateTime") {
    return {
      placeholder: `${placeholder}::${dateOnly ? "date" : "timestamptz"}`,
      value,
    };
  }
  return { placeholder, value };
}

async function insertEntityRecord(
  tx: Prisma.TransactionClient,
  definition: BusinessEntityDefinition,
  record: Record<string, unknown>,
  extra?: { columns: string[]; values: unknown[] },
): Promise<void> {
  const columns = getBusinessEntityColumns(definition);
  const columnInfo = getBusinessEntityColumnInfo(definition);
  const physicalColumns = [
    ...columns.map((column) => `"${definition.columnMap?.[column] ?? column}"`),
    ...(extra?.columns ?? []).map((column) => `"${column}"`),
  ];
  const placeholderParts: string[] = [];
  const params: unknown[] = [];
  let index = 1;
  for (const column of columns) {
    const info = columnInfo[column];
    const encoded = sqlValue(
      info,
      record[column] === undefined ? null : record[column],
      index,
      isBusinessDateOnlyField(definition, column),
    );
    placeholderParts.push(encoded.placeholder);
    params.push(encoded.value);
    index += 1;
  }
  for (const value of extra?.values ?? []) {
    placeholderParts.push(`$${index}`);
    params.push(value);
    index += 1;
  }
  const sql = `INSERT INTO "${definition.table}" (${physicalColumns.join(", ")}) VALUES (${placeholderParts.join(", ")})`;
  await tx.$executeRawUnsafe(sql, ...params);
}

async function readMediaBytes(
  reader: BusinessImportReader,
  item: BusinessExportMediaItem,
): Promise<Buffer> {
  const bytes = await readReaderFile(reader, item.file, {
    maxBytes: BUSINESS_IMPORT_LIMITS.mediaFileBytes,
    code: "media_too_large",
    label: `El fichero de media ${item.id}`,
  });
  if (bytes.length !== item.size) {
    throw new BusinessImportError(
      "media_mismatch",
      `El tamaño del fichero de media no coincide para ${item.id}.`,
    );
  }
  if (sha256Bytes(bytes) !== item.checksum) {
    throw new BusinessImportError(
      "checksum_mismatch",
      `Checksum de media no coincide para ${item.id}.`,
    );
  }
  return bytes;
}

async function verifyMediaAgainstManifest(
  db: DbClient,
  manifest: BusinessExportManifest,
): Promise<void> {
  const delegate = entityDelegate(db, {
    name: "MediaAsset",
    model: "MediaAsset",
    table: "MediaAsset",
    primaryKey: ["id"],
    excludeFields: ["data"],
  });
  const rows = await delegate.findMany({
    select: {
      id: true,
      filename: true,
      mimeType: true,
      size: true,
      data: true,
    },
    orderBy: [{ id: "asc" }],
  });
  if (rows.length !== manifest.media.count) {
    throw new BusinessImportError(
      "post_import_mismatch",
      "El número de MediaAsset importados no coincide con el manifiesto.",
    );
  }
  const itemsById = new Map(manifest.media.items.map((item) => [item.id, item]));
  let totalBytes = 0;
  for (const row of rows) {
    const id = String(row.id);
    const item = itemsById.get(id);
    if (!item) {
      throw new BusinessImportError(
        "post_import_mismatch",
        `MediaAsset importado no declarado en el manifiesto: ${id}.`,
      );
    }
    const raw = row.data;
    if (!(raw instanceof Uint8Array)) {
      throw new BusinessImportError(
        "post_import_mismatch",
        `MediaAsset ${id} importado sin bytes.`,
      );
    }
    const bytes = Buffer.from(raw);
    if (
      bytes.length !== item.size ||
      sha256Bytes(bytes) !== item.checksum ||
      String(row.filename) !== item.filename ||
      String(row.mimeType) !== item.mimeType ||
      Number(row.size) !== item.size
    ) {
      throw new BusinessImportError(
        "post_import_mismatch",
        `MediaAsset ${id} no coincide tras la importación.`,
      );
    }
    totalBytes += bytes.length;
  }
  if (totalBytes !== manifest.media.totalBytes) {
    throw new BusinessImportError(
      "post_import_mismatch",
      "Los bytes totales de media no coinciden tras la importación.",
    );
  }
}

async function verifyPostImportDigests(
  db: DbClient,
  manifest: BusinessExportManifest,
): Promise<void> {
  for (const definition of BUSINESS_EXPORT_ENTITIES) {
    const digest = await computeEntityDigest(db, definition);
    const expected = manifest.entities[definition.name];
    if (digest.count !== expected.count || digest.checksum !== expected.checksum) {
      throw new BusinessImportError(
        "post_import_mismatch",
        `La entidad ${definition.name} no coincide tras la importación (conteo/checksum).`,
      );
    }
  }
  await verifyMediaAgainstManifest(db, manifest);
}

async function insertValidatedPackage(
  tx: Prisma.TransactionClient,
  reader: BusinessImportReader,
  validated: ValidatedBusinessImportPackage,
): Promise<void> {
  const { manifest, mediaItemsById } = validated;
  for (const definition of BUSINESS_EXPORT_ENTITIES) {
    const entry = manifest.entities[definition.name];

    // Defensa: si alguna versión de la BD mantuviera un trigger que crea
    // CustomerContact al insertar Customer, limpiamos esas filas generadas
    // antes de importar los contactos exportados para conservar IDs y
    // timestamps exactos. En el modelo único CustomerContact es la autoridad.
    if (definition.name === "CustomerContact") {
      await tx.$executeRawUnsafe(`DELETE FROM "CustomerContact"`);
    }

    const pendingCustomerMerges: Array<{ id: string; mergedIntoId: string }> = [];

    await forEachEntityRecordFromReader(
      reader,
      definition,
      entry,
      async (record) => {
        if (definition.name === "Customer") {
          const mergedIntoId = record.mergedIntoId;
          if (typeof mergedIntoId === "string" && mergedIntoId.length > 0) {
            pendingCustomerMerges.push({
              id: String(record.id),
              mergedIntoId,
            });
            await insertEntityRecord(tx, definition, {
              ...record,
              mergedIntoId: null,
            });
            return;
          }
        }

        if (definition.name === "MediaAsset") {
          const id = String(record.id);
          const item = mediaItemsById.get(id);
          if (!item) {
            throw new BusinessImportError(
              "media_mismatch",
              `MediaAsset ${id} no tiene fichero de media en el manifiesto.`,
            );
          }
          const bytes = await readMediaBytes(reader, item);
          await insertEntityRecord(tx, definition, record, {
            columns: ["data"],
            values: [bytes],
          });
          return;
        }

        await insertEntityRecord(tx, definition, record);
      },
    );

    if (definition.name === "Customer" && pendingCustomerMerges.length > 0) {
      for (const update of pendingCustomerMerges) {
        await tx.$executeRawUnsafe(
          `UPDATE "Customer" SET "mergedIntoId" = $1 WHERE "id" = $2`,
          update.mergedIntoId,
          update.id,
        );
      }
    }
  }
}

function buildImportSummary(input: {
  validated: ValidatedBusinessImportPackage;
  dryRun: boolean;
  replaced: boolean;
  auditEventId: string | null;
}): BusinessImportSummary {
  const { validated } = input;
  return {
    ok: true,
    dryRun: input.dryRun,
    replaced: input.replaced,
    manifestVersion: validated.manifest.manifestVersion,
    exportedAt: validated.manifest.exportedAt,
    entityCounts: validated.entityCounts,
    mediaCount: validated.manifest.media.count,
    verifiedEntities: BUSINESS_EXPORT_ENTITIES.length,
    verifiedMedia: validated.manifest.media.count,
    manifestChecksum: validated.manifestChecksum,
    auditEventId: input.auditEventId,
  };
}

/**
 * Importa un paquete portable validado. No escribe nada en `dryRun`. En modo
 * escritura exige base vacía o `replace: true` con `confirmed: true`; todo el
 * proceso (truncate opcional, inserciones, verificación de checksums/conteos y
 * auditoría) ocurre en una única transacción con rollback ante cualquier error.
 */
export async function importBusinessData(
  input: ImportBusinessDataInput,
): Promise<BusinessImportSummary> {
  if (!input.actorUserId && !input.system) {
    throw new BusinessImportError(
      "actor_required",
      "Indica actorUserId con permiso settings.manage o el modo system de operación.",
    );
  }
  const dryRun = input.dryRun === true;
  const replace = input.replace === true;
  const db = input.db ?? prisma;
  const now = input.now ?? new Date();

  if (input.actorUserId) {
    await requireUserPermission(db, input.actorUserId, "settings.manage");
  }

  const validated = await validateBusinessImportPackage(input.reader);

  if (!dryRun && replace && input.confirmed !== true) {
    throw new BusinessImportError(
      "confirmation_required",
      "La importación con --replace requiere confirmación explícita (--yes/OPS_CONFIRM).",
    );
  }

  if (dryRun) {
    const nonEmpty = await findNonEmptyEntityTables(db);
    if (nonEmpty.length > 0 && !replace) {
      throw new BusinessImportError(
        "target_not_empty",
        `La base de destino no está vacía (${nonEmpty.slice(0, 5).join(", ")}${nonEmpty.length > 5 ? ", …" : ""}). Usa --replace confirmado.`,
      );
    }
    return buildImportSummary({
      validated,
      dryRun: true,
      replaced: false,
      auditEventId: null,
    });
  }

  return db.$transaction(
    async (tx) => {
      const actor = input.actorUserId
        ? await actorForUser(tx, input.actorUserId)
        : systemAuditActor(input.systemChannel ?? "cli");

      const nonEmpty = await findNonEmptyEntityTables(tx);
      if (nonEmpty.length > 0 && !replace) {
        throw new BusinessImportError(
          "target_not_empty",
          `La base de destino no está vacía (${nonEmpty.slice(0, 5).join(", ")}${nonEmpty.length > 5 ? ", …" : ""}). Usa --replace confirmado.`,
        );
      }
      if (replace) {
        // TRUNCATE ... CASCADE limpia también tablas excluidas que dependen de
        // entidades del negocio (tokens, outbox, ledgers de privacidad, etc.).
        await tx.$executeRawUnsafe(TRUNCATE_TABLES_SQL);
      }

      await insertValidatedPackage(tx, input.reader, validated);
      await verifyPostImportDigests(tx, validated.manifest);

      const counts = Object.fromEntries(
        Object.entries(validated.manifest.entities).map(([name, entry]) => [
          name,
          entry.count,
        ]),
      );
      const totalRecords = Object.values(counts).reduce(
        (sum, count) => sum + count,
        0,
      );

      const audit = await writeAuditEvent(tx, {
        eventType: AUDIT_EVENT_TYPES.businessImported,
        entityType: "Business",
        entityId: "business",
        actor,
        reason: "Importación portable de datos del negocio",
        newValues: {
          manifestVersion: validated.manifest.manifestVersion,
          entityCounts: formatAuditEntityCounts(counts),
          mediaCount: validated.manifest.media.count,
          fileHash: validated.manifestChecksum,
          mode: replace ? "replace" : "empty",
          count: totalRecords,
        },
        customerVisible: false,
        createdAt: now,
      });

      return buildImportSummary({
        validated,
        dryRun: false,
        replaced: replace,
        auditEventId: audit.id,
      });
    },
    {
      timeout: 180_000,
      maxWait: 20_000,
    },
  );
}
