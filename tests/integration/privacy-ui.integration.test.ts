import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";

import { config } from "dotenv";
// @ts-expect-error pg no incluye declaraciones de tipos en este proyecto.
import { Client } from "pg";

config({ path: ".env.development.local", quiet: true });

const sourceUrl = process.env.DATABASE_URL;
if (!sourceUrl) {
  throw new Error("Falta DATABASE_URL para el test de UI de privacidad.");
}
const targetUrl = new URL(sourceUrl);
targetUrl.pathname = "/booking_core_testing_privui";
const target = targetUrl.toString();

process.env.DATABASE_URL = target;
process.env.DIRECT_URL = target;

async function ensureDatabase() {
  const maintenanceUrl = new URL(sourceUrl!);
  maintenanceUrl.pathname = "/postgres";
  let admin: InstanceType<typeof Client>;
  try {
    admin = new Client({ connectionString: maintenanceUrl.toString() });
    await admin.connect();
  } catch {
    admin = new Client({ connectionString: sourceUrl! });
    await admin.connect();
  }
  try {
    await admin.query(`CREATE DATABASE "booking_core_testing_privui"`);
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
}

function migrate() {
  const result = spawnSync("pnpm", ["prisma", "migrate", "deploy"], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: target, DIRECT_URL: target },
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error(
      `prisma migrate deploy falló: ${result.stderr || result.stdout}`,
    );
  }
}

let prisma: typeof import("../../src/lib/prisma").prisma;
let core: typeof import("../../src/lib/privacy-actions-core");
let privacy: typeof import("../../src/domain/privacy");
let privacyExport: typeof import("../../src/lib/privacy-export");
let rbac: typeof import("../../src/domain/rbac");
let ui: typeof import("../../src/lib/privacy-ui");

const ALL_DATA_TABLES = [
  '"CsvExportToken"',
  '"CsvImportRow"',
  '"CsvImportJob"',
  '"InternalNotification"',
  '"NotificationPreference"',
  '"NotificationReminderRule"',
  '"NotificationTemplateVersion"',
  '"NotificationTemplate"',
  '"RetentionRun"',
  '"RetentionPolicy"',
  '"AnonymizationRecord"',
  '"PrivacyRequestEvent"',
  '"PrivacyRequest"',
  '"CustomerContactVerification"',
  '"BookingBeneficiary"',
  '"CustomerPreference"',
  '"CustomerConsent"',
  '"ConsentDefinition"',
  '"CustomerCustomFieldValue"',
  '"CustomFieldDefinition"',
  '"twoFactor"',
  '"AuditRedaction"',
  '"AuditEvent"',
  '"CustomerIdentityVerification"',
  '"CustomerAccountLink"',
  '"CustomerMerge"',
  '"CustomerBlockEvent"',
  '"CustomerContact"',
  '"GuestVerification"',
  '"BookingAccessToken"',
  '"BookingEvent"',
  '"NotificationMessage"',
  '"BookingItem"',
  '"StaffAllocation"',
  '"BookingEnvelope"',
  '"BookingGap"',
  '"Hold"',
  '"WaitlistOffer"',
  '"WaitlistEntry"',
  '"GroupSessionSeat"',
  '"GroupSessionEnrollment"',
  '"GroupSession"',
  '"Series"',
  '"Booking"',
  '"StaffAbsence"',
  '"StaffHour"',
  '"ManualBlock"',
  '"BusinessClosure"',
  '"BusinessHour"',
  '"RateLimitEvent"',
  '"MediaAsset"',
  '"IdempotencyRecord"',
  '"Session"',
  '"Account"',
  '"Verification"',
  '"Customer"',
  '"Staff"',
  '"Service"',
  '"User"',
  '"BusinessSettings"',
].join(", ");

async function resetData() {
  await prisma.$executeRawUnsafe(
    `TRUNCATE TABLE ${ALL_DATA_TABLES} RESTART IDENTITY CASCADE`,
  );
  for (const permission of [
    "privacy.view",
    "privacy.review",
    "privacy.execute",
    "privacy.retention",
    "audit.view",
    "audit.redact",
  ]) {
    await prisma.rolePermission.upsert({
      where: { roleKey_permission: { roleKey: "owner", permission } },
      create: { roleKey: "owner", permission },
      update: {},
    });
  }
}

