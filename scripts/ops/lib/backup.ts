import { spawnSync } from "node:child_process";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID,
  scryptSync,
} from "node:crypto";
import {
  closeSync,
  createReadStream,
  createWriteStream,
  existsSync,
  openSync,
  readFileSync,
  readSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { basename } from "node:path";
import { Writable } from "node:stream";
import { pipeline } from "node:stream/promises";

import { isPlaceholderSecret } from "./env";
import type { EnvRecord } from "./report";

export const BACKUP_MAGIC = Buffer.from("BCBK1", "ascii");
export const BACKUP_ENCRYPTION_ALGO = "aes-256-gcm";
export const MIN_BACKUP_ENCRYPTION_KEY_LENGTH = 16;
export const PG_TOOL_PROBE_TIMEOUT_MS = 5_000;
export const PG_DUMP_TIMEOUT_MS = 30 * 60_000;
export const PG_RESTORE_LIST_TIMEOUT_MS = 60_000;

export function formatBackupTimestamp(date: Date): string {
  const iso = date.toISOString();
  return `${iso.slice(0, 10).replaceAll("-", "")}-${iso
    .slice(11, 19)
    .replaceAll(":", "")}`;
}

export function backupFileName(
  timestamp: string,
  encrypted: boolean,
): string {
  return `booking-core-${timestamp}.dump${encrypted ? ".enc" : ""}`;
}

export function validateBackupEncryptionKey(
  key: string | undefined,
): { ok: boolean; key: string | null; error: string | null } {
  const trimmed = key?.trim() ?? "";
  if (!trimmed) return { ok: true, key: null, error: null };
  if (trimmed.length < MIN_BACKUP_ENCRYPTION_KEY_LENGTH) {
    return {
      ok: false,
      key: null,
      error: `BACKUP_ENCRYPTION_KEY debe tener al menos ${MIN_BACKUP_ENCRYPTION_KEY_LENGTH} caracteres.`,
    };
  }
  if (isPlaceholderSecret(trimmed)) {
    return {
      ok: false,
      key: null,
      error: "BACKUP_ENCRYPTION_KEY contiene un placeholder conocido sin sustituir.",
    };
  }
  return { ok: true, key: trimmed, error: null };
}

export interface PgUrlParts {
  hostname: string;
  port: string;
  database: string;
  username: string;
  password: string;
}

export function parsePostgresUrl(url: string): PgUrlParts {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("URL PostgreSQL no válida.");
  }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error("URL PostgreSQL no válida.");
  }
  const database = parsed.pathname.replace(/^\//, "");
  if (!parsed.hostname || !database) {
    throw new Error("URL PostgreSQL no válida.");
  }
  return {
    hostname: parsed.hostname,
    port: parsed.port || "5432",
    database: decodeURIComponent(database),
    username: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
  };
}

/** Devuelve una URL sin contraseña para argumentos y el PGPASSWORD por entorno. */
export function pgConnectionArg(url: string): {
  arg: string;
  pgEnv: Record<string, string>;
} {
  const parsed = parsePostgresUrl(url);
  const safe = new URL(url);
  safe.password = "";
  const pgEnv: Record<string, string> = {};
  if (parsed.password) pgEnv.PGPASSWORD = parsed.password;
  return { arg: safe.toString(), pgEnv };
}

export function buildPgDumpArgs(input: {
  dbnameArg: string;
  file?: string | null;
}): string[] {
  const args = [
    "--dbname",
    input.dbnameArg,
    "--format=custom",
    "--no-owner",
    "--no-privileges",
  ];
  if (input.file) args.push("--file", input.file);
  return args;
}

