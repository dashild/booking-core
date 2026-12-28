import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import test, { before } from "node:test";

import { config } from "dotenv";
import { NextRequest } from "next/server";
// @ts-expect-error pg no incluye declaraciones de tipos en este proyecto.
import { Client } from "pg";

// Base aislada derivada de .env.development.local antes de la primera query.
config({ path: ".env.development.local", quiet: true });
const baseDatabaseUrl = process.env.DATABASE_URL;
if (!baseDatabaseUrl) throw new Error("Falta DATABASE_URL en .env.development.local.");
const sourceDatabaseUrl: string = baseDatabaseUrl;
const testUrl = new URL(sourceDatabaseUrl);
testUrl.pathname = "/booking_core_testing_csv";
process.env.DATABASE_URL = testUrl.toString();
process.env.DIRECT_URL = testUrl.toString();

const TEST_CSV_DATABASE = "booking_core_testing_csv";

async function ensureTestDatabaseAndMigrations(): Promise<void> {
  const maintenanceUrl = new URL(sourceDatabaseUrl);
  maintenanceUrl.pathname = "/postgres";
  let admin: InstanceType<typeof Client>;
  try {
    admin = new Client({ connectionString: maintenanceUrl.toString() });
    await admin.connect();
  } catch {
    const current = new URL(sourceDatabaseUrl);
    admin = new Client({ connectionString: current.toString() });
    await admin.connect();
  }
  try {
    await admin.query(`CREATE DATABASE "${TEST_CSV_DATABASE}"`);
  } catch (error) {
    if (
      !(
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        (error as { code?: string }).code === "42P04"
      )
    ) {
      throw error;
    }
  } finally {
    await admin.end();
  }
  const result = spawnSync(
    "pnpm",
    ["prisma", "migrate", "deploy"],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        DATABASE_URL: testUrl.toString(),
        DIRECT_URL: testUrl.toString(),
      },
      encoding: "utf8",
    },
  );
  if (result.status !== 0) {
    throw new Error(`prisma migrate deploy falló: ${result.stderr || result.stdout}`);
  }
}

before(async () => {
  await ensureTestDatabaseAndMigrations();
});

import { GET as csvExportGet } from "../../src/app/api/csv-export/[token]/route";
import {
  AUDIT_EVENT_TYPES,
} from "../../src/domain/audit";
import { sha256Hex } from "../../src/domain/csv";
import { createCustomerWithContacts } from "../../src/domain/customer-contacts";
import {
  CustomerCsvError,
  cleanupExpiredCsvImports,
  confirmCustomerCsvImport,
  createCustomerCsvExport,
  hashCustomerCsvFileContent,
  previewCustomerCsv,
} from "../../src/domain/customer-csv";
import { PermissionDeniedError } from "../../src/domain/rbac";
import { prisma } from "../../src/lib/prisma";

type PermissionKey =
  | "customer.import"
  | "customer.export"
  | "customer.edit_contact"
  | "customer.edit_notes"
  | "customer.view_contact"
  | "customer.view_notes"
  | "customer.view";

const FULL_IMPORT: PermissionKey[] = [
  "customer.import",
  "customer.edit_contact",
  "customer.edit_notes",
  "customer.view",
];
const FULL_EXPORT: PermissionKey[] = [
  "customer.export",
  "customer.view_contact",
  "customer.view_notes",
];

interface CreatedState {
  userIds: string[];
  roleKeys: string[];
  customerIds: string[];
  bulkPrefixes: string[];
  staffIds: string[];
}

const state: CreatedState = {
  userIds: [],
  roleKeys: [],
  customerIds: [],
  bulkPrefixes: [],
  staffIds: [],
};

let phoneSequence = 0;
function randomPhone(): string {
  phoneSequence += 1;
  const tail = String(Math.floor(100000 + Math.random() * 899999));
  return `+346${tail}${String(phoneSequence).padStart(3, "0")}`.slice(0, 13);
}

async function createActor(
  label: string,
  permissions: PermissionKey[],
): Promise<{ id: string; roleKey: string }> {
  const suffix = randomUUID().slice(0, 8);
  const roleKey = `csv-${label}-${suffix}`.slice(0, 40);
  await prisma.role.create({
    data: {
      key: roleKey,
      name: `CSV ${label} ${suffix}`,
      builtIn: false,
      permissions: {
        create: permissions.map((permission) => ({ permission })),
      },
    },
  });
  state.roleKeys.push(roleKey);
  const user = await prisma.user.create({
    data: {
      id: randomUUID(),
      name: `CSV ${label}`,
      email: `csv-${label}-${suffix}@example.test`,
      emailVerified: true,
      role: roleKey,
    },
    select: { id: true },
  });
  state.userIds.push(user.id);
  return { id: user.id, roleKey };
}

async function createExistingCustomer(input: {
  firstName: string;
  lastName: string;
  phone?: string;
  email?: string | null;
}): Promise<{ id: string }> {
  const created = await createCustomerWithContacts(prisma, {
    firstName: input.firstName,
    lastName: input.lastName,
    phone: input.phone ?? randomPhone(),
    email: input.email ?? null,
  });
  state.customerIds.push(created.id);
  return created;
}

function customerWithEmail(email: string) {
  return {
    contacts: {
      some: {
        type: "email" as const,
        value: { equals: email, mode: "insensitive" as const },
      },
    },
  };
}

async function cleanup(): Promise<void> {
  if (state.customerIds.length > 0) {
    await prisma.customer.deleteMany({
      where: { id: { in: state.customerIds } },
    });
  }
  for (const prefix of state.bulkPrefixes) {
    await prisma.customer.deleteMany({
      where: { id: { startsWith: prefix } },
    });
  }
  if (state.staffIds.length > 0) {
    await prisma.staff.deleteMany({ where: { id: { in: state.staffIds } } });
  }
  if (state.userIds.length > 0) {
    await prisma.csvExportToken.deleteMany({
      where: { actorUserId: { in: state.userIds } },
    });
    await prisma.idempotencyRecord.deleteMany({
      where: { actorKey: { in: state.userIds } },
    });
    await prisma.csvImportJob.deleteMany({
      where: { actorUserId: { in: state.userIds } },
    });
    await prisma.user.deleteMany({ where: { id: { in: state.userIds } } });
  }
  if (state.roleKeys.length > 0) {
    await prisma.role.deleteMany({ where: { key: { in: state.roleKeys } } });
  }
  state.customerIds = [];
  state.userIds = [];
  state.roleKeys = [];
  state.bulkPrefixes = [];
  state.staffIds = [];
}

function auditHasPii(
  event: {
    reason: string | null;
    oldValues: unknown;
    newValues: unknown;
  },
  sensitive: readonly string[],
): boolean {
  const serialized = JSON.stringify({
    reason: event.reason,
    oldValues: event.oldValues,
    newValues: event.newValues,
  });
  return sensitive.some((value) => value.length > 0 && serialized.includes(value));
}