before(async () => {
  await ensureDatabase();
  migrate();
  ({ prisma } = await import("../../src/lib/prisma"));
  core = await import("../../src/lib/privacy-actions-core");
  privacy = await import("../../src/domain/privacy");
  privacyExport = await import("../../src/lib/privacy-export");
  rbac = await import("../../src/domain/rbac");
  ui = await import("../../src/lib/privacy-ui");
});

after(async () => {
  if (prisma) await prisma.$disconnect();
});

beforeEach(async () => {
  await resetData();
});

function suffix(): string {
  return randomUUID().slice(0, 8);
}

function uniquePhone(): string {
  return `+3467${Math.floor(10000000 + Math.random() * 89999999)}`;
}

async function createActor(
  role: "owner" | "receptionist" | "staff" | "customer",
  label: string = role,
) {
  const tag = suffix();
  return prisma.user.create({
    data: {
      id: randomUUID(),
      name: `${label} ${tag}`,
      email: `${label}-${tag}@example.test`,
      emailVerified: true,
      role,
    },
    select: { id: true, email: true, role: true },
  });
}

async function createCustomer(tag = suffix(), userId?: string | null) {
  const email = `cliente-${tag}@example.test`;
  const phone = uniquePhone();
  const customer = await prisma.customer.create({
    data: {
      firstName: `Nombre${tag}`,
      lastName: `Apellido${tag}`,
      locale: "es-ES",
      userId: userId ?? null,
    },
    select: { id: true, firstName: true, lastName: true },
  });
  await prisma.customerContact.createMany({
    data: [
      { customerId: customer.id, type: "phone", value: phone, isPrimary: true },
      { customerId: customer.id, type: "email", value: email, isPrimary: true },
    ],
  });
  return { ...customer, emailText: email, phone, tag };
}

test("acciones cliente: solicitud propia, cancelación, exportación temporal y permisos", async () => {
  const customerUser = await createActor("customer", "cliente");
  const customer = await createCustomer(suffix(), customerUser.id);
  const otherUser = await createActor("customer", "otro");
  await createCustomer(suffix(), otherUser.id);

  await assert.rejects(
    core.submitOwnPrivacyRequest({
      userId: customerUser.id,
      type: "restriction",
      reason: "Tipo no soportado",
    }),
    (error: unknown) =>
      error instanceof privacy.PrivacyError && error.code === "invalid",
  );

  const created = await core.submitOwnPrivacyRequest({
    userId: customerUser.id,
    type: "access",
    reason: "Quiero acceder a mis datos",
    idempotencyKey: `own-${suffix()}`,
  });
  assert.equal(created.status, "pending");
  assert.equal(created.customerId, customer.id);
  assert.equal(created.requesterUserId, customerUser.id);

  await assert.rejects(
    core.cancelOwnPrivacyRequest({
      userId: otherUser.id,
      requestId: created.id,
    }),
    (error: unknown) =>
      error instanceof privacy.PrivacyError && error.code === "forbidden",
  );

  const cancelled = await core.cancelOwnPrivacyRequest({
    userId: customerUser.id,
    requestId: created.id,
    reason: "Ya no hace falta",
  });
  assert.equal(cancelled.status, "cancelled");
  assert.equal(cancelled.resolution, "Ya no hace falta");
  await assert.rejects(
    core.cancelOwnPrivacyRequest({
      userId: customerUser.id,
      requestId: created.id,
    }),
    (error: unknown) =>
      error instanceof privacy.PrivacyError &&
      error.code === "invalid_transition",
  );

  const grant = await core.requestOwnPrivacyExport({ userId: customerUser.id });
  assert.ok(grant.token.length >= 20);
  assert.equal(grant.customerId, customer.id);
  assert.equal(grant.downloadUrl, ui.privacyExportDownloadPath(grant.token));
  const tokenRow = await prisma.csvExportToken.findUniqueOrThrow({
    where: { id: grant.tokenId },
  });
  assert.equal(tokenRow.kind, "privacy_export");
  assert.equal(
    tokenRow.tokenHash,
    privacyExport.hashPrivacyExportToken(grant.token),
  );
  assert.notEqual(tokenRow.tokenHash, grant.token);
  const auditEvents = await prisma.auditEvent.findMany({
    where: { eventType: "privacy.exported", entityId: customer.id },
  });
  assert.equal(auditEvents.length, 1);
  assert.equal(
    JSON.stringify(auditEvents.map((event) => event.newValues)).includes(
      grant.token,
    ),
    false,
  );

  const unverified = await prisma.user.create({
    data: {
      id: randomUUID(),
      name: "Sin verificar",
      email: `sin-verificar-${suffix()}@example.test`,
      emailVerified: false,
      role: "customer",
    },
    select: { id: true },
  });
  await createCustomer(suffix(), unverified.id);
  await assert.rejects(
    core.requestOwnPrivacyExport({ userId: unverified.id }),
    (error: unknown) =>
      error instanceof privacy.PrivacyError && error.code === "forbidden",
  );
  await assert.rejects(
    core.submitOwnPrivacyRequest({
      userId: unverified.id,
      type: "export",
      reason: "Quiero mis datos",
    }),
    (error: unknown) =>
      error instanceof privacy.PrivacyError && error.code === "forbidden",
  );
});