export function buildPgRestoreArgs(input: {
  dbnameArg: string;
  file: string;
}): string[] {
  return [
    "--dbname",
    input.dbnameArg,
    // --single-transaction garantiza rollback completo si falla cualquier
    // objeto a mitad del restore. Es compatible con --clean --if-exists y con
    // el dump custom sin -j (no usamos restauración paralela). No usamos
    // --create-db de pg_restore: la base destino se crea antes con
    // ensureTargetDatabase/--create-db, por lo que todo el contenido del dump
    // (incluidas extensiones/objetos) queda dentro de la transacción.
    // Matiz de versión: con --single-transaction cualquier error aborta la
    // transacción completa; hay que usar pg_restore alineado con el servidor
    // (p. ej. postgresql-client-16 para PostgreSQL 16). Un dump de pg_dump 18
    // con `SET transaction_timeout` contra PostgreSQL 16 no se puede restaurar
    // con --single-transaction aunque el error sea no fatal sin esta opción.
    "--clean",
    "--if-exists",
    "--single-transaction",
    "--no-owner",
    "--no-privileges",
    input.file,
  ];
}

export interface RestoreStderrSummary {
  unexpectedErrors: string[];
  benignLines: string[];
  toleratedError: boolean;
  transactionTimeout: boolean;
}

/**
 * Errores conocidos y estrictamente acotados que se toleran al restaurar:
 *
 * 1. `pg_dump` 18 contra PostgreSQL 16 emite `SET transaction_timeout = 0;`
 *    que el servidor 16 no reconoce: `pg_restore` lo reporta como error de
 *    sentencia. Solo se acepta la línea exacta, anclada al inicio y fin.
 * 2. `does not exist, skipping` de operaciones DROP con `--if-exists`: solo se
 *    acepta la forma exacta `pg_restore: error: [could not execute query:
 *    ERROR: ]<objeto> "..." does not exist, skipping`, sin texto adicional.
 *
 * Cualquier otra línea de error (o una frase benigna dentro de un error más
 * largo) se considera error real y aborta el restore.
 */
const TRANSACTION_TIMEOUT_ERROR_PATTERN =
  /^(?:pg_restore:\s*error:\s*could not execute query:\s*)?ERROR:\s+unrecognized configuration parameter "transaction_timeout"\s*$/i;
const DOES_NOT_EXIST_SKIPPING_PATTERN =
  /^pg_restore:\s*error:\s*(?:could not execute query:\s*ERROR:\s+)?[a-z][a-z_ ]{0,24} "[^"]{1,200}" does not exist, skipping\s*$/i;

export function isTransactionTimeoutRestoreErrorLine(line: string): boolean {
  return TRANSACTION_TIMEOUT_ERROR_PATTERN.test(line.trim());
}

export function isBenignRestoreErrorLine(line: string): boolean {
  const trimmed = line.trim();
  return (
    TRANSACTION_TIMEOUT_ERROR_PATTERN.test(trimmed) ||
    DOES_NOT_EXIST_SKIPPING_PATTERN.test(trimmed)
  );
}

export function summarizeRestoreStderr(stderr: string): RestoreStderrSummary {
  const lines = stderr.split(/\r?\n/).filter((line) => line.trim().length > 0);
  const errorLines = lines.filter((line) =>
    /pg_restore:\s*error:|(^|\s)(ERROR|FATAL):/i.test(line),
  );
  const unexpectedErrors: string[] = [];
  const benignLines: string[] = [];
  for (const line of errorLines) {
    if (isBenignRestoreErrorLine(line)) {
      benignLines.push(line);
    } else {
      unexpectedErrors.push(line);
    }
  }
  return {
    unexpectedErrors,
    benignLines,
    toleratedError: benignLines.length > 0 && unexpectedErrors.length === 0,
    transactionTimeout: benignLines.some(isTransactionTimeoutRestoreErrorLine),
  };
}

export interface RestoreProcessEvaluation {
  ok: boolean;
  code: "restore_failed" | "pg_client_server_mismatch" | null;
  summary: RestoreStderrSummary;
}

/**
 * Evalúa el resultado de `pg_restore`. Con `singleTransaction: true`
 * (`--single-transaction`, que usa siempre `buildPgRestoreArgs`), cualquier
 * error aborta y revierte TODA la transacción: nunca se declara éxito con
 * status != 0 aunque stderr solo contenga líneas "benignas" como
 * `SET transaction_timeout` (pg18 contra PG16). Sin `--single-transaction` se
 * conserva la tolerancia acotada para el caso benigno.
 */
