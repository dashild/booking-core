import {
  lstat,
  mkdir,
  open as openFile,
  readFile as readFsFile,
  stat as statFsFile,
} from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";

import type {
  BusinessExportSink,
  BusinessExportWriter,
  BusinessImportFileStat,
  BusinessImportReader,
} from "../../src/domain/business-export";

/**
 * Utilidades del CLI de portabilidad (BC-DIST-01): parseo de argumentos,
 * E/S de directorio y confirmación operativa. Sin lógica de dominio ni
 * impresión de PII/secretos.
 */

export class BusinessCliArgError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BusinessCliArgError";
  }
}

export interface ExportBusinessCliOptions {
  outDir: string | null;
  actorUserId: string | null;
  help: boolean;
}

export const EXPORT_BUSINESS_USAGE = `Uso: pnpm exec tsx scripts/export-business.ts --out <dir> [--actor <userId>]

  --out <dir>       Directorio de salida (debe no existir o estar vacío). Se
                    escriben manifest.json (formato v2, modelo único),
                    entities/*.ndjson y media/*.bin.
  --actor <userId>  Usuario con permiso settings.manage para autorizar y
                    auditar la exportación. Si se omite, se usa actor system
                    de operación (CLI) y se audita como system/cli.
  --help, -h        Muestra esta ayuda.

Variables de entorno:
  DATABASE_URL      Base de datos a exportar. Se lee el entorno del proceso;
                    si no está definida se carga .env.development.local.
  DIRECT_URL        Opcional para migraciones (no lo usa la exportación).

La exportación no comprueba licencia ni mantenimiento y no guarda copias
permanentes: solo escribe en el directorio indicado por el operador, con
directorios 0o700 y ficheros 0o600 (respetando umask).`;

export function parseExportBusinessCliArgs(
  argv: readonly string[],
): ExportBusinessCliOptions {
  let outDir: string | null = null;
  let actorUserId: string | null = null;
  let help = false;

  const takeValue = (flag: string, inline: string | null, index: number) => {
    if (inline !== null) {
      if (!inline) throw new BusinessCliArgError(`${flag} requiere un valor.`);
      return { value: inline, nextIndex: index };
    }
    const next = argv[index + 1];
    if (!next || next.startsWith("--")) {
      throw new BusinessCliArgError(`${flag} requiere un valor.`);
    }
    return { value: next, nextIndex: index + 1 };
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") {
      help = true;
      continue;
    }
    const [flag, inline] = arg.includes("=")
      ? [arg.slice(0, arg.indexOf("=")), arg.slice(arg.indexOf("=") + 1)]
      : [arg, null];
    if (flag === "--out") {
      const parsed = takeValue(flag, inline, index);
      outDir = parsed.value;
      index = parsed.nextIndex;
      continue;
    }
    if (flag === "--actor") {
      const parsed = takeValue(flag, inline, index);
      actorUserId = parsed.value;
      index = parsed.nextIndex;
      continue;
    }
    throw new BusinessCliArgError(`Argumento no reconocido: ${arg}.`);
  }

  if (!help && !outDir) {
    throw new BusinessCliArgError("Indica --out <dir>.");
  }
  return { outDir, actorUserId, help };
}

export interface ImportBusinessCliOptions {
  inDir: string | null;
  actorUserId: string | null;
  dryRun: boolean;
  replace: boolean;
  yes: boolean;
  help: boolean;
}

