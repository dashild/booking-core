import { randomUUID } from "node:crypto";
import { lstat, mkdir, readdir, rename, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import { config } from "dotenv";

import { exportBusinessData } from "../src/domain/business-export";
import {
  BusinessCliArgError,
  DirectoryBusinessExportSink,
  EXPORT_BUSINESS_USAGE,
  ensurePrivateDirectory,
  parseExportBusinessCliArgs,
  sanitizeCliErrorMessage,
} from "./lib/business-export-cli";

config({ path: ".env.development.local", quiet: true });

async function pathState(path: string): Promise<"missing" | "empty-dir" | "non-empty"> {
  try {
    const stats = await lstat(path);
    if (!stats.isDirectory()) {
      throw new BusinessCliArgError("La ruta --out existe y no es un directorio.");
    }
    const entries = await readdir(path);
    return entries.length === 0 ? "empty-dir" : "non-empty";
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: string }).code === "ENOENT"
    ) {
      return "missing";
    }
    throw error;
  }
}

async function main(): Promise<void> {
  const options = parseExportBusinessCliArgs(process.argv.slice(2));
  if (options.help) {
    console.info(EXPORT_BUSINESS_USAGE);
    return;
  }
  if (!options.outDir) {
    throw new BusinessCliArgError("Indica --out <dir>.");
  }
  const outDir = resolve(options.outDir);
  const state = await pathState(outDir);
  if (state === "non-empty") {
    throw new BusinessCliArgError(
      "El directorio --out ya existe y no está vacío. Usa un directorio nuevo o vacío.",
    );
  }

  const parent = dirname(outDir);
  await ensurePrivateDirectory(parent);
  const tempDir = `${outDir}.tmp-${process.pid}-${randomUUID().slice(0, 8)}`;
  // Directorio temporal privado 0o700 (respeta umask); los ficheros internos
  // se abren con 0o600 desde DirectoryBusinessExportSink.
  await mkdir(tempDir, { mode: 0o700 });

  try {
    const sink = new DirectoryBusinessExportSink(tempDir);
    const result = await exportBusinessData({
      sink,
      ...(options.actorUserId
        ? { actorUserId: options.actorUserId }
        : { system: true }),
    });

    if (state === "empty-dir") {
      await rm(outDir, { recursive: true, force: true });
    }
    await rename(tempDir, outDir);

    console.info(
      JSON.stringify(
        {
          ok: true,
          outDir,
          formatVersion: result.manifest.formatVersion,
          manifestVersion: result.manifest.manifestVersion,
          exportedAt: result.manifest.exportedAt,
          entityCounts: result.entityCounts,
          mediaCount: result.manifest.media.count,
          mediaTotalBytes: result.manifest.media.totalBytes,
          manifestChecksum: result.manifestChecksum,
          auditEventId: result.auditEventId,
        },
        null,
        2,
      ),
    );
  } catch (error) {
    await rm(tempDir, { recursive: true, force: true });
    throw error;
  }
}

main().catch((error: unknown) => {
  console.error(sanitizeCliErrorMessage(error));
  process.exitCode = 1;
});