export function restoreProcessSucceeded(input: {
  status: number | null;
  stderr: string;
  singleTransaction?: boolean;
}): RestoreProcessEvaluation {
  const summary = summarizeRestoreStderr(input.stderr);
  if (summary.unexpectedErrors.length > 0) {
    return { ok: false, code: "restore_failed", summary };
  }
  if (input.status === 0) return { ok: true, code: null, summary };
  if (input.status === null) {
    return { ok: false, code: "restore_failed", summary };
  }
  if (input.singleTransaction === true) {
    return {
      ok: false,
      code: summary.transactionTimeout
        ? "pg_client_server_mismatch"
        : "restore_failed",
      summary,
    };
  }
  if (summary.benignLines.length > 0) {
    return { ok: true, code: null, summary };
  }
  return { ok: false, code: "restore_failed", summary };
}

export async function computeSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

export interface BackupChecksumResult {
  status: "verified" | "missing" | "mismatch" | "malformed";
  checksumPath: string;
  expectedSha256: string | null;
  actualSha256: string | null;
  message: string;
}

/**
 * Verifica `<backup>.sha256` si existe. Un archivo ausente no invalida el
 * backup (compatibilidad con copias legítimas antiguas), pero se informa como
 * `missing` para no afirmar que la integridad está verificada. Un archivo
 * existente malformado o un hash que no coincide sí abortan el restore.
 */
export async function verifyBackupChecksum(
  filePath: string,
): Promise<BackupChecksumResult> {
  const checksumPath = `${filePath}.sha256`;
  if (!existsSync(checksumPath)) {
    return {
      status: "missing",
      checksumPath,
      expectedSha256: null,
      actualSha256: null,
      message:
        "No existe archivo .sha256 junto al backup; la integridad no está verificada por checksum.",
    };
  }
  let content: string;
  try {
    content = readFileSync(checksumPath, "utf8");
  } catch {
    return {
      status: "malformed",
      checksumPath,
      expectedSha256: null,
      actualSha256: null,
      message: "No se pudo leer el archivo .sha256 del backup.",
    };
  }
  const lines = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length !== 1) {
    return {
      status: "malformed",
      checksumPath,
      expectedSha256: null,
      actualSha256: null,
      message:
        "El archivo .sha256 está malformado: debe contener una única línea <sha256>  <archivo>.",
    };
  }
  const match = /^([0-9a-fA-F]{64})(?:\s+\*?(.+))?$/.exec(lines[0] ?? "");
  if (!match?.[1]) {
    return {
      status: "malformed",
      checksumPath,
      expectedSha256: null,
      actualSha256: null,
      message:
        "El archivo .sha256 está malformado: el hash no es SHA-256 hexadecimal.",
    };
  }
  const expectedSha256 = match[1].toLowerCase();
  const listedFile = match[2]?.trim();
  if (listedFile && listedFile !== basename(filePath)) {
    return {
      status: "malformed",
      checksumPath,
      expectedSha256,
      actualSha256: null,
      message:
        "El archivo .sha256 está malformado: el nombre de archivo no coincide con el backup.",
    };
  }
  let actualSha256: string;
  try {
    actualSha256 = (await computeSha256(filePath)).toLowerCase();
  } catch {
    return {
      status: "malformed",
      checksumPath,
      expectedSha256,
      actualSha256: null,
      message: "No se pudo calcular el SHA-256 del backup.",
    };
  }
  if (actualSha256 !== expectedSha256) {
    return {
      status: "mismatch",
      checksumPath,
      expectedSha256,
      actualSha256,
      message:
        "El SHA-256 del backup no coincide con el archivo .sha256; restauración abortada.",
    };
  }
  return {
    status: "verified",
    checksumPath,
    expectedSha256,
    actualSha256,
    message: "SHA-256 del backup verificado contra .sha256.",
  };
}

export async function writeSha256File(
  filePath: string,
): Promise<{ sha256: string; checksumPath: string }> {
  const sha256 = await computeSha256(filePath);
  const checksumPath = `${filePath}.sha256`;
  writeFileSync(checksumPath, `${sha256}  ${basename(filePath)}\n`, {
    mode: 0o600,
  });
  return { sha256, checksumPath };
}