export const IMPORT_BUSINESS_USAGE = `Uso: pnpm exec tsx scripts/import-business.ts --in <dir> [--dry-run] [--replace] [--yes] [--actor <userId>]

  --in <dir>        Directorio del paquete portable (manifest.json, entities/,
                    media/).
  --dry-run         Valida manifiesto, checksums, referencias, campos
                    prohibidos, invariantes semánticas del modelo único y
                    estado de la base sin escribir nada. Solo se acepta el
                    formato v2; los paquetes v1 se rechazan.
  --replace         Permite importar sobre una base con datos: trunca las
                    tablas de negocio (CASCADE limpia tablas dependientes
                    excluidas como tokens/outbox/ledgers) dentro de la misma
                    transacción. Exige confirmación.
  --yes, -y         Confirma la escritura. Alternativa: variable OPS_CONFIRM
                    con valor 1/true/yes.
  --actor <userId>  Usuario con permiso settings.manage. Si se omite, se usa
                    actor system de operación (CLI).
  --help, -h        Muestra esta ayuda.

Variables de entorno:
  DATABASE_URL      Base destino. Si no está definida se carga
                    .env.development.local.
  OPS_CONFIRM       Confirmación operativa para importaciones de escritura
                    (1/true/yes).

La importación es transaccional: cualquier error revierte todo. Las cuentas
auth (User/sesiones/tokens) no se importan; Customer/Staff quedan sin userId y
las cuentas se recrean o invitan después. Las retenciones (Hold) tampoco se
importan: son ocupación efímera y se recalculan en destino. StaffService es la
única autoridad del catálogo profesional-servicio.

Límites del paquete: manifiesto <=5 MiB, NDJSON por entidad <=200 MiB, línea
<=2 MiB, <=500.000 registros por entidad, media total <=1 GiB, media por
fichero <=2 MiB y <=10.000 elementos. Los tamaños se comprueban antes de leer
cuando el fichero permite stat y se revalidan en memoria.`;

export function parseImportBusinessCliArgs(
  argv: readonly string[],
): ImportBusinessCliOptions {
  let inDir: string | null = null;
  let actorUserId: string | null = null;
  let dryRun = false;
  let replace = false;
  let yes = false;
  let help = false;

  const takeValue = (flag: string, inline: string | null, index: number) => {
    if (inline !== null) {
      if (!inline) throw new BusinessCliArgError(`${flag} requiere un valor.`);
      return { value: inline, nextIndex: index };
    }
    const next = argv[index + 1];
    if (!next || next.startsWith("--")) {
      throw new BusinessCliArgError(`${flag} requiere un valor.`);
    }
    return { value: next, nextIndex: index + 1 };
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") {
      help = true;
      continue;
    }
    if (arg === "--dry-run") {
      dryRun = true;
      continue;
    }
    if (arg === "--replace") {
      replace = true;
      continue;
    }
    if (arg === "--yes" || arg === "-y") {
      yes = true;
      continue;
    }
    const [flag, inline] = arg.includes("=")
      ? [arg.slice(0, arg.indexOf("=")), arg.slice(arg.indexOf("=") + 1)]
      : [arg, null];
    if (flag === "--in") {
      const parsed = takeValue(flag, inline, index);
      inDir = parsed.value;
      index = parsed.nextIndex;
      continue;
    }
    if (flag === "--actor") {
      const parsed = takeValue(flag, inline, index);
      actorUserId = parsed.value;
      index = parsed.nextIndex;
      continue;
    }
    throw new BusinessCliArgError(`Argumento no reconocido: ${arg}.`);
  }

  if (!help && !inDir) {
    throw new BusinessCliArgError("Indica --in <dir>.");
  }
  return { inDir, actorUserId, dryRun, replace, yes, help };
}

export function hasOpsConfirmation(
  options: { yes: boolean },
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (options.yes) return true;
  const raw = (env.OPS_CONFIRM ?? "").trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes";
}

function safeRelativePath(root: string, relativePath: string): string {
  if (
    !relativePath ||
    relativePath.startsWith("/") ||
    relativePath.includes("\\") ||
    relativePath.includes("\0")
  ) {
    throw new Error("Ruta de paquete no válida.");
  }
  const segments = relativePath.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    throw new Error("Ruta de paquete no válida.");
  }
  const base = resolve(root);
  const full = resolve(base, relativePath);
  if (!full.startsWith(`${base}${sep}`)) {
    throw new Error("Ruta de paquete fuera del directorio permitido.");
  }
  return full;
}