test("CSV preview sin escritura, filas sanitizadas, auditoría sin PII e importación parcial", async () => {
  try {
    const actor = await createActor("full", FULL_IMPORT);
    const suffix = randomUUID().slice(0, 8);
    const pExisting = randomPhone();
    const existing = await createExistingCustomer({
      firstName: "Existente",
      lastName: `Base${suffix}`,
      phone: pExisting,
      email: `existente-${suffix}@example.test`,
    });

    const p1 = randomPhone();
    const p2 = randomPhone();
    const p3 = randomPhone();
    const p4 = randomPhone();
    const emailAna = `ana-${suffix}@Example.TEST`;
    const emailEva = `eva-${suffix}@example.test`;
    const note = `Nota interna ${suffix}`;
    const csvText = [
      "firstName,lastName,phone,email,active,internalNotes",
      `Ana,Uno${suffix},${p1},${emailAna},true,${note}`,
      `Luis,Dos${suffix},no-es-tel,luis-${suffix}@,maybe,`,
      `Bea,Tres${suffix},${p2},${emailAna},true,`,
      `Carla,Cuatro${suffix},${pExisting},existente-${suffix}@example.test,false,`,
      `,Cinco${suffix},${p3},cinco-${suffix}@example.test,true,`,
      `Eva,Seis${suffix},${p4},${emailEva},false,`,
    ].join("\r\n");

    const customerCountBefore = await prisma.customer.count();
    const preview = await previewCustomerCsv({
      actorUserId: actor.id,
      csvText,
      filename: "../../clientes.csv",
      mode: "partial",
    });
    const customerCountAfter = await prisma.customer.count();
    assert.equal(customerCountAfter, customerCountBefore, "El preview no debe escribir clientes.");
    assert.equal(preview.status, "preview");
    assert.equal(preview.filename, "clientes.csv");
    assert.equal(preview.rowCount, 6);
    assert.equal(preview.summary.total, 6);
    assert.equal(preview.summary.valid, 2);
    assert.equal(preview.summary.error, 2);
    assert.equal(preview.summary.duplicate, 2);
    assert.equal(preview.summary.duplicateInFile, 1);
    assert.equal(preview.summary.duplicateExisting, 1);
    assert.equal(preview.fileHash, hashCustomerCsvFileContent(csvText));
    assert.deepEqual(preview.columns, [
      "firstName",
      "lastName",
      "phone",
      "email",
      "active",
      "internalNotes",
    ]);
    assert.ok(preview.expiresAt.getTime() > Date.now());

    const previewSerialized = JSON.stringify(preview);
    for (const sensitive of [emailAna, emailEva, p1, p2, p3, p4, note]) {
      assert.ok(
        !previewSerialized.toLowerCase().includes(sensitive.toLowerCase()),
        `El DTO de preview no debe exponer ${sensitive}`,
      );
    }

    const job = await prisma.csvImportJob.findUniqueOrThrow({
      where: { id: preview.jobId },
      include: { rows: { orderBy: { rowNumber: "asc" } } },
    });
    assert.equal(job.actorUserId, actor.id);
    assert.equal(job.status, "preview");
    assert.equal(job.rowCount, 6);
    assert.equal(job.fileHash, hashCustomerCsvFileContent(csvText));
    assert.equal(job.fileSize, Buffer.byteLength(csvText, "utf8"));
    assert.equal(job.mode, "partial");
    assert.equal(job.rows.length, 6);
    assert.deepEqual(
      job.rows.map((row) => row.status),
      ["valid", "error", "duplicate", "duplicate", "error", "valid"],
    );
    assert.deepEqual(
      (job.rows[1].errorCodes as string[]).slice().sort(),
      ["invalid_active", "invalid_email", "invalid_phone"],
    );
    assert.deepEqual(job.rows[2].errorCodes, ["duplicate_in_file"]);
    assert.deepEqual(job.rows[3].errorCodes, ["duplicate_existing"]);
    assert.equal(job.rows[3].duplicateOfCustomerId, existing.id);
    assert.deepEqual(job.rows[4].errorCodes, ["missing_first_name"]);
    for (const row of job.rows) {
      assert.match(row.rowHash, /^[0-9a-f]{64}$/);
      assert.ok(!JSON.stringify(row.errorCodes).includes("@example.test"));
      assert.ok(!(row.errorMessage ?? "").includes("@example.test"));
      assert.ok(!(row.errorMessage ?? "").includes(p1));
      assert.equal(row.customerId, null);
    }
    const jobSummarySerialized = JSON.stringify(job.summary).toLowerCase();
    for (const sensitive of [emailAna, emailEva, p1, p2, p3, p4, note]) {
      assert.ok(
        !jobSummarySerialized.includes(sensitive.toLowerCase()),
        `El summary almacenado no debe tener PII en claro (${sensitive})`,
      );
    }

    const previewAudit = await prisma.auditEvent.findFirst({
      where: {
        eventType: AUDIT_EVENT_TYPES.customerCsvPreviewed,
        entityId: preview.jobId,
      },
    });
    assert.ok(previewAudit);
    assert.equal(previewAudit.actorUserId, actor.id);
    assert.equal(
      auditHasPii(previewAudit, [emailAna, emailEva, p1, p2, note]),
      false,
    );
    const previewAuditJson = JSON.stringify(previewAudit.newValues);
    assert.ok(previewAuditJson.includes('"rowCount":6'));
    assert.ok(previewAuditJson.includes('"errorCount":2'));
    assert.ok(previewAuditJson.includes('"skippedCount":2'));
    assert.ok(!previewAuditJson.includes('"counts"'));
    assert.ok(!previewAuditJson.includes('"statusCounts"'));

    // Confirmación parcial: solo entran las dos filas válidas.
    const result = await confirmCustomerCsvImport({
      actorUserId: actor.id,
      jobId: preview.jobId,
      mode: "partial",
    });
    assert.equal(result.status, "completed");
    assert.equal(result.idempotent, false);
    assert.equal(result.importedCount, 2);
    assert.equal(result.errorCount, 2);
    assert.equal(result.duplicateCount, 2);
    assert.equal(result.skippedCount, 4);
    assert.equal(result.rows.length, 6);
    const importedRows = result.rows.filter((row) => row.status === "imported");
    assert.equal(importedRows.length, 2);
    for (const row of importedRows) {
      assert.ok(row.customerId);
      state.customerIds.push(row.customerId!);
    }
    const duplicateRow = result.rows.find((row) => row.rowNumber === 5);
    assert.equal(duplicateRow?.status, "duplicate");
    assert.equal(duplicateRow?.duplicateOfCustomerId, existing.id);

    const ana = await prisma.customer.findFirstOrThrow({
      where: customerWithEmail(`ana-${suffix}@example.test`),
      include: { contacts: true },
    });
    assert.equal(ana.firstName, "Ana");
    assert.equal(ana.active, true);
    assert.equal(ana.internalNotes, note);
    const anaPrimaryPhone = ana.contacts.find(
      (contact) => contact.type === "phone" && contact.isPrimary,
    );
    assert.equal(anaPrimaryPhone?.value, p1);
    assert.equal(
      ana.contacts.find((contact) => contact.type === "email")?.value,
      `ana-${suffix}@example.test`,
    );

    const eva = await prisma.customer.findFirstOrThrow({
      where: customerWithEmail(emailEva.toLowerCase()),
    });
    assert.equal(eva.active, false);
    assert.equal(eva.internalNotes, null);

    // Ninguna fila inválida o duplicada se escribió.
    const leakedContacts = await prisma.customerContact.findMany({
      where: { value: { in: [p2, p3] } },
      select: { id: true },
    });
    assert.equal(leakedContacts.length, 0);
    const invalidEmails = await prisma.customer.findMany({
      where: {
        contacts: {
          some: {
            type: "email",
            value: { in: [`luis-${suffix}@`, `cinco-${suffix}@example.test`] },
          },
        },
      },
      select: { id: true },
    });
    assert.equal(invalidEmails.length, 0);

    const completedJob = await prisma.csvImportJob.findUniqueOrThrow({
      where: { id: preview.jobId },
    });
    assert.equal(completedJob.status, "completed");
    assert.ok(completedJob.completedAt);
    assert.ok(completedJob.confirmedAt);
    assert.equal(completedJob.summary && typeof completedJob.summary === "object", true);
    assert.ok(
      !JSON.stringify(completedJob.summary)
        .toLowerCase()
        .includes(emailAna.toLowerCase()),
    );

    const importAudit = await prisma.auditEvent.findFirst({
      where: {
        eventType: AUDIT_EVENT_TYPES.customerCsvImported,
        entityId: preview.jobId,
      },
    });
    assert.ok(importAudit);
    assert.equal(
      auditHasPii(importAudit, [emailAna, emailEva, p1, p2, note]),
      false,
    );
    const importAuditJson = JSON.stringify(importAudit.newValues);
    assert.ok(importAuditJson.includes('"importedCount":2'));
    assert.ok(importAuditJson.includes('"errorCount":2'));
    assert.ok(importAuditJson.includes('"skippedCount":4'));
    assert.ok(!importAuditJson.includes('"counts"'));
    assert.ok(!importAuditJson.includes('"statusCounts"'));
  } finally {
    await cleanup();
  }
});