function encryptionHeaderLength(): number {
  // magic (5) + salt (16) + iv (12) + auth tag (16)
  return BACKUP_MAGIC.length + 16 + 12 + 16;
}

interface EncryptionHeader {
  salt: Buffer;
  iv: Buffer;
  authTag: Buffer;
}

function readEncryptionHeader(inputPath: string): EncryptionHeader {
  const headerLength = encryptionHeaderLength();
  const fd = openSync(inputPath, "r");
  let header: Buffer;
  try {
    header = Buffer.alloc(headerLength);
    const bytesRead = readSync(fd, header, 0, headerLength, 0);
    if (
      bytesRead < headerLength ||
      !header.subarray(0, BACKUP_MAGIC.length).equals(BACKUP_MAGIC)
    ) {
      throw new Error("El archivo no tiene el formato de backup cifrado.");
    }
  } finally {
    closeSync(fd);
  }
  let offset = BACKUP_MAGIC.length;
  const salt = Buffer.from(header.subarray(offset, offset + 16));
  offset += 16;
  const iv = Buffer.from(header.subarray(offset, offset + 12));
  offset += 12;
  const authTag = Buffer.from(header.subarray(offset, offset + 16));
  return { salt, iv, authTag };
}

export async function encryptFileWithPassphrase(
  inputPath: string,
  outputPath: string,
  passphrase: string,
): Promise<void> {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = scryptSync(passphrase, salt, 32);
  const cipher = createCipheriv(BACKUP_ENCRYPTION_ALGO, key, iv);
  const tempCipherPath = `${outputPath}.cipher-${randomUUID()}`;
  try {
    await pipeline(
      createReadStream(inputPath),
      cipher,
      createWriteStream(tempCipherPath, { mode: 0o600 }),
    );
    const authTag = cipher.getAuthTag();
    const header = Buffer.concat([BACKUP_MAGIC, salt, iv, authTag]);
    const out = createWriteStream(outputPath, { mode: 0o600 });
    out.write(header);
    await pipeline(createReadStream(tempCipherPath), out);
  } finally {
    try {
      unlinkSync(tempCipherPath);
    } catch {
      // El temporal puede no existir si falló antes de crearse.
    }
  }
}

export async function decryptFileWithPassphrase(
  inputPath: string,
  outputPath: string,
  passphrase: string,
): Promise<void> {
  const header = readEncryptionHeader(inputPath);
  const headerLength = encryptionHeaderLength();
  const key = scryptSync(passphrase, header.salt, 32);
  const decipher = createDecipheriv(
    BACKUP_ENCRYPTION_ALGO,
    key,
    header.iv,
  );
  decipher.setAuthTag(header.authTag);
  try {
    await pipeline(
      createReadStream(inputPath, { start: headerLength }),
      decipher,
      createWriteStream(outputPath, { mode: 0o600 }),
    );
  } catch (error) {
    try {
      unlinkSync(outputPath);
    } catch {
      // Nada que limpiar si no llegó a crearse.
    }
    throw error;
  }
}

/**
 * Comprueba cabecera BCBK1 y autenticación GCM sin escribir texto plano en
 * disco (los chunks descifrados se descartan en memoria). Se usa en
 * `ops:restore --dry-run`.
 */
export async function authenticateEncryptedBackupFile(
  inputPath: string,
  passphrase: string,
): Promise<void> {
  const header = readEncryptionHeader(inputPath);
  const headerLength = encryptionHeaderLength();
  if (statSync(inputPath).size <= headerLength) {
    throw new Error("El archivo cifrado no contiene datos.");
  }
  const key = scryptSync(passphrase, header.salt, 32);
  const decipher = createDecipheriv(
    BACKUP_ENCRYPTION_ALGO,
    key,
    header.iv,
  );
  decipher.setAuthTag(header.authTag);
  await pipeline(
    createReadStream(inputPath, { start: headerLength }),
    decipher,
    new Writable({
      write(_chunk, _encoding, callback) {
        callback();
      },
    }),
  );
}