function isErrorCode(error: unknown, code: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === code
  );
}

/**
 * Crea el directorio (y ancestros ausentes) con modo 0o700 respetando umask.
 * Los directorios existentes no se modifican ni amplían.
 */
export async function ensurePrivateDirectory(directory: string): Promise<void> {
  const absolute = resolve(directory);
  const missing: string[] = [];
  let current = absolute;
  for (;;) {
    try {
      const info = await lstat(current);
      if (!info.isDirectory()) {
        throw new Error("La ruta de salida contiene un elemento que no es un directorio.");
      }
      break;
    } catch (error) {
      if (isErrorCode(error, "ENOENT")) {
        missing.push(current);
        const parent = dirname(current);
        if (parent === current) break;
        current = parent;
        continue;
      }
      throw error;
    }
  }
  for (let index = missing.length - 1; index >= 0; index -= 1) {
    const target = missing[index];
    try {
      await mkdir(target, { mode: 0o700 });
    } catch (error) {
      if (isErrorCode(error, "EEXIST")) {
        const info = await lstat(target);
        if (!info.isDirectory()) {
          throw new Error("La ruta de salida contiene un elemento que no es un directorio.");
        }
        continue;
      }
      throw error;
    }
  }
}

export class DirectoryBusinessExportSink implements BusinessExportSink {
  constructor(private readonly root: string) {}

  async open(path: string): Promise<BusinessExportWriter> {
    const fullPath = safeRelativePath(this.root, path);
    await ensurePrivateDirectory(dirname(fullPath));
    // 0o600 para manifiesto, NDJSON, media y temporales; nunca permisos de
    // grupo/otros. Si el fichero ya existía se restringe también a 0o600.
    const handle = await openFile(fullPath, "w", 0o600);
    await handle.chmod(0o600);
    return {
      write: async (chunk) => {
        const buffer =
          typeof chunk === "string" ? Buffer.from(chunk, "utf8") : Buffer.from(chunk);
        if (buffer.length === 0) return;
        let offset = 0;
        while (offset < buffer.length) {
          const result = await handle.write(
            buffer,
            offset,
            buffer.length - offset,
          );
          if (result.bytesWritten <= 0) {
            throw new Error("No se pudo escribir el fichero de exportación.");
          }
          offset += result.bytesWritten;
        }
      },
      close: async () => {
        await handle.close();
      },
    };
  }
}

export class DirectoryBusinessImportReader implements BusinessImportReader {
  constructor(private readonly root: string) {}

  async readFile(path: string): Promise<Buffer> {
    const fullPath = safeRelativePath(this.root, path);
    return readFsFile(fullPath);
  }

  async stat(path: string): Promise<BusinessImportFileStat | null> {
    const fullPath = safeRelativePath(this.root, path);
    try {
      const info = await statFsFile(fullPath);
      return { size: info.size, isFile: info.isFile() };
    } catch (error) {
      if (isErrorCode(error, "ENOENT")) return null;
      throw error;
    }
  }
}

export function sanitizeCliErrorMessage(error: unknown): string {
  if (
    error instanceof BusinessCliArgError ||
    (typeof error === "object" &&
      error !== null &&
      "name" in error &&
      typeof (error as { name?: unknown }).name === "string" &&
      [
        "BusinessExportError",
        "BusinessImportError",
        "PermissionDeniedError",
      ].includes((error as { name: string }).name))
  ) {
    return (error as Error).message.slice(0, 500);
  }
  if (error instanceof Error) {
    const generic = error.message
      .replace(/postgres(?:ql)?:\/\/[^\s"']+/gi, "[url-redactada]")
      .slice(0, 300);
    return generic || "Operación no completada.";
  }
  return "Operación no completada.";
}