test("acciones panel: permisos, revisión, decisión, cancelación, legal hold y ejecución de export", async () => {
  const owner = await createActor("owner");
  const reception = await createActor("receptionist");
  const customer = await createCustomer();

  await assert.rejects(
    core.createPanelPrivacyRequest({
      actorUserId: reception.id,
      customerId: customer.id,
      type: "access",
      reason: "Alta no autorizada",
    }),
    /permiso/i,
  );
  await assert.rejects(
    core.exportCustomerByAdmin({
      actorUserId: reception.id,
      customerId: customer.id,
    }),
    /permiso/i,
  );

  const rejectedRequest = await core.createPanelPrivacyRequest({
    actorUserId: owner.id,
    customerId: customer.id,
    type: "access",
    reason: "Solicitud a rechazar",
    legalBasis: "GDPR",
  });
  assert.equal(rejectedRequest.status, "pending");
  const inReview = await core.startPanelPrivacyReview({
    actorUserId: owner.id,
    requestId: rejectedRequest.id,
    note: "Revisando",
  });
  assert.equal(inReview.status, "review");
  const rejected = await core.decidePanelPrivacyRequest({
    actorUserId: owner.id,
    requestId: rejectedRequest.id,
    decision: "reject",
    note: "No procede",
  });
  assert.equal(rejected.status, "rejected");
  assert.equal(rejected.resolution, "No procede");

  const exportRequest = await core.createPanelPrivacyRequest({
    actorUserId: owner.id,
    customerId: customer.id,
    type: "export",
    reason: "Solicitud de exportación",
  });
  await assert.rejects(
    core.startPanelPrivacyReview({
      actorUserId: reception.id,
      requestId: exportRequest.id,
    }),
    /permiso/i,
  );
  await core.startPanelPrivacyReview({
    actorUserId: owner.id,
    requestId: exportRequest.id,
    note: "Correcta",
  });
  const approved = await core.decidePanelPrivacyRequest({
    actorUserId: owner.id,
    requestId: exportRequest.id,
    decision: "approve",
    note: "Aprobada",
    legalBasis: "GDPR art. 15",
  });
  assert.equal(approved.status, "approved");
  assert.equal(approved.legalBasis, "GDPR art. 15");

  await assert.rejects(
    core.setPanelPrivacyLegalHold({
      actorUserId: reception.id,
      requestId: exportRequest.id,
      legalHold: true,
      reason: "Litigio",
    }),
    /permiso/i,
  );
  await assert.rejects(
    core.setPanelPrivacyLegalHold({
      actorUserId: owner.id,
      requestId: exportRequest.id,
      legalHold: true,
      reason: "   ",
    }),
    privacy.PrivacyError,
  );
  const held = await core.setPanelPrivacyLegalHold({
    actorUserId: owner.id,
    requestId: exportRequest.id,
    legalHold: true,
    reason: "Litigio activo",
  });
  assert.equal(held.legalHold, true);
  assert.equal(held.legalHoldReason, "Litigio activo");

  await assert.rejects(
    core.executePanelPrivacyRequest({
      actorUserId: owner.id,
      requestId: exportRequest.id,
    }),
    (error: unknown) =>
      error instanceof privacy.PrivacyError && error.code === "legal_hold",
  );
  const stillApproved = await prisma.privacyRequest.findUniqueOrThrow({
    where: { id: exportRequest.id },
  });
  assert.equal(stillApproved.status, "approved");

  const cleared = await core.setPanelPrivacyLegalHold({
    actorUserId: owner.id,
    requestId: exportRequest.id,
    legalHold: false,
  });
  assert.equal(cleared.legalHold, false);
  assert.equal(cleared.legalHoldReason, null);

  await assert.rejects(
    core.executePanelPrivacyRequest({
      actorUserId: reception.id,
      requestId: exportRequest.id,
    }),
    /permiso/i,
  );
  const executed = await core.executePanelPrivacyRequest({
    actorUserId: owner.id,
    requestId: exportRequest.id,
  });
  assert.equal(executed.request.status, "completed");
  assert.ok(executed.export?.token);
  assert.equal(executed.export?.customerId, customer.id);
  assert.equal(
    executed.export?.downloadUrl,
    ui.privacyExportDownloadPath(executed.export!.token),
  );
  const executedAudit = await prisma.auditEvent.findMany({
    where: {
      eventType: "privacy.request_executed",
      entityId: exportRequest.id,
    },
  });
  assert.equal(executedAudit.length, 2);
  assert.equal(
    JSON.stringify(executedAudit.map((event) => event.newValues)).includes(
      executed.export!.token,
    ),
    false,
  );

  const toCancel = await core.createPanelPrivacyRequest({
    actorUserId: owner.id,
    customerId: customer.id,
    type: "rectification",
    reason: "Se cancelará",
  });
  const cancelled = await core.cancelPanelPrivacyRequest({
    actorUserId: owner.id,
    requestId: toCancel.id,
    reason: "Duplicada",
  });
  assert.equal(cancelled.status, "cancelled");

  const adminGrant = await core.exportCustomerByAdmin({
    actorUserId: owner.id,
    customerId: customer.id,
  });
  assert.equal(adminGrant.customerId, customer.id);
  assert.equal(
    adminGrant.downloadUrl,
    ui.privacyExportDownloadPath(adminGrant.token),
  );
  const adminToken = await prisma.csvExportToken.findUniqueOrThrow({
    where: { id: adminGrant.tokenId },
  });
  assert.equal(
    adminToken.tokenHash,
    privacyExport.hashPrivacyExportToken(adminGrant.token),
  );
});