export function isEncryptedBackupFile(filePath: string): boolean {
  const header = Buffer.alloc(BACKUP_MAGIC.length);
  let fd: number;
  try {
    fd = openSync(filePath, "r");
  } catch {
    return false;
  }
  try {
    const bytesRead = readSync(fd, header, 0, header.length, 0);
    return bytesRead === header.length && header.equals(BACKUP_MAGIC);
  } finally {
    closeSync(fd);
  }
}

export interface RestoreConfirmationInput {
  targetUrl: string;
  activeDatabaseUrl?: string | null;
  directDatabaseUrl?: string | null;
  yes: boolean;
  confirm?: string | null;
  replaceActive: boolean;
}

export interface RestoreGuardError {
  code: string;
  message: string;
}

export interface RestoreConfirmationResult {
  ok: boolean;
  targetDatabase: string | null;
  sameAsActive: boolean;
  matchedActiveUrls: Array<"DATABASE_URL" | "DIRECT_URL">;
  errors: RestoreGuardError[];
}

export function databaseNameFromUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    const name = parsed.pathname.replace(/^\//, "");
    return name.length > 0 ? decodeURIComponent(name) : null;
  } catch {
    return null;
  }
}

export function databasesEqual(left: string, right: string): boolean {
  try {
    const a = parsePostgresUrl(left);
    const b = parsePostgresUrl(right);
    return (
      a.hostname.toLowerCase() === b.hostname.toLowerCase() &&
      a.port === b.port &&
      a.database === b.database
    );
  } catch {
    return false;
  }
}

const RESERVED_DATABASES = new Set(["postgres", "template0", "template1"]);

export function validateRestoreConfirmation(
  input: RestoreConfirmationInput,
): RestoreConfirmationResult {
  const errors: RestoreGuardError[] = [];
  let targetDatabase: string | null = null;
  try {
    targetDatabase = parsePostgresUrl(input.targetUrl).database;
  } catch {
    targetDatabase = null;
  }
  if (!targetDatabase) {
    errors.push({
      code: "target_url_invalid",
      message: "La URL de la base de destino no es válida.",
    });
  } else if (RESERVED_DATABASES.has(targetDatabase)) {
    errors.push({
      code: "target_database_reserved",
      message: "No se permite restaurar sobre una base de sistema de PostgreSQL.",
    });
  }
  const matchedActiveUrls: Array<"DATABASE_URL" | "DIRECT_URL"> = [];
  const activeCandidates: Array<{
    label: "DATABASE_URL" | "DIRECT_URL";
    url: string | null;
  }> = [
    { label: "DATABASE_URL", url: input.activeDatabaseUrl?.trim() || null },
    { label: "DIRECT_URL", url: input.directDatabaseUrl?.trim() || null },
  ];
  for (const candidate of activeCandidates) {
    if (
      candidate.url &&
      !matchedActiveUrls.includes(candidate.label) &&
      databasesEqual(input.targetUrl, candidate.url)
    ) {
      matchedActiveUrls.push(candidate.label);
    }
  }
  const sameAsActive = matchedActiveUrls.length > 0;
  if (!input.yes) {
    errors.push({
      code: "confirmation_flag_missing",
      message:
        "Falta --yes: la restauración requiere confirmación explícita.",
    });
  }
  const confirm = input.confirm?.trim() ?? "";
  if (!confirm) {
    errors.push({
      code: "confirmation_token_missing",
      message:
        "Falta --confirm <base> u OPS_CONFIRM=<base> con el nombre exacto de la base de destino.",
    });
  } else if (targetDatabase && confirm !== targetDatabase) {
    errors.push({
      code: "confirmation_token_mismatch",
      message:
        "La confirmación no coincide con el nombre de la base de destino.",
    });
  }
  if (sameAsActive && !input.replaceActive) {
    errors.push({
      code: "active_database_without_replace_flag",
      message: `La base de destino coincide con ${matchedActiveUrls.join(" y ")}; añade --replace-active tras una ventana de mantenimiento autorizada.`,
    });
  }
  return {
    ok: errors.length === 0,
    targetDatabase,
    sameAsActive,
    matchedActiveUrls,
    errors,
  };
}

export type PgToolKind = "pg_dump" | "pg_restore";

