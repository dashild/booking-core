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
    formatVersion: 2,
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
  assert.ok(
    !BUSINESS_EXPORT_ORDER.includes("StaffServiceLegacyLink"),
    "El formato v2 no debe exportar la tabla puente legacy StaffServiceLegacyLink.",
  );
  assert.ok(
    !BUSINESS_EXPORT_ORDER.includes("_ServiceToStaff"),
    "El formato v2 no debe exportar la tabla puente legacy _ServiceToStaff.",
  );
  assert.throws(
    () => getBusinessEntityDefinition("StaffServiceLegacyLink"),
    /desconocida/,
  );
  // El modelo único no tiene columnas legacy en Booking ni contacto en Customer.
  assert.ok(!columns("Customer").includes("phone"));
  assert.ok(!columns("Customer").includes("email"));
  assert.ok(columns("CustomerContact").includes("isPrimary"));
  for (const legacyBookingColumn of [
    "staffId",
    "serviceId",
    "startsAt",
    "endsAt",
    "occupiedUntil",
    "durationMinutes",
    "status",
    "bufferMinutes",
    "interruptionReason",
    "occupancyExempt",
    "snapshotStatus",
  ]) {
    assert.equal(
      columns("Booking").includes(legacyBookingColumn),
      false,
      `Booking.${legacyBookingColumn} no debe existir en el formato v2.`,
    );
  }
  assert.ok(columns("Booking").includes("policySnapshot"));
  assert.ok(columns("BookingItem").includes("policySnapshot"));
  assert.ok(columns("BookingItem").includes("interruptionReason"));
  assert.ok(columns("BookingEnvelope").includes("staffId"));
  assert.ok(columns("BookingGap").includes("staffId"));
  assert.ok(columns("StaffAllocation").includes("staffId"));
  assert.ok(!columns("Booking").includes("staffId"));
  assert.ok(!columns("Booking").includes("serviceId"));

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

test("BC-DIST-01: manifiesto v2 valida versión, entidades, rutas y campos prohibidos", () => {
  const parsed = parseBusinessExportManifest(validManifestObject());
  assert.equal(parsed.formatVersion, 2);
  assert.equal(parsed.source.app, "booking-core");
  assert.equal(Object.keys(parsed.entities).length, BUSINESS_EXPORT_ENTITIES.length);

  const assertCode = (input: unknown, code: string) => {
    assert.throws(
      () => parseBusinessExportManifest(input),
      (error: unknown) =>
        error instanceof BusinessImportError && error.code === code,
    );
  };

  // v1 (modelo legacy con StaffServiceLegacyLink) se rechaza explícitamente.
  const version1 = validManifestObject();
  version1.formatVersion = 1;
  assertCode(version1, "unsupported_version");

  const version3 = validManifestObject();
  version3.formatVersion = 3;
  assertCode(version3, "unsupported_version");

  // La entidad puente legacy tampoco se acepta aunque el manifiesto sea v2.
  const legacyEntity = validManifestObject();
  (legacyEntity.entities as Record<string, unknown>).StaffServiceLegacyLink = {
    file: "entities/StaffServiceLegacyLink.ndjson",
    format: "ndjson",
    count: 0,
    checksum: EMPTY_SHA256,
  };
  assertCode(legacyEntity, "unsupported_version");

  const legacyRawEntity = validManifestObject();
  (legacyRawEntity.entities as Record<string, unknown>)._ServiceToStaff = {
    file: "entities/_ServiceToStaff.ndjson",
    format: "ndjson",
    count: 0,
    checksum: EMPTY_SHA256,
  };
  assertCode(legacyRawEntity, "unsupported_version");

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

  // La lista de excluidas debe ser exacta: falta Hold.
  const missingExcluded = validManifestObject();
  missingExcluded.excludedEntities = [...EXCLUDED_BUSINESS_ENTITY_NAMES].filter(
    (name) => name !== "Hold",
  );
  assertCode(missingExcluded, "invalid_manifest");

  const legacyExcluded = validManifestObject();
  legacyExcluded.excludedEntities = [...EXCLUDED_BUSINESS_ENTITY_NAMES].filter(
    (name) => name !== "WaitlistOfferEmail" && name !== "WaitlistAccessToken",
  );
  assert.doesNotThrow(() => parseBusinessExportManifest(legacyExcluded));
  assert.equal(isExcludedBusinessEntityName("WaitlistAccessToken"), true);

  const duplicateExcluded = validManifestObject();
  duplicateExcluded.excludedEntities = [
    ...EXCLUDED_BUSINESS_ENTITY_NAMES,
    "Hold",
  ];
  assertCode(duplicateExcluded, "invalid_manifest");
});