test("confirmación atómica: rollback completo si aparece un duplicado tras el preview", async () => {
  try {
    const actor = await createActor("atomic", FULL_IMPORT);
    const suffix = randomUUID().slice(0, 8);
    const p1 = randomPhone();
    const p2 = randomPhone();
    const email1 = `atom1-${suffix}@example.test`;
    const email2 = `atom2-${suffix}@example.test`;
    const csvText = [
      "firstName,lastName,phone,email,active",
      `Uno,Atom${suffix},${p1},${email1},true`,
      `Dos,Atom${suffix},${p2},${email2},true`,
    ].join("\n");

    const preview = await previewCustomerCsv({
      actorUserId: actor.id,
      csvText,
      filename: "atomico.csv",
      mode: "atomic",
    });
    assert.equal(preview.summary.valid, 2);

    // Entre preview y confirmación aparece un cliente que colisiona con la fila 2.
    await createExistingCustomer({
      firstName: "Tardio",
      lastName: `Atom${suffix}`,
      phone: p2,
      email: email2,
    });

    await assert.rejects(
      confirmCustomerCsvImport({
        actorUserId: actor.id,
        jobId: preview.jobId,
        mode: "atomic",
      }),
      (error: unknown) =>
        error instanceof CustomerCsvError && error.code === "duplicate_existing",
    );

    const createdFirst = await prisma.customer.findFirst({
      where: customerWithEmail(email1),
      select: { id: true },
    });
    assert.equal(createdFirst, null, "La transacción atómica debe revertir la fila 1.");
    const contacts = await prisma.customerContact.findMany({
      where: { value: p1 },
      select: { id: true },
    });
    assert.equal(contacts.length, 0);

    const job = await prisma.csvImportJob.findUniqueOrThrow({
      where: { id: preview.jobId },
      include: { rows: { orderBy: { rowNumber: "asc" } } },
    });
    assert.equal(job.status, "failed");
    assert.ok(job.completedAt);
    assert.ok(
      !JSON.stringify(job.summary).toLowerCase().includes(email1.toLowerCase()),
    );
    assert.ok(job.rows.every((row) => row.status === "valid" && row.customerId === null));

    const failedAudit = await prisma.auditEvent.findFirst({
      where: {
        eventType: AUDIT_EVENT_TYPES.customerCsvImported,
        entityId: preview.jobId,
      },
      orderBy: { createdAt: "desc" },
    });
    assert.ok(failedAudit);
    assert.ok(JSON.stringify(failedAudit.newValues).includes('"status":"failed"'));

    // Un atomic válido sí importa todas las filas.
    const email3 = `atom3-${suffix}@example.test`;
    const email4 = `atom4-${suffix}@example.test`;
    const okCsv = [
      "firstName,lastName,phone,email,active",
      `Tres,Atom${suffix},${randomPhone()},${email3},true`,
      `Cuatro,Atom${suffix},${randomPhone()},${email4},false`,
    ].join("\n");
    const previewOk = await previewCustomerCsv({
      actorUserId: actor.id,
      csvText: okCsv,
      filename: "atomico-ok.csv",
      mode: "atomic",
    });
    const result = await confirmCustomerCsvImport({
      actorUserId: actor.id,
      jobId: previewOk.jobId,
      mode: "atomic",
    });
    assert.equal(result.importedCount, 2);
    assert.equal(result.errorCount, 0);
    for (const row of result.rows) {
      if (row.customerId) state.customerIds.push(row.customerId);
    }
    const inactive = await prisma.customer.findFirstOrThrow({
      where: customerWithEmail(email4),
    });
    assert.equal(inactive.active, false);
  } finally {
    await cleanup();
  }
});