export function pgToolBinary(kind: PgToolKind, env: EnvRecord): string {
  if (kind === "pg_dump") return env.PG_DUMP_BIN?.trim() || "pg_dump";
  return env.PG_RESTORE_BIN?.trim() || "pg_restore";
}

export interface PgToolProbe {
  ok: boolean;
  binary: string;
  version: string | null;
  error: string | null;
}

export function probePgTool(
  binary: string,
  options: { timeoutMs?: number } = {},
): PgToolProbe {
  const timeoutMs = options.timeoutMs ?? PG_TOOL_PROBE_TIMEOUT_MS;
  const result = spawnSync(binary, ["--version"], {
    encoding: "utf8",
    timeout: timeoutMs,
    maxBuffer: 256 * 1024,
  });
  if (result.error) {
    const errorCode =
      typeof result.error === "object" && "code" in result.error
        ? String((result.error as { code?: unknown }).code ?? "")
        : "";
    const timedOut =
      errorCode === "ETIMEDOUT" || /timed?\s*out/i.test(result.error.message);
    return {
      ok: false,
      binary,
      version: null,
      error: timedOut
        ? "Tiempo de espera agotado al ejecutar la herramienta."
        : result.error.message.slice(0, 200),
    };
  }
  if (result.status !== 0) {
    return {
      ok: false,
      binary,
      version: null,
      error: (result.stderr || result.stdout || "").trim().slice(0, 200),
    };
  }
  const version = (result.stdout || "").trim().split(/\r?\n/)[0]?.slice(0, 160) ?? null;
  return { ok: true, binary, version, error: null };
}

export function parsePgMajorVersion(
  version: string | null | undefined,
): number | null {
  if (!version) return null;
  const explicit =
    /(?:PostgreSQL\)|pg_(?:dump|restore))\s+v?(\d+)/i.exec(version);
  if (explicit?.[1]) return Number(explicit[1]);
  const generic = /\b(\d+)(?:\.\d+)*\b/.exec(version);
  if (!generic?.[1]) return null;
  const value = Number(generic[1]);
  return Number.isInteger(value) ? value : null;
}

export interface PgVersionAlignment {
  ok: boolean;
  code: "pg_client_server_mismatch" | "pg_version_check_failed" | null;
  toolMajor: number | null;
  serverMajor: number | null;
  message: string | null;
}

/**
 * `ops:restore` usa `--single-transaction`: una herramienta más nueva que el
 * servidor (p. ej. pg_restore 18 con `SET transaction_timeout` contra PG16)
 * provoca el rollback de toda la carga. Se exige la misma versión mayor o se
 * falla cerrado antes de ejecutar `pg_restore --clean`.
 *
 * Fail-closed: si la versión de la herramienta o del servidor no se puede
 * parsear, no se omite la comprobación preventiva; se devuelve
 * `pg_version_check_failed` y el restore no continúa.
 */
export function evaluatePgToolServerAlignment(input: {
  tool: PgToolKind;
  toolVersion: string | null;
  serverVersion: string | null;
}): PgVersionAlignment {
  const toolMajor = parsePgMajorVersion(input.toolVersion);
  const serverMajor = parsePgMajorVersion(input.serverVersion);
  if (toolMajor === null || serverMajor === null) {
    const unknown: string[] = [];
    if (toolMajor === null) unknown.push(`versión de ${input.tool}`);
    if (serverMajor === null) unknown.push("versión del servidor PostgreSQL");
    return {
      ok: false,
      code: "pg_version_check_failed",
      toolMajor,
      serverMajor,
      message: `No se pudo determinar la ${unknown.join(" ni la ")}; no se ejecuta pg_restore sin verificar la alineación cliente/servidor.`,
    };
  }
  if (toolMajor !== serverMajor) {
    return {
      ok: false,
      code: "pg_client_server_mismatch",
      toolMajor,
      serverMajor,
      message: `${input.tool} ${toolMajor} no está alineado con el servidor PostgreSQL ${serverMajor}; usa ${input.tool} de la versión mayor del servidor (p. ej. postgresql-client-${serverMajor}).`,
    };
  }
  return {
    ok: true,
    code: null,
    toolMajor,
    serverMajor,
    message: null,
  };
}