function semanticBasePackage() {
  const policySnapshot = {
    allowCancellation: false,
    allowRescheduling: false,
    cancellationMinutes: 1440,
    reschedulingMinutes: 1440,
  };
  const customer = rowWithNulls("Customer");
  customer.id = "cust-1";
  customer.active = true;
  const contact = rowWithNulls("CustomerContact");
  contact.id = "contact-1";
  contact.customerId = "cust-1";
  contact.type = "phone";
  contact.value = "+34600111222";
  contact.isPrimary = true;
  const service = rowWithNulls("Service");
  service.id = "service-1";
  const staff = rowWithNulls("Staff");
  staff.id = "staff-1";
  const staffService = rowWithNulls("StaffService");
  staffService.id = "staff-service-1";
  staffService.staffId = "staff-1";
  staffService.serviceId = "service-1";
  const booking = rowWithNulls("Booking");
  booking.id = "booking-1";
  booking.customerId = "cust-1";
  booking.currency = "EUR";
  booking.priceCents = 1500;
  booking.policySnapshot = policySnapshot;
  const item = rowWithNulls("BookingItem");
  item.id = "item-1";
  item.bookingId = "booking-1";
  item.serviceId = "service-1";
  item.staffId = null;
  item.order = 1;
  item.startsAt = "2027-02-01T10:00:00.000Z";
  item.endsAt = "2027-02-01T10:30:00.000Z";
  item.currency = "EUR";
  item.priceCents = 1500;
  item.serviceNameSnapshot = "Corte";
  item.policySnapshot = policySnapshot;
  item.fulfillment = "scheduled";
  const envelope = rowWithNulls("BookingEnvelope");
  envelope.id = "envelope-1";
  envelope.bookingId = "booking-1";
  envelope.staffId = null;
  envelope.envelopeFrom = "2027-02-01T10:00:00.000Z";
  envelope.envelopeUntil = "2027-02-01T10:30:00.000Z";
  envelope.gapMinutes = 0;
  const entities: Record<string, Array<Record<string, unknown>>> = {
    Customer: [customer],
    CustomerContact: [contact],
    Service: [service],
    Staff: [staff],
    StaffService: [staffService],
    Booking: [booking],
    BookingItem: [item],
    BookingEnvelope: [envelope],
  };
  return {
    entities,
    booking,
    item,
    envelope,
    contact,
    policySnapshot,
  };
}

test("BC-DIST-01 v2: validación semántica rechaza combinaciones incoherentes del modelo único", async () => {
  const base = semanticBasePackage();
  await validateBusinessImportPackage(
    new MemoryBusinessImportReader(buildPackage(base.entities)),
  );

  const assertSemantics = async (
    entities: Record<string, Array<Record<string, unknown>>>,
    pattern: RegExp,
  ) => {
    await assert.rejects(
      () =>
        validateBusinessImportPackage(
          new MemoryBusinessImportReader(buildPackage(entities)),
        ),
      (error: unknown) =>
        error instanceof BusinessImportError &&
        error.code === "invalid_semantics" &&
        pattern.test(error.message),
    );
  };

  // Cliente activo sin teléfono primario en CustomerContact.
  const noPhone = semanticBasePackage();
  noPhone.contact.isPrimary = false;
  await assertSemantics(noPhone.entities, /sin teléfono primario/);

  // Dos contactos primarios del mismo tipo para un cliente.
  const secondPrimary = semanticBasePackage();
  const otherPhone = {
    ...secondPrimary.contact,
    id: "contact-2",
    value: "+34600999888",
    isPrimary: true,
  };
  secondPrimary.entities.CustomerContact.push(otherPhone);
  await assertSemantics(secondPrimary.entities, /más de un contacto primario/);

  // Reserva sin items.
  const noItems = semanticBasePackage();
  noItems.entities.BookingItem = [];
  await assertSemantics(noItems.entities, /sin ningún BookingItem/);

  // Reserva sin envelope.
  const noEnvelope = semanticBasePackage();
  noEnvelope.entities.BookingEnvelope = [];
  await assertSemantics(noEnvelope.entities, /sin BookingEnvelope/);

  // Suma de priceCents de items no cancelados distinta de Booking.priceCents.
  const priceMismatch = semanticBasePackage();
  priceMismatch.item.priceCents = 1400;
  await assertSemantics(priceMismatch.entities, /La suma de priceCents/);

  // Moneda de item distinta a la reserva.
  const currencyMismatch = semanticBasePackage();
  currencyMismatch.item.currency = "USD";
  await assertSemantics(currencyMismatch.entities, /moneda del item/);

  // policySnapshot incompleto en la reserva.
  const incompletePolicy = semanticBasePackage();
  incompletePolicy.booking.policySnapshot = { allowCancellation: true };
  await assertSemantics(incompletePolicy.entities, /policySnapshot/);

  // Item con profesional sin StaffService para el par staff/servicio.
  const missingStaffService = semanticBasePackage();
  missingStaffService.item.staffId = "staff-1";
  missingStaffService.item.staffNameSnapshot = "Profesional";
  missingStaffService.entities.StaffService = [];
  await assertSemantics(missingStaffService.entities, /StaffService/);

  // Envelope que no cubre el item.
  const shortEnvelope = semanticBasePackage();
  shortEnvelope.envelope.envelopeUntil = "2027-02-01T10:20:00.000Z";
  await assertSemantics(shortEnvelope.entities, /envelopeUntil es anterior/);

  // Gap fuera del envelope.
  const gap = rowWithNulls("BookingGap");
  gap.id = "gap-1";
  gap.bookingId = "booking-1";
  gap.staffId = null;
  gap.startsAt = "2027-02-01T11:00:00.000Z";
  gap.endsAt = "2027-02-01T11:10:00.000Z";
  const gapOutside = semanticBasePackage();
  gapOutside.entities = {
    ...gapOutside.entities,
    BookingGap: [gap],
  };
  await assertSemantics(gapOutside.entities, /fuera del envelope/);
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