test("acciones panel: rectificación, anonimización con confirmación y legal hold, reaplicación y redacción de auditoría", async () => {
  const owner = await createActor("owner");
  const reception = await createActor("receptionist");
  const customer = await createCustomer();

  await assert.rejects(
    core.rectifyCustomerByAdmin({
      actorUserId: reception.id,
      customerId: customer.id,
      changes: { firstName: "Otra" },
      reason: "No autorizado",
    }),
    /permiso/i,
  );
  await assert.rejects(
    core.rectifyCustomerByAdmin({
      actorUserId: owner.id,
      customerId: customer.id,
      changes: {},
      reason: "Sin cambios",
    }),
    privacy.PrivacyError,
  );
  const rectified = await core.rectifyCustomerByAdmin({
    actorUserId: owner.id,
    customerId: customer.id,
    changes: {
      firstName: "Ana",
      lastName: "Pérez",
      phone: "0034600111222",
      email: "ana@example.test",
      locale: "en-GB",
    },
    reason: "Titular aporta datos correctos",
  });
  assert.deepEqual(rectified.changedFields.sort(), [
    "email",
    "firstName",
    "lastName",
    "locale",
    "phone",
  ]);
  const updated = await prisma.customer.findUniqueOrThrow({
    where: { id: customer.id },
  });
  assert.equal(updated.firstName, "Ana");
  const updatedPrimaryPhone = await prisma.customerContact.findFirstOrThrow({
    where: { customerId: customer.id, type: "phone", isPrimary: true },
  });
  assert.equal(updatedPrimaryPhone.value, "+34600111222");
  const updatedPrimaryEmail = await prisma.customerContact.findFirstOrThrow({
    where: { customerId: customer.id, type: "email", isPrimary: true },
  });
  assert.equal(updatedPrimaryEmail.value, "ana@example.test");

  await assert.rejects(
    core.redactCustomerAuditByAdmin({
      actorUserId: reception.id,
      customerId: customer.id,
      reason: "Redacción no autorizada",
    }),
    /permiso/i,
  );
  const redaction = await core.redactCustomerAuditByAdmin({
    actorUserId: owner.id,
    customerId: customer.id,
    reason: "Derecho de supresión en auditoría",
  });
  assert.ok(redaction.redactedEventIds.length > 0);
  assert.equal(
    redaction.redactionIds.length,
    redaction.redactedEventIds.length,
  );

  await assert.rejects(
    core.anonymizeCustomerByAdmin({
      actorUserId: owner.id,
      customerId: customer.id,
      reason: "Supresión",
      confirm: false,
    }),
    (error: unknown) =>
      error instanceof privacy.PrivacyError &&
      error.code === "confirmation_required",
  );
  await assert.rejects(
    core.anonymizeCustomerByAdmin({
      actorUserId: reception.id,
      customerId: customer.id,
      reason: "Supresión",
      confirm: true,
    }),
    /permiso/i,
  );
  const anonymized = await core.anonymizeCustomerByAdmin({
    actorUserId: owner.id,
    customerId: customer.id,
    reason: "Supresión",
    confirm: true,
  });
  assert.equal(anonymized.alreadyAnonymized, false);
  const scrubbed = await prisma.customer.findUniqueOrThrow({
    where: { id: customer.id },
  });
  assert.equal(scrubbed.firstName, "Cliente");
  assert.equal(scrubbed.lastName, "Anonimizado");
  const scrubbedContacts = await prisma.customerContact.findMany({
    where: { customerId: customer.id },
  });
  assert.ok(scrubbedContacts.length >= 1);
  assert.ok(
    scrubbedContacts.every((contact) => contact.value === `redacted:${contact.id}`),
  );

  // Retención legal activa bloquea la anonimización de otro cliente.
  const heldCustomer = await createCustomer();
  await prisma.privacyRequest.create({
    data: {
      customerId: heldCustomer.id,
      type: "anonymization",
      status: "approved",
      reason: "Borrado solicitado",
      legalHold: true,
      legalHoldReason: "Reclamación judicial",
    },
  });
  await assert.rejects(
    core.anonymizeCustomerByAdmin({
      actorUserId: owner.id,
      customerId: heldCustomer.id,
      reason: "Intento con hold",
      confirm: true,
    }),
    (error: unknown) =>
      error instanceof privacy.PrivacyError && error.code === "legal_hold",
  );

  // Reaplicación: reintroduce PII residual y comprueba permisos y limpieza.
  await assert.rejects(
    core.reapplyAnonymizationsByAdmin({ actorUserId: reception.id }),
    /permiso/i,
  );
  const emailContactAfterScrub = await prisma.customerContact.findFirstOrThrow({
    where: { customerId: customer.id, type: "email" },
  });
  await prisma.customerContact.update({
    where: { id: emailContactAfterScrub.id },
    data: { value: "residual@example.test" },
  });
  const reapplied = await core.reapplyAnonymizationsByAdmin({
    actorUserId: owner.id,
  });
  assert.ok(reapplied.checked >= 1);
  assert.ok(reapplied.reapplied >= 1);
  const afterReapply = await prisma.customerContact.findMany({
    where: { customerId: customer.id },
  });
  assert.ok(
    afterReapply.every((contact) => contact.value === `redacted:${contact.id}`),
  );
  assert.equal(
    JSON.stringify(afterReapply).includes("residual@example.test"),
    false,
  );
});