test("idempotencia por job/idempotencyKey, reintentos sin duplicar y expiración de preview", async () => {
  try {
    const actor = await createActor("idem", FULL_IMPORT);
    const suffix = randomUUID().slice(0, 8);
    const phone = randomPhone();
    const email = `idem-${suffix}@example.test`;
    const csvText = [
      "firstName,lastName,phone,email,active",
      `Idem,Uno${suffix},${phone},${email},true`,
    ].join("\n");

    const preview = await previewCustomerCsv({
      actorUserId: actor.id,
      csvText,
      filename: "idem.csv",
    });
    const key = `idem-${suffix}`;
    const first = await confirmCustomerCsvImport({
      actorUserId: actor.id,
      jobId: preview.jobId,
      mode: "partial",
      idempotencyKey: key,
    });
    assert.equal(first.importedCount, 1);
    assert.equal(first.idempotent, false);
    for (const row of first.rows) {
      if (row.customerId) state.customerIds.push(row.customerId);
    }

    const second = await confirmCustomerCsvImport({
      actorUserId: actor.id,
      jobId: preview.jobId,
      mode: "partial",
      idempotencyKey: key,
    });
    assert.equal(second.idempotent, true);
    assert.equal(second.importedCount, 1);

    const third = await confirmCustomerCsvImport({
      actorUserId: actor.id,
      jobId: preview.jobId,
      mode: "partial",
    });
    assert.equal(third.idempotent, true);
    assert.equal(third.importedCount, 1);

    const emailCount = await prisma.customer.count({
      where: customerWithEmail(email),
    });
    assert.equal(emailCount, 1, "Reintentar no debe duplicar el cliente.");

    // Misma clave de idempotencia en otro job -> conflicto.
    const otherPreview = await previewCustomerCsv({
      actorUserId: actor.id,
      csvText: [
        "firstName,lastName,phone,email,active",
        `Otro,Uno${suffix},${randomPhone()},otro-${suffix}@example.test,true`,
      ].join("\n"),
      filename: "otro.csv",
    });
    await assert.rejects(
      confirmCustomerCsvImport({
        actorUserId: actor.id,
        jobId: otherPreview.jobId,
        mode: "partial",
        idempotencyKey: key,
      }),
      (error: unknown) =>
        error instanceof CustomerCsvError && error.code === "idempotency_conflict",
    );

    // Preview caducado: no importa.
    const expiredPreview = await previewCustomerCsv({
      actorUserId: actor.id,
      csvText: [
        "firstName,lastName,phone,email,active",
        `Caducado,Uno${suffix},${randomPhone()},caducado-${suffix}@example.test,true`,
      ].join("\n"),
      filename: "caducado.csv",
    });
    await prisma.csvImportJob.update({
      where: { id: expiredPreview.jobId },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    await assert.rejects(
      confirmCustomerCsvImport({
        actorUserId: actor.id,
        jobId: expiredPreview.jobId,
        mode: "partial",
      }),
      (error: unknown) => error instanceof CustomerCsvError && error.code === "expired",
    );
    const expiredCustomer = await prisma.customer.findFirst({
      where: customerWithEmail(`caducado-${suffix}@example.test`),
      select: { id: true },
    });
    assert.equal(expiredCustomer, null);
  } finally {
    await cleanup();
  }
});

test("permisos de importación, columnas sensibles, propiedad del job y exportación", async () => {
  try {
    const suffix = randomUUID().slice(0, 8);
    const baseCsv = [
      "firstName,lastName,phone,email,active",
      `Permiso,Uno${suffix},${randomPhone()},permiso-${suffix}@example.test,true`,
    ].join("\n");
    const notesCsv = [
      "firstName,lastName,phone,email,active,internalNotes",
      `Notas,Uno${suffix},${randomPhone()},notas-${suffix}@example.test,true,Nota`,
    ].join("\n");

    const noImport = await createActor("noimport", ["customer.view"]);
    await assert.rejects(
      previewCustomerCsv({
        actorUserId: noImport.id,
        csvText: baseCsv,
        filename: "permiso.csv",
      }),
      (error: unknown) => error instanceof PermissionDeniedError,
    );

    const importNoContact = await createActor("nocontact", ["customer.import"]);
    await assert.rejects(
      previewCustomerCsv({
        actorUserId: importNoContact.id,
        csvText: baseCsv,
        filename: "permiso.csv",
      }),
      (error: unknown) => error instanceof PermissionDeniedError,
    );

    const importNoNotes = await createActor("nonotes", [
      "customer.import",
      "customer.edit_contact",
    ]);
    await assert.rejects(
      previewCustomerCsv({
        actorUserId: importNoNotes.id,
        csvText: notesCsv,
        filename: "notas.csv",
      }),
      (error: unknown) => error instanceof PermissionDeniedError,
    );
    const allowedNoNotes = await previewCustomerCsv({
      actorUserId: importNoNotes.id,
      csvText: baseCsv,
      filename: "permiso.csv",
    });
    assert.equal(allowedNoNotes.summary.valid, 1);

    // Otro actor con permisos no puede confirmar un job ajeno.
    const owner = await createActor("owner", FULL_IMPORT);
    const foreignJail = await previewCustomerCsv({
      actorUserId: owner.id,
      csvText: baseCsv,
      filename: "ajeno.csv",
    });
    await assert.rejects(
      confirmCustomerCsvImport({
        actorUserId: importNoNotes.id,
        jobId: foreignJail.jobId,
        mode: "partial",
      }),
      (error: unknown) => error instanceof CustomerCsvError && error.code === "not_found",
    );

    // Exportación: permisos por columna y minimización.
    const noExport = await createActor("noexport", ["customer.view"]);
    await assert.rejects(
      createCustomerCsvExport({ actorUserId: noExport.id }),
      (error: unknown) => error instanceof PermissionDeniedError,
    );

    const exportBase = await createActor("exportbase", ["customer.export"]);
    await assert.rejects(
      createCustomerCsvExport({
        actorUserId: exportBase.id,
        columns: ["firstName", "phone"],
      }),
      (error: unknown) => error instanceof PermissionDeniedError,
    );
    await assert.rejects(
      createCustomerCsvExport({
        actorUserId: exportBase.id,
        columns: ["firstName", "email"],
      }),
      (error: unknown) => error instanceof PermissionDeniedError,
    );
    await assert.rejects(
      createCustomerCsvExport({
        actorUserId: exportBase.id,
        columns: ["firstName", "internalNotes"],
      }),
      (error: unknown) => error instanceof PermissionDeniedError,
    );
    const minimal = await createCustomerCsvExport({ actorUserId: exportBase.id });
    assert.deepEqual(minimal.columns, ["firstName", "lastName", "active"]);

    const exportContact = await createActor("exportcontact", [
      "customer.export",
      "customer.view_contact",
    ]);
    await assert.rejects(
      createCustomerCsvExport({
        actorUserId: exportContact.id,
        columns: ["firstName", "internalNotes"],
      }),
      (error: unknown) => error instanceof PermissionDeniedError,
    );
    const withContact = await createCustomerCsvExport({
      actorUserId: exportContact.id,
      columns: ["firstName", "phone", "email"],
    });
    assert.deepEqual(withContact.columns, ["firstName", "phone", "email"]);

    const exportNotes = await createActor("exportnotes", [
      "customer.export",
      "customer.view_notes",
    ]);
    await assert.rejects(
      createCustomerCsvExport({
        actorUserId: exportNotes.id,
        columns: ["firstName", "phone"],
      }),
      (error: unknown) => error instanceof PermissionDeniedError,
    );
    const withNotes = await createCustomerCsvExport({
      actorUserId: exportNotes.id,
      columns: ["firstName", "internalNotes"],
    });
    assert.deepEqual(withNotes.columns, ["firstName", "internalNotes"]);
  } finally {
    await cleanup();
  }
});

test("exportación CSV: token hash/TTL/single-use, cabeceras, BOM, escape e inyección neutralizada", async () => {
  try {
    const actor = await createActor("exportfull", FULL_EXPORT);
    const suffix = randomUUID().slice(0, 8);
    const phone = randomPhone();
    const email = `export-${suffix}@example.test`;
    const dangerousFirst = `=HYPERLINK("http://evil.example/${suffix}")`;
    const dangerousNotes = `=cmd|'/C calc'!A0\nsegunda linea, "comillas"`;
    const activeCustomer = await createExistingCustomer({
      firstName: dangerousFirst,
      lastName: `Pérez, "Q"${suffix}`,
      phone,
      email,
    });
    await prisma.customer.update({
      where: { id: activeCustomer.id },
      data: { internalNotes: dangerousNotes },
    });
    const inactive = await createExistingCustomer({
      firstName: `Inactivo${suffix}`,
      lastName: "Export",
      phone: randomPhone(),
      email: `inactivo-${suffix}@example.test`,
    });
    await prisma.customer.update({
      where: { id: inactive.id },
      data: { active: false },
    });

    const before = Date.now();
    const created = await createCustomerCsvExport({
      actorUserId: actor.id,
      columns: ["firstName", "lastName", "phone", "email", "active", "internalNotes"],
      filters: { active: true },
    });
    assert.ok(created.url.startsWith("/api/csv-export/"));
    const token = created.url.split("/").pop()!;
    assert.match(token, /^[A-Za-z0-9_-]{20,}$/);
    assert.ok(created.expiresAt.getTime() >= before + 9 * 60_000);
    assert.ok(created.expiresAt.getTime() <= Date.now() + 11 * 60_000);

    const stored = await prisma.csvExportToken.findUniqueOrThrow({
      where: { tokenHash: sha256Hex(token) },
    });
    assert.notEqual(stored.tokenHash, token);
    assert.equal(stored.actorUserId, actor.id);
    assert.deepEqual(stored.columns, [
      "firstName",
      "lastName",
      "phone",
      "email",
      "active",
      "internalNotes",
    ]);
    assert.deepEqual(stored.filters, { active: true });
    assert.equal(stored.consumedAt, null);
    assert.equal(stored.revokedAt, null);

    const exportAudit = await prisma.auditEvent.findFirst({
      where: {
        eventType: AUDIT_EVENT_TYPES.customerCsvExported,
        entityId: stored.id,
      },
    });
    assert.ok(exportAudit);
    assert.equal(
      auditHasPii(exportAudit, [email, phone, dangerousFirst, dangerousNotes]),
      false,
    );

    const request = new NextRequest(`http://localhost${created.url}`);
    const response = await csvExportGet(request, {
      params: Promise.resolve({ token }),
    });
    assert.equal(response.status, 200);
    assert.equal(
      response.headers.get("content-type"),
      "text/csv; charset=utf-8",
    );
    const disposition = response.headers.get("content-disposition") ?? "";
    assert.ok(disposition.startsWith('attachment; filename="clientes-'));
    assert.ok(disposition.includes(".csv"));
    assert.ok(!disposition.includes(".."));
    assert.ok(!disposition.includes("\r") && !disposition.includes("\n"));
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(response.headers.get("referrer-policy"), "no-referrer");

    const buffer = Buffer.from(await response.arrayBuffer());
    const body = buffer.toString("utf8");
    assert.ok(body.startsWith("\uFEFF"), "Debe incluir BOM UTF-8");
    const { parseCsv } = await import("../../src/domain/csv");
    const parsed = parseCsv(body);
    assert.deepEqual(parsed.headers, [
      "firstName",
      "lastName",
      "phone",
      "email",
      "active",
      "internalNotes",
    ]);
    const row = parsed.rows.find((entry) =>
      entry.cells[1]?.includes(suffix),
    );
    assert.ok(row, "La fila exportada debe incluirse");
    assert.equal(row.cells[0], `'=HYPERLINK("http://evil.example/${suffix}")`);
    assert.equal(row.cells[1], `Pérez, "Q"${suffix}`);
    assert.equal(row.cells[2], `'${phone}`);
    assert.equal(row.cells[3], email);
    assert.equal(row.cells[4], "true");
    assert.ok(row.cells[5].startsWith("'=cmd|'/C calc'!A0"));
    assert.ok(row.cells[5].includes("\nsegunda linea, \"comillas\""));
    assert.ok(body.includes('"Pérez, ""Q""'), "Las comillas deben escaparse");
    assert.ok(
      !parsed.rows.some((entry) => entry.cells[0]?.includes(`Inactivo${suffix}`)),
      "El filtro active=true debe excluir inactivos",
    );

    // Single-use: el segundo intento falla.
    const second = await csvExportGet(
      new NextRequest(`http://localhost${created.url}`),
      { params: Promise.resolve({ token }) },
    );
    assert.equal(second.status, 404);
    assert.equal(second.headers.get("cache-control"), "no-store");
    assert.equal(second.headers.get("x-content-type-options"), "nosniff");
    assert.equal(second.headers.get("referrer-policy"), "no-referrer");

    // Consumo concurrente: solo una petición obtiene el CSV.
    const concurrent = await createCustomerCsvExport({
      actorUserId: actor.id,
      columns: ["firstName"],
    });
    const concurrentToken = concurrent.url.split("/").pop()!;
    const concurrentResponses = await Promise.all([
      csvExportGet(new NextRequest(`http://localhost${concurrent.url}`), {
        params: Promise.resolve({ token: concurrentToken }),
      }),
      csvExportGet(new NextRequest(`http://localhost${concurrent.url}`), {
        params: Promise.resolve({ token: concurrentToken }),
      }),
    ]);
    assert.deepEqual(
      concurrentResponses.map((entry) => entry.status).sort(),
      [200, 404],
    );

    // Token caducado.
    const expired = await createCustomerCsvExport({
      actorUserId: actor.id,
      columns: ["firstName"],
    });
    const expiredToken = expired.url.split("/").pop()!;
    await prisma.csvExportToken.update({
      where: { tokenHash: sha256Hex(expiredToken) },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    const expiredResponse = await csvExportGet(
      new NextRequest(`http://localhost${expired.url}`),
      { params: Promise.resolve({ token: expiredToken }) },
    );
    assert.equal(expiredResponse.status, 404);

    // Token revocado.
    const revoked = await createCustomerCsvExport({
      actorUserId: actor.id,
      columns: ["firstName"],
    });
    const revokedToken = revoked.url.split("/").pop()!;
    await prisma.csvExportToken.update({
      where: { tokenHash: sha256Hex(revokedToken) },
      data: { revokedAt: new Date() },
    });
    const revokedResponse = await csvExportGet(
      new NextRequest(`http://localhost${revoked.url}`),
      { params: Promise.resolve({ token: revokedToken }) },
    );
    assert.equal(revokedResponse.status, 404);

    // Token inexistente/malformado.
    const invalidResponse = await csvExportGet(
      new NextRequest("http://localhost/api/csv-export/no-existe"),
      { params: Promise.resolve({ token: "no-existe" }) },
    );
    assert.equal(invalidResponse.status, 404);
  } finally {
    await cleanup();
  }
});

test("confirmación rechaza cambiar el modo entre preview y confirmación", async () => {
  try {
    const actor = await createActor("mode", FULL_IMPORT);
    const suffix = randomUUID().slice(0, 8);
    const emailPartial = `modo-p-${suffix}@example.test`;
    const csvPartial = [
      "firstName,lastName,phone,email,active",
      `ModoP,Uno${suffix},${randomPhone()},${emailPartial},true`,
    ].join("\n");

    const previewPartial = await previewCustomerCsv({
      actorUserId: actor.id,
      csvText: csvPartial,
      filename: "modo-parcial.csv",
      mode: "partial",
    });
    await assert.rejects(
      confirmCustomerCsvImport({
        actorUserId: actor.id,
        jobId: previewPartial.jobId,
        mode: "atomic",
      }),
      (error: unknown) =>
        error instanceof CustomerCsvError && error.code === "mode_conflict",
    );
    const untouchedJob = await prisma.csvImportJob.findUniqueOrThrow({
      where: { id: previewPartial.jobId },
    });
    assert.equal(untouchedJob.status, "preview");
    assert.equal(
      await prisma.customer.count({ where: customerWithEmail(emailPartial) }),
      0,
    );
    const ok = await confirmCustomerCsvImport({
      actorUserId: actor.id,
      jobId: previewPartial.jobId,
      mode: "partial",
    });
    assert.equal(ok.importedCount, 1);
    for (const row of ok.rows) {
      if (row.customerId) state.customerIds.push(row.customerId);
    }

    const emailAtomic = `modo-a-${suffix}@example.test`;
    const csvAtomic = [
      "firstName,lastName,phone,email,active",
      `ModoA,Dos${suffix},${randomPhone()},${emailAtomic},true`,
    ].join("\n");
    const previewAtomic = await previewCustomerCsv({
      actorUserId: actor.id,
      csvText: csvAtomic,
      filename: "modo-atomico.csv",
      mode: "atomic",
    });
    await assert.rejects(
      confirmCustomerCsvImport({
        actorUserId: actor.id,
        jobId: previewAtomic.jobId,
        mode: "partial",
      }),
      (error: unknown) =>
        error instanceof CustomerCsvError && error.code === "mode_conflict",
    );
    assert.equal(
      await prisma.customer.count({ where: customerWithEmail(emailAtomic) }),
      0,
    );
    const atomicOk = await confirmCustomerCsvImport({
      actorUserId: actor.id,
      jobId: previewAtomic.jobId,
      mode: "atomic",
    });
    assert.equal(atomicOk.importedCount, 1);
    for (const row of atomicOk.rows) {
      if (row.customerId) state.customerIds.push(row.customerId);
    }
  } finally {
    await cleanup();
  }
});

test("cleanupExpiredCsvImports cancela previews caducados, limpia el payload cifrado y bloquea confirmación", async () => {
  try {
    const actor = await createActor("cleanup", FULL_IMPORT);
    const suffix = randomUUID().slice(0, 8);
    const email = `expirado-${suffix}@example.test`;
    const csvText = [
      "firstName,lastName,phone,email,active",
      `Expira,Uno${suffix},${randomPhone()},${email},true`,
    ].join("\n");

    const preview = await previewCustomerCsv({
      actorUserId: actor.id,
      csvText,
      filename: "expira.csv",
    });
    await prisma.csvImportJob.update({
      where: { id: preview.jobId },
      data: { expiresAt: new Date(Date.now() - 5_000) },
    });
    const cleanupResult = await cleanupExpiredCsvImports();
    assert.ok(cleanupResult.expired >= 1);

    const expiredJob = await prisma.csvImportJob.findUniqueOrThrow({
      where: { id: preview.jobId },
      include: { rows: true },
    });
    assert.equal(expiredJob.status, "expired");
    assert.equal(expiredJob.rows.length, 1);
    const summaryJson = JSON.stringify(expiredJob.summary);
    assert.ok(!summaryJson.includes("staged"));
    assert.ok(!summaryJson.includes("payload"));
    assert.ok(!summaryJson.toLowerCase().includes(email.toLowerCase()));

    await assert.rejects(
      confirmCustomerCsvImport({
        actorUserId: actor.id,
        jobId: preview.jobId,
        mode: "partial",
      }),
      (error: unknown) =>
        error instanceof CustomerCsvError && error.code === "expired",
    );
    assert.equal(
      await prisma.customer.count({ where: customerWithEmail(email) }),
      0,
    );

    // Un preview nuevo limpia automáticamente otros previews caducados.
    const stalePreview = await previewCustomerCsv({
      actorUserId: actor.id,
      csvText: [
        "firstName,lastName,phone,email,active",
        `Viejo,Uno${suffix},${randomPhone()},viejo-${suffix}@example.test,true`,
      ].join("\n"),
      filename: "viejo.csv",
    });
    await prisma.csvImportJob.update({
      where: { id: stalePreview.jobId },
      data: { expiresAt: new Date(Date.now() - 5_000) },
    });
    await previewCustomerCsv({
      actorUserId: actor.id,
      csvText: [
        "firstName,lastName,phone,email,active",
        `Nuevo,Dos${suffix},${randomPhone()},nuevo-${suffix}@example.test,true`,
      ].join("\n"),
      filename: "nuevo.csv",
    });
    const staleJob = await prisma.csvImportJob.findUniqueOrThrow({
      where: { id: stalePreview.jobId },
    });
    assert.equal(staleJob.status, "expired");
    assert.ok(!JSON.stringify(staleJob.summary).includes("staged"));
  } finally {
    await cleanup();
  }
});

test("confirmaciones concurrentes del mismo contacto se serializan entre jobs", async () => {
  try {
    const actor = await createActor("race", FULL_IMPORT);
    const suffix = randomUUID().slice(0, 8);

    // Partial vs partial: uno importa, el otro detecta duplicado.
    const email = `carrera-p-${suffix}@example.test`;
    const phone = randomPhone();
    const csvPartial = [
      "firstName,lastName,phone,email,active",
      `CarreraP,Uno${suffix},${phone},${email},true`,
    ].join("\n");
    const previewA = await previewCustomerCsv({
      actorUserId: actor.id,
      csvText: csvPartial,
      filename: "carrera-a.csv",
      mode: "partial",
    });
    const previewB = await previewCustomerCsv({
      actorUserId: actor.id,
      csvText: [
        "firstName,lastName,phone,email,active",
        `CarreraP2,Dos${suffix},${phone},${email},true`,
      ].join("\n"),
      filename: "carrera-b.csv",
      mode: "partial",
    });
    const partialResults = await Promise.allSettled([
      confirmCustomerCsvImport({
        actorUserId: actor.id,
        jobId: previewA.jobId,
        mode: "partial",
      }),
      confirmCustomerCsvImport({
        actorUserId: actor.id,
        jobId: previewB.jobId,
        mode: "partial",
      }),
    ]);
    assert.ok(
      partialResults.every((result) => result.status === "fulfilled"),
      "Ambos partial deben completarse reportando duplicado",
    );
    const fulfilledPartial = partialResults
      .filter(
        (result): result is PromiseFulfilledResult<Awaited<ReturnType<typeof confirmCustomerCsvImport>>> =>
          result.status === "fulfilled",
      )
      .map((result) => result.value);
    assert.deepEqual(
      fulfilledPartial.map((result) => result.importedCount).sort(),
      [0, 1],
    );
    const duplicateResult = fulfilledPartial.find(
      (result) => result.importedCount === 0,
    );
    assert.equal(duplicateResult?.duplicateCount, 1);
    assert.equal(duplicateResult?.rows[0]?.status, "duplicate");
    assert.ok(
      duplicateResult?.rows[0]?.errorCodes.includes("duplicate_existing"),
    );
    const importedPartial = fulfilledPartial.find(
      (result) => result.importedCount === 1,
    );
    for (const row of importedPartial?.rows ?? []) {
      if (row.customerId) state.customerIds.push(row.customerId);
    }
    assert.equal(
      await prisma.customer.count({ where: customerWithEmail(email) }),
      1,
    );

    // Atomic vs atomic: uno importa y el otro revierte por duplicado.
    const emailAtomic = `carrera-a-${suffix}@example.test`;
    const phoneAtomic = randomPhone();
    const previewC = await previewCustomerCsv({
      actorUserId: actor.id,
      csvText: [
        "firstName,lastName,phone,email,active",
        `CarreraA,Uno${suffix},${phoneAtomic},${emailAtomic},true`,
      ].join("\n"),
      filename: "carrera-c.csv",
      mode: "atomic",
    });
    const previewD = await previewCustomerCsv({
      actorUserId: actor.id,
      csvText: [
        "firstName,lastName,phone,email,active",
        `CarreraA2,Dos${suffix},${phoneAtomic},${emailAtomic},true`,
      ].join("\n"),
      filename: "carrera-d.csv",
      mode: "atomic",
    });
    const atomicResults = await Promise.allSettled([
      confirmCustomerCsvImport({
        actorUserId: actor.id,
        jobId: previewC.jobId,
        mode: "atomic",
      }),
      confirmCustomerCsvImport({
        actorUserId: actor.id,
        jobId: previewD.jobId,
        mode: "atomic",
      }),
    ]);
    const fulfilledAtomic = atomicResults.filter(
      (result): result is PromiseFulfilledResult<Awaited<ReturnType<typeof confirmCustomerCsvImport>>> =>
        result.status === "fulfilled",
    );
    const rejectedAtomic = atomicResults.filter(
      (result): result is PromiseRejectedResult => result.status === "rejected",
    );
    assert.equal(fulfilledAtomic.length, 1);
    assert.equal(rejectedAtomic.length, 1);
    assert.equal(fulfilledAtomic[0].value.importedCount, 1);
    assert.ok(
      rejectedAtomic[0].reason instanceof CustomerCsvError &&
        rejectedAtomic[0].reason.code === "duplicate_existing",
    );
    for (const row of fulfilledAtomic[0].value.rows) {
      if (row.customerId) state.customerIds.push(row.customerId);
    }
    assert.equal(
      await prisma.customer.count({ where: customerWithEmail(emailAtomic) }),
      1,
    );
    const raceJobs = await prisma.csvImportJob.findMany({
      where: { id: { in: [previewC.jobId, previewD.jobId] } },
      select: { status: true },
    });
    assert.deepEqual(raceJobs.map((job) => job.status).sort(), [
      "completed",
      "failed",
    ]);
  } finally {
    await cleanup();
  }
});

test("exportación: fechas inválidas rechazadas y truncado explícito por límite de filas", async () => {
  try {
    const actor = await createActor("exportlimit", FULL_EXPORT);
    const suffix = randomUUID().slice(0, 8);

    await assert.rejects(
      createCustomerCsvExport({
        actorUserId: actor.id,
        columns: ["firstName"],
        filters: { createdFrom: "2026-02-31" },
      }),
      (error: unknown) =>
        error instanceof CustomerCsvError && error.code === "invalid_filter",
    );
    await assert.rejects(
      createCustomerCsvExport({
        actorUserId: actor.id,
        columns: ["firstName"],
        filters: { createdTo: "2026-13-01" },
      }),
      (error: unknown) =>
        error instanceof CustomerCsvError && error.code === "invalid_filter",
    );
    await assert.rejects(
      createCustomerCsvExport({
        actorUserId: actor.id,
        columns: ["firstName"],
        filters: { createdFrom: "2026-03-02", createdTo: "2026-03-01" },
      }),
      (error: unknown) =>
        error instanceof CustomerCsvError && error.code === "invalid_filter",
    );

    const prefix = `bulk-${suffix}-`;
    state.bulkPrefixes.push(prefix);
    await prisma.customer.createMany({
      data: Array.from({ length: 1001 }, (_, index) => ({
        id: `${prefix}${String(index).padStart(4, "0")}`,
        firstName: `Bulk${index}`,
        lastName: `Bulk${suffix}`,
        active: true,
      })),
    });
    const created = await createCustomerCsvExport({
      actorUserId: actor.id,
      columns: ["firstName"],
      filters: { active: true },
    });
    const token = created.url.split("/").pop()!;
    const response = await csvExportGet(
      new NextRequest(`http://localhost${created.url}`),
      { params: Promise.resolve({ token }) },
    );
    assert.equal(response.status, 413);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(response.headers.get("referrer-policy"), "no-referrer");
    const payload = (await response.json()) as { ok: boolean; error: string };
    assert.equal(payload.ok, false);
    assert.match(payload.error, /límite de 1000 filas/);
    const stored = await prisma.csvExportToken.findUniqueOrThrow({
      where: { tokenHash: sha256Hex(token) },
    });
    assert.ok(stored.consumedAt, "El token single-use se consume al intentar la descarga");
  } finally {
    await cleanup();
  }
});

test("ruta de exportación revalida permisos actuales y audita el consumo real", async () => {
  try {
    const actor = await createActor("routecheck", FULL_EXPORT);
    const suffix = randomUUID().slice(0, 8);
    const email = `route-${suffix}@example.test`;
    await createExistingCustomer({
      firstName: `Route${suffix}`,
      lastName: "Check",
      phone: randomPhone(),
      email,
    });

    const exportA = await createCustomerCsvExport({
      actorUserId: actor.id,
      columns: ["firstName", "email", "active"],
    });
    const tokenA = exportA.url.split("/").pop()!;
    const roleKey = actor.roleKey;
    await prisma.rolePermission.delete({
      where: {
        roleKey_permission: { roleKey, permission: "customer.export" },
      },
    });
    const deniedByRole = await csvExportGet(
      new NextRequest(`http://localhost${exportA.url}`),
      { params: Promise.resolve({ token: tokenA }) },
    );
    assert.equal(deniedByRole.status, 404);
    assert.equal(deniedByRole.headers.get("referrer-policy"), "no-referrer");
    const rowA = await prisma.csvExportToken.findUniqueOrThrow({
      where: { tokenHash: sha256Hex(tokenA) },
    });
    assert.equal(rowA.consumedAt, null, "No se consume si el actor perdió permisos");

    await prisma.rolePermission.create({
      data: { roleKey, permission: "customer.export" },
    });
    const allowed = await csvExportGet(
      new NextRequest(`http://localhost${exportA.url}`),
      { params: Promise.resolve({ token: tokenA }) },
    );
    assert.equal(allowed.status, 200);
    assert.equal(allowed.headers.get("referrer-policy"), "no-referrer");

    const auditEvents = await prisma.auditEvent.findMany({
      where: {
        eventType: AUDIT_EVENT_TYPES.customerCsvExported,
        entityId: rowA.id,
      },
      orderBy: { createdAt: "asc" },
    });
    assert.equal(auditEvents.length, 2, "Un evento de creación y otro de consumo");
    const consumptionAudit = auditEvents.find((event) =>
      event.reason?.includes("consumida"),
    );
    assert.ok(consumptionAudit);
    const newValues = consumptionAudit.newValues as Record<string, unknown>;
    assert.equal(newValues.exportTokenId, rowA.id);
    assert.equal(newValues.status, "consumed");
    assert.equal(newValues.consumed, true);
    assert.ok(
      Array.isArray(newValues.changedFields) &&
        newValues.changedFields.includes("consumed"),
    );
    assert.equal(typeof newValues.rowCount, "number");
    assert.equal(auditHasPii(consumptionAudit, [email]), false);

    const replay = await csvExportGet(
      new NextRequest(`http://localhost${exportA.url}`),
      { params: Promise.resolve({ token: tokenA }) },
    );
    assert.equal(replay.status, 404);
    assert.equal(
      await prisma.auditEvent.count({
        where: {
          eventType: AUDIT_EVENT_TYPES.customerCsvExported,
          entityId: rowA.id,
        },
      }),
      2,
      "Reintentar un token consumido no debe auditar otra descarga",
    );

    // Permiso de contacto revocado tras crear el token.
    const exportB = await createCustomerCsvExport({
      actorUserId: actor.id,
      columns: ["firstName", "phone"],
    });
    const tokenB = exportB.url.split("/").pop()!;
    await prisma.rolePermission.delete({
      where: {
        roleKey_permission: { roleKey, permission: "customer.view_contact" },
      },
    });
    const deniedContact = await csvExportGet(
      new NextRequest(`http://localhost${exportB.url}`),
      { params: Promise.resolve({ token: tokenB }) },
    );
    assert.equal(deniedContact.status, 404);
    const rowB = await prisma.csvExportToken.findUniqueOrThrow({
      where: { tokenHash: sha256Hex(tokenB) },
    });
    assert.equal(rowB.consumedAt, null);

    // Permiso de notas revocado tras crear el token.
    const exportC = await createCustomerCsvExport({
      actorUserId: actor.id,
      columns: ["firstName", "internalNotes"],
    });
    const tokenC = exportC.url.split("/").pop()!;
    await prisma.rolePermission.delete({
      where: {
        roleKey_permission: { roleKey, permission: "customer.view_notes" },
      },
    });
    const deniedNotes = await csvExportGet(
      new NextRequest(`http://localhost${exportC.url}`),
      { params: Promise.resolve({ token: tokenC }) },
    );
    assert.equal(deniedNotes.status, 404);
    const rowC = await prisma.csvExportToken.findUniqueOrThrow({
      where: { tokenHash: sha256Hex(tokenC) },
    });
    assert.equal(rowC.consumedAt, null);

    // Actor eliminado.
    const deletedActor = await createActor("routedeleted", FULL_EXPORT);
    const exportD = await createCustomerCsvExport({
      actorUserId: deletedActor.id,
      columns: ["firstName"],
    });
    const tokenD = exportD.url.split("/").pop()!;
    await prisma.user.delete({ where: { id: deletedActor.id } });
    const deniedDeleted = await csvExportGet(
      new NextRequest(`http://localhost${exportD.url}`),
      { params: Promise.resolve({ token: tokenD }) },
    );
    assert.equal(deniedDeleted.status, 404);
    const rowD = await prisma.csvExportToken.findUniqueOrThrow({
      where: { tokenHash: sha256Hex(tokenD) },
    });
    assert.equal(rowD.consumedAt, null);

    // Profesional inactivo vinculado al actor.
    const inactiveActor = await createActor("routeinactive", FULL_EXPORT);
    const exportE = await createCustomerCsvExport({
      actorUserId: inactiveActor.id,
      columns: ["firstName"],
    });
    const tokenE = exportE.url.split("/").pop()!;
    const inactiveStaff = await prisma.staff.create({
      data: {
        firstName: "Inactivo",
        lastName: suffix,
        userId: inactiveActor.id,
        active: false,
      },
      select: { id: true },
    });
    state.staffIds.push(inactiveStaff.id);
    const deniedInactive = await csvExportGet(
      new NextRequest(`http://localhost${exportE.url}`),
      { params: Promise.resolve({ token: tokenE }) },
    );
    assert.equal(deniedInactive.status, 404);
    const rowE = await prisma.csvExportToken.findUniqueOrThrow({
      where: { tokenHash: sha256Hex(tokenE) },
    });
    assert.equal(rowE.consumedAt, null);
  } finally {
    await cleanup();
  }
});

test("rate limit compartido por actor en exportación y preview", async () => {
  try {
    const exportActor = await createActor("rateexport", ["customer.export"]);
    for (let index = 0; index < 30; index += 1) {
      await createCustomerCsvExport({
        actorUserId: exportActor.id,
        columns: ["firstName"],
      });
    }
    await assert.rejects(
      createCustomerCsvExport({
        actorUserId: exportActor.id,
        columns: ["firstName"],
      }),
      (error: unknown) =>
        error instanceof CustomerCsvError && error.code === "rate_limited",
    );

    const previewActor = await createActor("ratepreview", [
      "customer.import",
      "customer.edit_contact",
    ]);
    const suffix = randomUUID().slice(0, 8);
    const csvText = [
      "firstName,lastName,phone,email,active",
      `Rate,Uno${suffix},${randomPhone()},rate-${suffix}@example.test,true`,
    ].join("\n");
    for (let index = 0; index < 60; index += 1) {
      await previewCustomerCsv({
        actorUserId: previewActor.id,
        csvText,
        filename: `rate-${index}.csv`,
      });
    }
    await assert.rejects(
      previewCustomerCsv({
        actorUserId: previewActor.id,
        csvText,
        filename: "rate-extra.csv",
      }),
      (error: unknown) =>
        error instanceof CustomerCsvError && error.code === "rate_limited",
    );
  } finally {
    await cleanup();
  }
});
