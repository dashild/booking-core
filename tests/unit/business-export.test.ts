import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmod, mkdir, mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { Prisma } from "@prisma/client";

import {
  BUSINESS_IMPORT_LIMITS,
  BusinessImportError,
  MemoryBusinessImportReader,
  canonicalizeBusinessRecord,
  parseBusinessExportManifest,
  validateBusinessImportPackage,
  type BusinessImportLimits,
} from "../../src/domain/business-export";
import {
  BUSINESS_EXPORT_DEFAULT_VERSION,
  BUSINESS_EXPORT_ENTITIES,
  BUSINESS_EXPORT_ORDER,
  EXCLUDED_BUSINESS_ENTITY_NAMES,
  compositeKeyOf,
  getBusinessEntityColumns,
  getBusinessEntityDefinition,
  isExcludedBusinessEntityName,
  isForbiddenBusinessField,
} from "../../src/domain/business-export-entities";
import {
  DirectoryBusinessExportSink,
  ensurePrivateDirectory,
  hasOpsConfirmation,
  parseExportBusinessCliArgs,
  parseImportBusinessCliArgs,
} from "../../scripts/lib/business-export-cli";

const EMPTY_SHA256 =
  "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

function sha256(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

function validManifestObject(): Record<string, unknown> {
  return {
    formatVersion: 1,
    manifestVersion: BUSINESS_EXPORT_DEFAULT_VERSION,
    exportedAt: "2026-12-27T10:00:00.000Z",
    source: {
      app: "booking-core",
      packageVersion: BUSINESS_EXPORT_DEFAULT_VERSION,
      templateSlug: "norte-barberia",
    },
    entities: Object.fromEntries(
      BUSINESS_EXPORT_ENTITIES.map((definition) => [
        definition.name,
        {
          file: `entities/${definition.name}.ndjson`,
          format: "ndjson",
          count: 0,
          checksum: EMPTY_SHA256,
        },
      ]),
    ),
    media: { count: 0, totalBytes: 0, items: [] },
    excludedEntities: [...EXCLUDED_BUSINESS_ENTITY_NAMES],
  };
}

function buildPackage(
  records: Record<string, Array<Record<string, unknown>>> = {},
  options: { rawRecords?: Record<string, string> } = {},
): Map<string, string> {
  const files = new Map<string, string>();
  const manifest = validManifestObject();
  const entities = manifest.entities as Record<
    string,
    { file: string; format: "ndjson"; count: number; checksum: string }
  >;
  for (const definition of BUSINESS_EXPORT_ENTITIES) {
    const rawContent = options.rawRecords?.[definition.name];
    if (rawContent !== undefined) {
      files.set(`entities/${definition.name}.ndjson`, rawContent);
      entities[definition.name] = {
        ...entities[definition.name],
        count: rawContent.length === 0 ? 0 : rawContent.slice(0, -1).split("\n").length,
        checksum: sha256(rawContent),
      };
      continue;
    }
    const rows = records[definition.name] ?? [];
    const content =
      rows.length > 0
        ? `${rows.map((row) => JSON.stringify(row)).join("\n")}\n`
        : "";
    files.set(`entities/${definition.name}.ndjson`, content);
    entities[definition.name] = {
      ...entities[definition.name],
      count: rows.length,
      checksum: sha256(content),
    };
  }
  files.set("manifest.json", JSON.stringify(manifest));
  return files;
}

function rowWithNulls(entity: string): Record<string, unknown> {
  return Object.fromEntries(
    getBusinessEntityColumns(entity).map((column) => [column, null]),
  );
}

function readManifestObject(
  files: ReadonlyMap<string, string>,
): Record<string, unknown> {
  const raw = files.get("manifest.json");
  assert.ok(raw);
  return JSON.parse(raw) as Record<string, unknown>;
}

function writeManifestObject(
  files: Map<string, string>,
  manifest: Record<string, unknown>,
): void {
  files.set("manifest.json", JSON.stringify(manifest));
}

function limitsWith(
  overrides: Partial<BusinessImportLimits>,
): BusinessImportLimits {
  return { ...BUSINESS_IMPORT_LIMITS, ...overrides };
}

test("BC-DIST-01: registro de entidades cubre el esquema y excluye auth/secretos", () => {
  const schemaModels = Prisma.dmmf.datamodel.models.map((model) => model.name);
  const includedModels = BUSINESS_EXPORT_ENTITIES.filter(
    (definition) => definition.model,
  ).map((definition) => definition.model as string);
  for (const model of schemaModels) {
    assert.ok(
      includedModels.includes(model) ||
        isExcludedBusinessEntityName(model),
      `El modelo ${model} debe estar incluido o excluido explícitamente.`,
    );
  }
  assert.equal(
    new Set(includedModels).size,
    includedModels.length,
    "No debe haber modelos incluidos duplicados.",
  );

  for (const excluded of [
    "User",
    "Session",
    "Account",
    "Verification",
    "TwoFactor",
    "RecoveryCode",
    "Passkey",
    "BookingAccessToken",
    "GuestVerification",
    "CustomerIdentityVerification",
    "CustomerContactVerification",
    "CsvExportToken",
    "NotificationMessage",
    "PrivacyRequest",
    "RetentionRun",
    "RateLimitEvent",
    "AuditEvent",
    "Role",
  ]) {
    assert.ok(
      isExcludedBusinessEntityName(excluded),
      `${excluded} debe estar excluida.`,
    );
  }
  for (const included of [
    "BusinessSettings",
    "Staff",
    "Customer",
    "CustomerContact",
    "CustomerConsent",
    "ConsentDefinition",
    "Booking",
    "BookingItem",
    "BookingEvent",
    "StaffAllocation",
    "BookingEnvelope",
    "BookingGap",
    "GroupSession",
    "GroupSessionEnrollment",
    "GroupSessionSeat",
    "Series",
    "WaitlistEntry",
    "WaitlistOffer",
    "MediaAsset",
  ]) {
    assert.ok(
      BUSINESS_EXPORT_ORDER.includes(included),
      `${included} debe estar incluida.`,
    );
  }

  const columns = (entity: string) => getBusinessEntityColumns(entity);
  assert.ok(!columns("Customer").includes("userId"));
  assert.ok(!columns("Customer").includes("onlineBookingBlockedById"));
  assert.ok(columns("Customer").includes("mergedIntoId"));
  assert.ok(!columns("Staff").includes("userId"));
  assert.ok(!columns("Booking").includes("createdByUserId"));
  assert.ok(!columns("BookingEvent").includes("actorUserId"));
  assert.ok(!columns("CustomerBlockEvent").includes("actorUserId"));
  assert.ok(!columns("BookingBeneficiary").includes("accessTokenHash"));
  assert.ok(!columns("ScheduleException").includes("authorizedByUserId"));
  assert.ok(!columns("NotificationTemplate").includes("updatedByUserId"));
  assert.ok(
    !columns("NotificationTemplateVersion").includes("createdByUserId"),
  );
  assert.ok(!columns("NotificationPreference").includes("userId"));
  assert.ok(!columns("MediaAsset").includes("data"));
  assert.deepEqual(columns("StaffServiceLegacyLink"), [
    "serviceId",
    "staffId",
  ]);

  assert.equal(isForbiddenBusinessField("userId"), true);
  assert.equal(isForbiddenBusinessField("accessTokenHash"), true);
  assert.equal(isForbiddenBusinessField("authorizedByUserId"), true);
  assert.equal(isForbiddenBusinessField("passwordHash"), true);
  assert.equal(isForbiddenBusinessField("bookingId"), false);
  assert.equal(isForbiddenBusinessField("customerId"), false);
  assert.equal(isForbiddenBusinessField("quoteHash"), false);

  const order = new Map(BUSINESS_EXPORT_ORDER.map((name, index) => [name, index]));
  for (const definition of BUSINESS_EXPORT_ENTITIES) {
    const position = order.get(definition.name) ?? -1;
    for (const reference of definition.references ?? []) {
      const target = getBusinessEntityDefinition(reference.entity);
      const targetPosition = order.get(target.name);
      assert.ok(targetPosition !== undefined);
      assert.ok(
        reference.entity === definition.name || targetPosition < position,
        `${definition.name}.${reference.field} referencia a ${reference.entity} que debe importarse antes.`,
      );
      assert.ok(
        getBusinessEntityColumns(definition).includes(reference.field),
        `${definition.name}.${reference.field} debe existir como columna.`,
      );
    }
    for (const field of definition.primaryKey) {
      assert.ok(
        getBusinessEntityColumns(definition).includes(field),
        `${definition.name} PK ${field} debe existir como columna.`,
      );
    }
    for (const field of definition.dateOnlyFields ?? []) {
      assert.ok(
        getBusinessEntityColumns(definition).includes(field),
        `${definition.name} dateOnly ${field} debe existir como columna.`,
      );
    }
  }
});

test("BC-DIST-01: serialización canónica es determinista y normaliza fechas/JSON", () => {
  const record = {
    id: 1,
    name: "Negocio",
    createdAt: new Date("2026-12-27T10:11:12.123Z"),
    labels: { b: 2, a: 1, nested: { z: true, a: "x" } },
    unknownField: "se-descarta",
  };
  const canonical = canonicalizeBusinessRecord("BusinessSettings", record);
  assert.equal(canonical.createdAt, "2026-12-27T10:11:12.123Z");
  assert.deepEqual(Object.keys(canonical), [
    ...getBusinessEntityColumns("BusinessSettings"),
  ]);
  assert.deepEqual(canonical.labels, { a: 1, b: 2, nested: { a: "x", z: true } });
  assert.equal(JSON.stringify(canonical), JSON.stringify(canonicalizeBusinessRecord("BusinessSettings", record)));

  const series = canonicalizeBusinessRecord("Series", {
    id: "series-1",
    startDate: new Date("2027-02-03T00:00:00.000Z"),
    endDate: null,
  });
  assert.equal(series.startDate, "2027-02-03");
  assert.equal(series.endDate, null);

  assert.equal(compositeKeyOf({ key: "k", locale: "es" }, ["key", "locale"]), '["k","es"]');
});

test("BC-DIST-01: manifiesto v1 valida versión, entidades, rutas y campos prohibidos", () => {
  const parsed = parseBusinessExportManifest(validManifestObject());
  assert.equal(parsed.formatVersion, 1);
  assert.equal(parsed.source.app, "booking-core");
  assert.equal(Object.keys(parsed.entities).length, BUSINESS_EXPORT_ENTITIES.length);

  const assertCode = (input: unknown, code: string) => {
    assert.throws(
      () => parseBusinessExportManifest(input),
      (error: unknown) =>
        error instanceof BusinessImportError && error.code === code,
    );
  };

  const version2 = validManifestObject();
  version2.formatVersion = 2;
  assertCode(version2, "unsupported_version");

  const missing = validManifestObject();
  delete (missing.entities as Record<string, unknown>).Booking;
  assertCode(missing, "missing_entity");

  const forbiddenEntity = validManifestObject();
  (forbiddenEntity.entities as Record<string, unknown>).User = {
    file: "entities/User.ndjson",
    format: "ndjson",
    count: 0,
    checksum: EMPTY_SHA256,
  };
  assertCode(forbiddenEntity, "forbidden_entity");

  const unknownEntity = validManifestObject();
  (unknownEntity.entities as Record<string, unknown>).NotAnEntity = {
    file: "entities/NotAnEntity.ndjson",
    format: "ndjson",
    count: 0,
    checksum: EMPTY_SHA256,
  };
  assertCode(unknownEntity, "unknown_entity");

  const secretField = validManifestObject();
  (secretField.source as Record<string, unknown>).token = "leak";
  assertCode(secretField, "forbidden_field");

  const traversal = validManifestObject();
  (
    (traversal.entities as Record<string, Record<string, unknown>>).Booking
  ).file = "../Booking.ndjson";
  assertCode(traversal, "invalid_manifest");

  const badChecksum = validManifestObject();
  (
    (badChecksum.entities as Record<string, Record<string, unknown>>).Booking
  ).checksum = "not-a-checksum";
  assertCode(badChecksum, "invalid_manifest");

  const mediaMismatch = validManifestObject();
  (mediaMismatch.media as Record<string, unknown>).count = 1;
  assertCode(mediaMismatch, "invalid_manifest");

  const unknownTop = validManifestObject();
  unknownTop.password = "leak";
  assertCode(unknownTop, "forbidden_field");

  const invalidExcluded = validManifestObject();
  invalidExcluded.excludedEntities = ["Session", "NotExcluded"];
  assertCode(invalidExcluded, "invalid_manifest");
});

test("BC-DIST-01: validador de paquete acepta vacío, rechaza secretos/campos y referencias rotas", async () => {
  const emptyPackage = buildPackage();
  const emptyResult = await validateBusinessImportPackage(
    new MemoryBusinessImportReader(emptyPackage),
  );
  assert.equal(emptyResult.totalRecords, 0);
  assert.equal(emptyResult.manifest.media.count, 0);

  const forbiddenRecord = rowWithNulls("Customer");
  forbiddenRecord.id = "cust-1";
  forbiddenRecord.password = "no-debe-viajar";
  const forbiddenPackage = buildPackage({ Customer: [forbiddenRecord] });
  await assert.rejects(
    () =>
      validateBusinessImportPackage(
        new MemoryBusinessImportReader(forbiddenPackage),
      ),
    (error: unknown) =>
      error instanceof BusinessImportError && error.code === "forbidden_field",
  );

  const brokenReference = rowWithNulls("CustomerContact");
  brokenReference.id = "contact-1";
  brokenReference.customerId = "missing-customer";
  brokenReference.type = "phone";
  brokenReference.value = "+34600111222";
  const brokenPackage = buildPackage({ CustomerContact: [brokenReference] });
  await assert.rejects(
    () =>
      validateBusinessImportPackage(
        new MemoryBusinessImportReader(brokenPackage),
      ),
    (error: unknown) =>
      error instanceof BusinessImportError && error.code === "invalid_reference",
  );

  const tampered = new Map(emptyPackage);
  tampered.set(
    "entities/Booking.ndjson",
    '{"id":"b1"}\n',
  );
  await assert.rejects(
    () =>
      validateBusinessImportPackage(new MemoryBusinessImportReader(tampered)),
    (error: unknown) =>
      error instanceof BusinessImportError &&
      error.code === "checksum_mismatch",
  );
});

test("BC-DIST-01: argumentos CLI y confirmación operativa", () => {
  const exportOptions = parseExportBusinessCliArgs([
    "--out",
    "/tmp/export",
    "--actor",
    "user-1",
  ]);
  assert.equal(exportOptions.outDir, "/tmp/export");
  assert.equal(exportOptions.actorUserId, "user-1");
  assert.equal(exportOptions.help, false);
  assert.equal(
    parseExportBusinessCliArgs(["--out=/tmp/export-2"]).outDir,
    "/tmp/export-2",
  );
  assert.throws(() => parseExportBusinessCliArgs([]));
  assert.throws(() => parseExportBusinessCliArgs(["--unknown"]));

  const importOptions = parseImportBusinessCliArgs([
    "--in",
    "/tmp/export",
    "--dry-run",
    "--replace",
  ]);
  assert.equal(importOptions.inDir, "/tmp/export");
  assert.equal(importOptions.dryRun, true);
  assert.equal(importOptions.replace, true);
  assert.equal(importOptions.yes, false);
  assert.equal(
    parseImportBusinessCliArgs(["--in=/tmp/export", "--yes"]).yes,
    true,
  );
  assert.throws(() => parseImportBusinessCliArgs(["--dry-run"]));

  assert.equal(hasOpsConfirmation({ yes: true }, {}), true);
  assert.equal(hasOpsConfirmation({ yes: false }, { OPS_CONFIRM: "1" }), true);
  assert.equal(hasOpsConfirmation({ yes: false }, { OPS_CONFIRM: "true" }), true);
  assert.equal(hasOpsConfirmation({ yes: false }, { OPS_CONFIRM: "yes" }), true);
  assert.equal(hasOpsConfirmation({ yes: false }, { OPS_CONFIRM: "0" }), false);
  assert.equal(hasOpsConfirmation({ yes: false }, {}), false);
});

test("BC-DIST-01 M3: directorios 0o700 y ficheros 0o600 sin ampliar permisos existentes", async () => {
  const root = await mkdtemp(join(tmpdir(), "bc-dist-perm-"));
  try {
    const existing = join(root, "existing");
    await mkdir(existing, { mode: 0o755 });
    await chmod(existing, 0o755);
    const nested = join(existing, "nested", "deep");
    await ensurePrivateDirectory(nested);
    assert.equal((await stat(existing)).mode & 0o777, 0o755);
    assert.equal((await stat(join(existing, "nested"))).mode & 0o777, 0o700);
    assert.equal((await stat(nested)).mode & 0o777, 0o700);

    const exportRoot = join(root, "export");
    await ensurePrivateDirectory(exportRoot);
    assert.equal((await stat(exportRoot)).mode & 0o777, 0o700);
    const sink = new DirectoryBusinessExportSink(exportRoot);
    const paths = [
      "manifest.json",
      "entities/BusinessSettings.ndjson",
      "media/media-1.bin",
    ];
    for (const path of paths) {
      const writer = await sink.open(path);
      await writer.write("{}");
      await writer.close();
    }
    for (const path of paths) {
      assert.equal(
        (await stat(join(exportRoot, path))).mode & 0o777,
        0o600,
        `${path} debe ser 0600`,
      );
    }
    assert.equal(
      (await stat(join(exportRoot, "entities"))).mode & 0o777,
      0o700,
    );
    assert.equal((await stat(join(exportRoot, "media"))).mode & 0o777, 0o700);

    await chmod(join(exportRoot, "manifest.json"), 0o644);
    const writer = await sink.open("manifest.json");
    await writer.write("{}");
    await writer.close();
    assert.equal(
      (await stat(join(exportRoot, "manifest.json"))).mode & 0o777,
      0o600,
      "Un fichero existente debe restringirse a 0600",
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("BC-DIST-01 M7: límites por defecto y rechazo previo a lectura con stat", async () => {
  assert.equal(BUSINESS_IMPORT_LIMITS.manifestBytes, 5 * 1024 * 1024);
  assert.equal(BUSINESS_IMPORT_LIMITS.entityFileBytes, 200 * 1024 * 1024);
  assert.equal(BUSINESS_IMPORT_LIMITS.ndjsonLineBytes, 2 * 1024 * 1024);
  assert.equal(BUSINESS_IMPORT_LIMITS.recordsPerEntity, 500_000);
  assert.equal(BUSINESS_IMPORT_LIMITS.mediaTotalBytes, 1024 * 1024 * 1024);
  assert.equal(BUSINESS_IMPORT_LIMITS.mediaFileBytes, 2 * 1024 * 1024);
  assert.equal(BUSINESS_IMPORT_LIMITS.mediaItems, 10_000);

  const recordsAtLimit = validManifestObject();
  const recordsAtBudget = (
    recordsAtLimit.entities as Record<string, { count: number }>
  ).BusinessHour;
  recordsAtBudget.count = BUSINESS_IMPORT_LIMITS.recordsPerEntity;
  assert.equal(
    parseBusinessExportManifest(recordsAtLimit).entities.BusinessHour.count,
    500_000,
  );
  const recordsOver = validManifestObject();
  (recordsOver.entities as Record<string, { count: number }>).BusinessHour.count =
    BUSINESS_IMPORT_LIMITS.recordsPerEntity + 1;
  assert.throws(
    () => parseBusinessExportManifest(recordsOver),
    (error: unknown) =>
      error instanceof BusinessImportError && error.code === "too_many_records",
  );

  const twoMiB = BUSINESS_IMPORT_LIMITS.mediaFileBytes;
  const mediaItem = (index: number) => ({
    id: `m-${index}`,
    filename: `f-${index}.bin`,
    mimeType: "image/png",
    size: twoMiB,
    checksum: EMPTY_SHA256,
    file: `media/m-${index}.bin`,
  });
  const mediaAtLimit = validManifestObject();
  const itemsAtLimit = Array.from(
    { length: BUSINESS_IMPORT_LIMITS.mediaTotalBytes / twoMiB },
    (_, index) => mediaItem(index),
  );
  mediaAtLimit.media = {
    count: itemsAtLimit.length,
    totalBytes: BUSINESS_IMPORT_LIMITS.mediaTotalBytes,
    items: itemsAtLimit,
  };
  assert.equal(
    parseBusinessExportManifest(mediaAtLimit).media.count,
    itemsAtLimit.length,
  );
  const mediaOver = validManifestObject();
  const itemsOver = [...itemsAtLimit, mediaItem(itemsAtLimit.length)];
  mediaOver.media = {
    count: itemsOver.length,
    totalBytes: BUSINESS_IMPORT_LIMITS.mediaTotalBytes + twoMiB,
    items: itemsOver,
  };
  assert.throws(
    () => parseBusinessExportManifest(mediaOver),
    (error: unknown) =>
      error instanceof BusinessImportError && error.code === "media_too_large",
  );

  let manifestRead = false;
  await assert.rejects(
    () =>
      validateBusinessImportPackage({
        stat: async (path) => {
          assert.equal(path, "manifest.json");
          return {
            size: BUSINESS_IMPORT_LIMITS.manifestBytes + 1,
            isFile: true,
          };
        },
        readFile: async () => {
          manifestRead = true;
          return Buffer.alloc(0);
        },
      }),
    (error: unknown) =>
      error instanceof BusinessImportError &&
      error.code === "manifest_too_large",
  );
  assert.equal(manifestRead, false, "No debe leerse un manifiesto demasiado grande");

  const emptyPackage = buildPackage();
  const manifestJson = emptyPackage.get("manifest.json")!;
  let entityRead = false;
  await assert.rejects(
    () =>
      validateBusinessImportPackage({
        stat: async (path) => {
          if (path === "manifest.json") {
            return { size: Buffer.byteLength(manifestJson, "utf8"), isFile: true };
          }
          if (path === "entities/BusinessHour.ndjson") {
            return {
              size: BUSINESS_IMPORT_LIMITS.entityFileBytes + 1,
              isFile: true,
            };
          }
          const value = emptyPackage.get(path);
          return value === undefined
            ? null
            : { size: Buffer.byteLength(value, "utf8"), isFile: true };
        },
        readFile: async (path) => {
          if (path === "entities/BusinessHour.ndjson") {
            entityRead = true;
            throw new Error("No debe leerse el NDJSON sobredimensionado");
          }
          const value = emptyPackage.get(path);
          if (value === undefined) {
            const error = new Error("missing") as Error & { code?: string };
            error.code = "ENOENT";
            throw error;
          }
          return value;
        },
      }),
    (error: unknown) =>
      error instanceof BusinessImportError &&
      error.code === "entity_file_too_large",
  );
  assert.equal(
    entityRead,
    false,
    "No debe leerse un NDJSON demasiado grande cuando stat lo detecta",
  );
});

test("BC-DIST-01 M7: bordes y rechazos de manifiesto, NDJSON, línea, registros y media", async () => {
  const baseFiles = buildPackage();
  const baseManifest = baseFiles.get("manifest.json")!;
  const baseManifestBytes = Buffer.byteLength(baseManifest, "utf8");

  await validateBusinessImportPackage(
    new MemoryBusinessImportReader(baseFiles),
    limitsWith({ manifestBytes: baseManifestBytes }),
  );
  const manifestOver = new Map(baseFiles);
  manifestOver.set("manifest.json", `${baseManifest} `);
  await assert.rejects(
    () =>
      validateBusinessImportPackage(
        new MemoryBusinessImportReader(manifestOver),
        limitsWith({ manifestBytes: baseManifestBytes }),
      ),
    (error: unknown) =>
      error instanceof BusinessImportError &&
      error.code === "manifest_too_large",
  );
  const manifestOverNoStat = {
    readFile: async (path: string) => {
      if (path === "manifest.json") return Buffer.from(`${baseManifest} `);
      const error = new Error("missing") as Error & { code?: string };
      error.code = "ENOENT";
      throw error;
    },
  };
  await assert.rejects(
    () =>
      validateBusinessImportPackage(
        manifestOverNoStat,
        limitsWith({ manifestBytes: baseManifestBytes }),
      ),
    (error: unknown) =>
      error instanceof BusinessImportError &&
      error.code === "manifest_too_large",
  );

  const hour = rowWithNulls("BusinessHour");
  hour.id = "h1";
  const entityPackage = buildPackage({ BusinessHour: [hour] });
  const entityContent = entityPackage.get("entities/BusinessHour.ndjson")!;
  const entityBytes = Buffer.byteLength(entityContent, "utf8");
  await validateBusinessImportPackage(
    new MemoryBusinessImportReader(entityPackage),
    limitsWith({ entityFileBytes: entityBytes }),
  );
  const entityOver = new Map(entityPackage);
  entityOver.set("entities/BusinessHour.ndjson", `${entityContent}x`);
  await assert.rejects(
    () =>
      validateBusinessImportPackage(
        new MemoryBusinessImportReader(entityOver),
        limitsWith({ entityFileBytes: entityBytes }),
      ),
    (error: unknown) =>
      error instanceof BusinessImportError &&
      error.code === "entity_file_too_large",
  );
  const entityOverNoStat = {
    readFile: async (path: string) => {
      const value = entityOver.get(path);
      if (value === undefined) {
        const error = new Error("missing") as Error & { code?: string };
        error.code = "ENOENT";
        throw error;
      }
      return value;
    },
  };
  await assert.rejects(
    () =>
      validateBusinessImportPackage(
        entityOverNoStat,
        limitsWith({ entityFileBytes: entityBytes }),
      ),
    (error: unknown) =>
      error instanceof BusinessImportError &&
      error.code === "entity_file_too_large",
  );

  const line = JSON.stringify(hour);
  const lineBytes = Buffer.byteLength(line, "utf8");
  await validateBusinessImportPackage(
    new MemoryBusinessImportReader(entityPackage),
    limitsWith({ ndjsonLineBytes: lineBytes }),
  );
  await assert.rejects(
    () =>
      validateBusinessImportPackage(
        new MemoryBusinessImportReader(entityPackage),
        limitsWith({ ndjsonLineBytes: lineBytes - 1 }),
      ),
    (error: unknown) =>
      error instanceof BusinessImportError && error.code === "line_too_long",
  );
  const invalidLongLine = `{${"x".repeat(80)}\n`;
  const rawPackage = buildPackage(
    {},
    { rawRecords: { BusinessHour: invalidLongLine } },
  );
  await assert.rejects(
    () =>
      validateBusinessImportPackage(
        new MemoryBusinessImportReader(rawPackage),
        limitsWith({ ndjsonLineBytes: 40 }),
      ),
    (error: unknown) =>
      error instanceof BusinessImportError && error.code === "line_too_long",
  );

  const hour2 = { ...hour, id: "h2" };
  const hour3 = { ...hour, id: "h3" };
  await validateBusinessImportPackage(
    new MemoryBusinessImportReader(
      buildPackage({ BusinessHour: [hour, hour2] }),
    ),
    limitsWith({ recordsPerEntity: 2 }),
  );
  await assert.rejects(
    () =>
      validateBusinessImportPackage(
        new MemoryBusinessImportReader(
          buildPackage({ BusinessHour: [hour, hour2, hour3] }),
        ),
        limitsWith({ recordsPerEntity: 2 }),
      ),
    (error: unknown) =>
      error instanceof BusinessImportError && error.code === "too_many_records",
  );

  const mediaRecord = rowWithNulls("MediaAsset");
  mediaRecord.id = "m1";
  mediaRecord.filename = "f.bin";
  mediaRecord.mimeType = "image/png";
  mediaRecord.size = 3;
  const mediaPackage = buildPackage({ MediaAsset: [mediaRecord] });
  const mediaManifest = readManifestObject(mediaPackage);
  mediaManifest.media = {
    count: 1,
    totalBytes: 3,
    items: [
      {
        id: "m1",
        filename: "f.bin",
        mimeType: "image/png",
        size: 3,
        checksum: sha256("abc"),
        file: "media/m1.bin",
      },
    ],
  };
  writeManifestObject(mediaPackage, mediaManifest);
  mediaPackage.set("media/m1.bin", "abc");
  await validateBusinessImportPackage(
    new MemoryBusinessImportReader(mediaPackage),
    limitsWith({ mediaTotalBytes: 3, mediaFileBytes: 3 }),
  );
  await assert.rejects(
    () =>
      validateBusinessImportPackage(
        new MemoryBusinessImportReader(mediaPackage),
        limitsWith({ mediaTotalBytes: 2, mediaFileBytes: 3 }),
      ),
    (error: unknown) =>
      error instanceof BusinessImportError && error.code === "media_too_large",
  );
  await assert.rejects(
    () =>
      validateBusinessImportPackage(
        new MemoryBusinessImportReader(mediaPackage),
        limitsWith({ mediaTotalBytes: 3, mediaFileBytes: 2 }),
      ),
    (error: unknown) =>
      error instanceof BusinessImportError && error.code === "media_too_large",
  );

  const mediaManifestJson = mediaPackage.get("manifest.json")!;
  let mediaRead = false;
  await assert.rejects(
    () =>
      validateBusinessImportPackage(
        {
          stat: async (path) => {
            if (path === "manifest.json") {
              return {
                size: Buffer.byteLength(mediaManifestJson, "utf8"),
                isFile: true,
              };
            }
            if (path === "media/m1.bin") {
              return { size: 4, isFile: true };
            }
            const value = mediaPackage.get(path);
            return value === undefined
              ? null
              : { size: Buffer.byteLength(value, "utf8"), isFile: true };
          },
          readFile: async (path) => {
            if (path === "media/m1.bin") {
              mediaRead = true;
              throw new Error("No debe leerse media sobredimensionada");
            }
            const value = mediaPackage.get(path);
            if (value === undefined) {
              const error = new Error("missing") as Error & { code?: string };
              error.code = "ENOENT";
              throw error;
            }
            return value;
          },
        },
        limitsWith({ mediaTotalBytes: 3, mediaFileBytes: 3 }),
      ),
    (error: unknown) =>
      error instanceof BusinessImportError && error.code === "media_too_large",
  );
  assert.equal(mediaRead, false);
});