test("acciones panel: ejecución de solicitudes de rectificación y supresión con parámetros y confirmación", async () => {
  const owner = await createActor("owner");
  const customer = await createCustomer();

  const rectificationRequest = await core.createPanelPrivacyRequest({
    actorUserId: owner.id,
    customerId: customer.id,
    type: "rectification",
    reason: "Corregir nombre",
  });
  await core.startPanelPrivacyReview({
    actorUserId: owner.id,
    requestId: rectificationRequest.id,
  });
  await core.decidePanelPrivacyRequest({
    actorUserId: owner.id,
    requestId: rectificationRequest.id,
    decision: "approve",
    note: "Aprobada",
  });
  const rectified = await core.executePanelPrivacyRequest({
    actorUserId: owner.id,
    requestId: rectificationRequest.id,
    rectification: { firstName: "Corregido" },
  });
  assert.equal(rectified.request.status, "completed");
  assert.deepEqual(rectified.rectification?.changedFields, ["firstName"]);
  const customerAfterRectify = await prisma.customer.findUniqueOrThrow({
    where: { id: customer.id },
  });
  assert.equal(customerAfterRectify.firstName, "Corregido");

  const erasureRequest = await core.createPanelPrivacyRequest({
    actorUserId: owner.id,
    customerId: customer.id,
    type: "erasure",
    reason: "Borrar datos",
  });
  await core.startPanelPrivacyReview({
    actorUserId: owner.id,
    requestId: erasureRequest.id,
  });
  await core.decidePanelPrivacyRequest({
    actorUserId: owner.id,
    requestId: erasureRequest.id,
    decision: "approve",
    note: "Aprobada",
  });
  await assert.rejects(
    core.executePanelPrivacyRequest({
      actorUserId: owner.id,
      requestId: erasureRequest.id,
      confirm: false,
    }),
    (error: unknown) =>
      error instanceof privacy.PrivacyError &&
      error.code === "confirmation_required",
  );
  const unchanged = await prisma.privacyRequest.findUniqueOrThrow({
    where: { id: erasureRequest.id },
  });
  assert.equal(unchanged.status, "approved");

  const executed = await core.executePanelPrivacyRequest({
    actorUserId: owner.id,
    requestId: erasureRequest.id,
    confirm: true,
  });
  assert.equal(executed.request.status, "completed");
  assert.ok(executed.anonymization);
  const anonymizedCustomer = await prisma.customer.findUniqueOrThrow({
    where: { id: customer.id },
  });
  assert.equal(anonymizedCustomer.firstName, "Cliente");
  const anonymizedContacts = await prisma.customerContact.findMany({
    where: { customerId: customer.id },
  });
  assert.ok(
    anonymizedContacts.every((contact) => contact.value === `redacted:${contact.id}`),
  );

  // Retención legal sobre la solicitud bloquea la ejecución de anonimización.
  const heldCustomer = await createCustomer();
  const heldRequest = await core.createPanelPrivacyRequest({
    actorUserId: owner.id,
    customerId: heldCustomer.id,
    type: "anonymization",
    reason: "Anonimización con litigio",
    legalHold: true,
    legalHoldReason: "Litigio abierto",
  });
  await core.startPanelPrivacyReview({
    actorUserId: owner.id,
    requestId: heldRequest.id,
  });
  await core.decidePanelPrivacyRequest({
    actorUserId: owner.id,
    requestId: heldRequest.id,
    decision: "approve",
    note: "Aprobada con retención",
  });
  await assert.rejects(
    core.executePanelPrivacyRequest({
      actorUserId: owner.id,
      requestId: heldRequest.id,
      confirm: true,
    }),
    (error: unknown) =>
      error instanceof privacy.PrivacyError && error.code === "legal_hold",
  );
});

test("acciones panel: retención CRUD, dry-run sin borrado y ejecución real con retención legal", async () => {
  const owner = await createActor("owner");
  const reception = await createActor("receptionist");
  const customer = await createCustomer();

  await assert.rejects(
    core.createRetentionPolicyByAdmin({
      actorUserId: reception.id,
      name: "No autorizada",
      scope: "privacy_request",
      retentionDays: 30,
    }),
    /permiso/i,
  );

  const policy = await core.createRetentionPolicyByAdmin({
    actorUserId: owner.id,
    name: "Solicitudes antiguas",
    scope: "privacy_request",
    retentionDays: 30,
    enabled: true,
    legalHoldAware: true,
  });
  assert.equal(policy.scope, "privacy_request");
  assert.equal(policy.retentionDays, 30);

  const oldDate = new Date("2020-01-01T00:00:00.000Z");
  const recentDate = new Date();
  const oldDeletable = await prisma.privacyRequest.create({
    data: {
      customerId: customer.id,
      type: "export",
      status: "completed",
      reason: "Antigua",
      legalHold: false,
      createdAt: oldDate,
    },
    select: { id: true },
  });
  const oldHeld = await prisma.privacyRequest.create({
    data: {
      customerId: customer.id,
      type: "anonymization",
      status: "completed",
      reason: "Antigua con retención",
      legalHold: true,
      legalHoldReason: "Obligación legal",
      createdAt: oldDate,
    },
    select: { id: true },
  });
  const recent = await prisma.privacyRequest.create({
    data: {
      customerId: customer.id,
      type: "access",
      status: "completed",
      reason: "Reciente",
      legalHold: false,
      createdAt: recentDate,
    },
    select: { id: true },
  });

  await assert.rejects(
    core.runRetentionPolicyByAdmin({
      actorUserId: reception.id,
      dryRun: true,
    }),
    /permiso/i,
  );

  const dryRun = await core.runRetentionPolicyByAdmin({
    actorUserId: owner.id,
    policyId: policy.id,
    dryRun: true,
  });
  assert.equal(dryRun.mode, "dry_run");
  assert.equal(
    (dryRun.counts as Record<string, number>).privacy_request,
    1,
  );
  assert.equal(
    await prisma.privacyRequest.count({
      where: { id: oldDeletable.id },
    }),
    1,
    "dry-run no debe borrar registros",
  );

  const executed = await core.runRetentionPolicyByAdmin({
    actorUserId: owner.id,
    policyId: policy.id,
    dryRun: false,
  });
  assert.equal(executed.mode, "execute");
  assert.equal(
    (executed.counts as Record<string, number>).privacy_request,
    1,
  );
  assert.equal(
    await prisma.privacyRequest.count({ where: { id: oldDeletable.id } }),
    0,
  );
  assert.equal(
    await prisma.privacyRequest.count({ where: { id: oldHeld.id } }),
    1,
    "la retención legal bloquea el borrado",
  );
  assert.equal(
    await prisma.privacyRequest.count({ where: { id: recent.id } }),
    1,
  );

  const runs = await privacy.listRetentionRuns({
    actorUserId: owner.id,
    limit: 10,
  });
  assert.equal(runs.length, 2);
  assert.deepEqual(
    runs.map((run) => run.mode).sort(),
    ["dry_run", "execute"],
  );
  await assert.rejects(
    privacy.listRetentionPolicies({ actorUserId: reception.id }),
    /permiso/i,
  );

  const updated = await core.updateRetentionPolicyByAdmin({
    actorUserId: owner.id,
    policyId: policy.id,
    name: "Solicitudes muy antiguas",
    retentionDays: 90,
    enabled: false,
  });
  assert.equal(updated.name, "Solicitudes muy antiguas");
  assert.equal(updated.retentionDays, 90);
  assert.equal(updated.enabled, false);
  await assert.rejects(
    core.runRetentionPolicyByAdmin({
      actorUserId: owner.id,
      policyId: policy.id,
      dryRun: true,
    }),
    (error: unknown) =>
      error instanceof privacy.PrivacyError && error.code === "disabled",
  );

  await core.deleteRetentionPolicyByAdmin({
    actorUserId: owner.id,
    policyId: policy.id,
  });
  assert.equal(
    await prisma.retentionPolicy.count({ where: { id: policy.id } }),
    0,
  );
  assert.ok(rbac.ALL_PERMISSIONS.includes("privacy.retention"));
});
