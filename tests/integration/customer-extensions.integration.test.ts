import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test, { after, before } from "node:test";
import { parse as parseEnv } from "dotenv";
// @ts-expect-error pg no incluye declaraciones de tipos en este proyecto.
import { Client } from "pg";

import {
  CustomerExtensionError,
  ensureDefaultConsentDefinitions,
  getCustomerCustomFieldValues,
  getCustomerPreferences,
  hasCurrentConsent,
  listCustomerConsents,
  recordCustomerConsent,
  saveConsentDefinition,
  saveCustomerCustomFieldValues,
  saveCustomFieldDefinition,
  updateCustomerPreferences,
} from "../../src/domain/customer-extensions";
import {
  CONTACT_VERIFICATION_TTL_MS,
  addCustomerContact,
  removeCustomerContact,
  setPrimaryCustomerContact,
  startCustomerContactVerification,
  updateCustomerContact,
  verifyCustomerContactCode,
} from "../../src/domain/customer-contact-verification";
import {
  BOOKING_BENEFICIARY_TOKEN_TTL_MS,
  attachBookingBeneficiary,
  hashBookingBeneficiaryToken,
  verifyBookingBeneficiaryToken,
} from "../../src/domain/public-booking-extensions";
import { prisma } from "../../src/lib/prisma";

const POLICY_SNAPSHOT = {
  allowCancellation: false,
  allowRescheduling: false,
  cancellationMinutes: 1440,
  reschedulingMinutes: 1440,
};

let isolatedAdminUrl = "";
let isolatedDatabaseName = "";

before(async () => {
  let fileEnv: Record<string, string> = {};
  try {
    fileEnv = parseEnv(
      readFileSync(join(process.cwd(), ".env.development.local"), "utf8"),
    );
  } catch {
    // .env.development.local es opcional en CI y clones limpios.
  }
  process.env.BETTER_AUTH_SECRET ??= fileEnv.BETTER_AUTH_SECRET ?? "test-secret";
  const baseUrl = process.env.DATABASE_URL ?? fileEnv.DATABASE_URL;
  if (!baseUrl) throw new Error("Falta DATABASE_URL para los tests de integración.");
  if (process.env.NODE_ENV === "production") {
    throw new Error("No se ejecutan pruebas de integración con NODE_ENV=production.");
  }
  const parsedBase = new URL(baseUrl);
  const baseHost = parsedBase.hostname.replace(/^\[|\]$/g, "");
  if (!["127.0.0.1", "localhost", "::1"].includes(baseHost)) {
    throw new Error(`Host de base no autorizado para pruebas: ${baseHost}`);
  }
  const allowedParams = new Set(["sslmode"]);
  for (const key of parsedBase.searchParams.keys()) {
    if (!allowedParams.has(key)) {
      throw new Error(`Parámetro de conexión no permitido en DATABASE_URL: ${key}`);
    }
  }
  const baseDbName = decodeURIComponent(
    parsedBase.pathname.replace(/^\/+/, ""),
  );
  isolatedDatabaseName = `${baseDbName}_ext`;
  if (!/^booking_core_testing_[a-z0-9_]+$/.test(isolatedDatabaseName)) {
    throw new Error(`Nombre de base aislada no autorizado: ${isolatedDatabaseName}`);
  }
  const adminUrl = new URL(baseUrl);
  adminUrl.pathname = "/postgres";
  isolatedAdminUrl = adminUrl.toString();
  const client = new Client({ connectionString: adminUrl.toString() });
  await client.connect();
  try {
    const exists = await client.query(
      "SELECT 1 FROM pg_database WHERE datname = $1",
      [isolatedDatabaseName],
    );
    if ((exists.rowCount ?? 0) === 0) {
      await client.query(`CREATE DATABASE "${isolatedDatabaseName}"`);
    }
  } finally {
    await client.end();
  }
  const isolated = new URL(baseUrl);
  isolated.pathname = `/${isolatedDatabaseName}`;
  const isolatedUrl = isolated.toString();
  const deploy = spawnSync("pnpm", ["prisma", "migrate", "deploy"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      DATABASE_URL: isolatedUrl,
      DIRECT_URL: isolatedUrl,
    },
    encoding: "utf8",
  });
  if (deploy.status !== 0) {
    throw new Error(
      `No se pudo migrar ${isolatedDatabaseName}: ${deploy.stderr || deploy.stdout}`,
    );
  }
  process.env.DATABASE_URL = isolatedUrl;
  process.env.DIRECT_URL = isolatedUrl;
  // La migración H4 añade los permisos al catálogo de rbac.ts pero no siembra
  // RolePermission; el fixture los concede a los roles integrados que los
  // tienen en BUILT_IN_ROLE_PERMISSIONS (owner/receptionist).
  await prisma.rolePermission.createMany({
    data: [
      { roleKey: "owner", permission: "customer.manage_custom_fields" },
      { roleKey: "owner", permission: "customer.edit_custom_fields" },
      { roleKey: "receptionist", permission: "customer.edit_custom_fields" },
    ],
    skipDuplicates: true,
  });
});

after(async () => {
  await prisma.$disconnect();
  if (
    isolatedAdminUrl &&
    /^booking_core_testing_[a-z0-9_]+$/.test(isolatedDatabaseName)
  ) {
    const admin = new Client({ connectionString: isolatedAdminUrl });
    await admin.connect();
    try {
      await admin.query(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
        [isolatedDatabaseName],
      );
      await admin.query(
        `DROP DATABASE IF EXISTS "${isolatedDatabaseName}" WITH (FORCE)`,
      );
    } finally {
      await admin.end();
    }
  }
});

function uniqueSuffix(): string {
  return randomUUID().replace(/-/g, "").slice(0, 8);
}

function uniquePhone(): string {
  return `+3465${Math.floor(10000000 + Math.random() * 89999999)}`;
}

async function createUser(role: string, label: string): Promise<{ id: string; role: string }> {
  const suffix = uniqueSuffix();
  return prisma.user.create({
    data: {
      id: randomUUID(),
      name: label,
      email: `${label}-${suffix}@example.test`,
      emailVerified: true,
      role,
    },
    select: { id: true, role: true },
  });
}

async function createCustomer(input: {
  label: string;
  userId?: string | null;
}): Promise<{ id: string; phone: string; email: string }> {
  const suffix = uniqueSuffix();
  const phone = uniquePhone();
  const email = `cliente-${input.label}-${suffix}@example.test`;
  const customer = await prisma.customer.create({
    data: {
      firstName: "Cliente",
      lastName: label(input.label),
      ...(input.userId ? { userId: input.userId } : {}),
    },
    select: { id: true },
  });
  await prisma.customerContact.createMany({
    data: [
      {
        customerId: customer.id,
        type: "phone",
        value: phone,
        isPrimary: true,
      },
      {
        customerId: customer.id,
        type: "email",
        value: email,
        isPrimary: true,
      },
    ],
  });
  return { id: customer.id, phone, email };
}

function label(value: string): string {
  return value.slice(0, 40);
}

test("campos personalizados: CRUD, valores tipados, visibilidad por viewer, permisos y auditoría sin PII", async () => {
  const owner = await createUser("owner", "ext-owner");
  const receptionist = await createUser("receptionist", "ext-reception");
  const staff = await createUser("staff", "ext-staff");
  const customer = await createCustomer({ label: "campos" });
  const otherCustomer = await createCustomer({ label: "campos-otros" });
  const suffix = uniqueSuffix();
  const keys = {
    empresa: `empresa-${suffix}`,
    nota: `nota-${suffix}`,
    tamano: `tamano-${suffix}`,
    edad: `edad-${suffix}`,
    fecha: `fecha-${suffix}`,
    acepta: `acepta-${suffix}`,
  };
  const definitionIds: string[] = [];
  const secretText = "Acme Secreta SL";
  const secretNote = "NotaPrivadaXYZ123";
  try {
    const empresa = await saveCustomFieldDefinition({
      actorUserId: owner.id,
      key: keys.empresa,
      label: { es: "Empresa", en: "Company" },
      type: "text",
      required: true,
      visibleToCustomer: true,
      displayOrder: 1,
    });
    definitionIds.push(empresa.id);
    const nota = await saveCustomFieldDefinition({
      actorUserId: owner.id,
      key: keys.nota,
      label: { es: "Nota interna", en: "Internal note" },
      type: "text",
      visibleToCustomer: false,
      displayOrder: 2,
    });
    definitionIds.push(nota.id);
    const tamano = await saveCustomFieldDefinition({
      actorUserId: owner.id,
      key: keys.tamano,
      label: { es: "Tamaño", en: "Size" },
      type: "select",
      options: [
        { value: "pequeno", label: { es: "Pequeño", en: "Small" } },
        { value: "grande", label: { es: "Grande", en: "Large" } },
      ],
      visibleToCustomer: true,
      displayOrder: 3,
    });
    definitionIds.push(tamano.id);
    for (const [key, type] of [
      [keys.edad, "number"],
      [keys.fecha, "date"],
      [keys.acepta, "boolean"],
    ] as const) {
      const created = await saveCustomFieldDefinition({
        actorUserId: owner.id,
        key,
        label: { es: key, en: key },
        type,
        visibleToCustomer: true,
      });
      definitionIds.push(created.id);
    }

    await assert.rejects(
      saveCustomFieldDefinition({
        actorUserId: receptionist.id,
        key: `sin-permiso-${suffix}`,
        label: { es: "Sin permiso", en: "No permission" },
        type: "text",
      }),
      /permiso|No tienes/i,
    );
    await assert.rejects(
      saveCustomFieldDefinition({
        actorUserId: owner.id,
        key: `clinico-${suffix}`,
        label: { es: "Alergias del cliente", en: "Allergies" },
        type: "text",
      }),
      (error: unknown) =>
        error instanceof CustomerExtensionError &&
        error.code === "clinical_field_blocked",
    );
    await assert.rejects(
      saveCustomFieldDefinition({
        actorUserId: owner.id,
        key: keys.empresa,
        label: { es: "Repetida", en: "Duplicate" },
        type: "text",
      }),
      (error: unknown) =>
        error instanceof CustomerExtensionError &&
        error.code === "conflict",
    );
    await assert.rejects(
      saveCustomFieldDefinition({
        actorUserId: owner.id,
        key: `select-invalido-${suffix}`,
        label: { es: "Select inválido", en: "Invalid select" },
        type: "select",
        options: [],
      }),
      /opción/,
    );

    await assert.rejects(
      saveCustomerCustomFieldValues({
        actorUserId: staff.id,
        customerId: customer.id,
        values: { [keys.empresa]: "Sin permiso" },
      }),
      /permiso|No tienes/i,
    );
    await assert.rejects(
      saveCustomerCustomFieldValues({
        actorUserId: receptionist.id,
        customerId: customer.id,
        values: { [keys.empresa]: secretText, [keys.edad]: "no-numero" },
      }),
      /número/,
    );
    await assert.rejects(
      saveCustomerCustomFieldValues({
        actorUserId: receptionist.id,
        customerId: customer.id,
        values: { [keys.empresa]: secretText, [keys.tamano]: "mediano" },
      }),
      /opción/,
    );
    await assert.rejects(
      saveCustomerCustomFieldValues({
        actorUserId: receptionist.id,
        customerId: otherCustomer.id,
        values: { [keys.nota]: "Sin obligatorio" },
      }),
      /obligatorio/,
    );

    const saved = await saveCustomerCustomFieldValues({
      actorUserId: receptionist.id,
      customerId: customer.id,
      values: {
        [keys.empresa]: secretText,
        [keys.nota]: secretNote,
        [keys.tamano]: "grande",
        [keys.edad]: 42,
        [keys.fecha]: "2026-03-15",
        [keys.acepta]: false,
      },
    });
    assert.equal(saved.savedFieldKeys.length, 6);
    assert.equal(saved.deletedFieldKeys.length, 0);

    const panelValues = await getCustomerCustomFieldValues({
      customerId: customer.id,
      viewer: "panel",
    });
    assert.equal(panelValues.length, 6);
    const byKey = new Map(panelValues.map((row) => [row.key, row.value]));
    assert.equal(byKey.get(keys.empresa), secretText);
    assert.equal(byKey.get(keys.edad), 42);
    assert.equal(byKey.get(keys.fecha), "2026-03-15");
    assert.equal(byKey.get(keys.acepta), false);

    const customerValues = await getCustomerCustomFieldValues({
      customerId: customer.id,
      viewer: "customer",
    });
    assert.equal(customerValues.length, 5);
    assert.equal(customerValues.some((row) => row.key === keys.nota), false);

    const cleared = await saveCustomerCustomFieldValues({
      actorUserId: receptionist.id,
      customerId: customer.id,
      values: { [keys.empresa]: secretText, [keys.nota]: null },
    });
    assert.deepEqual(cleared.deletedFieldKeys, [keys.nota]);
    const afterClear = await getCustomerCustomFieldValues({
      customerId: customer.id,
      viewer: "panel",
    });
    assert.equal(afterClear.length, 5);

    const valueEvents = await prisma.auditEvent.findMany({
      where: {
        eventType: "customer.custom_field_value_saved",
        entityType: "Customer",
        entityId: customer.id,
      },
      orderBy: [{ createdAt: "asc" }],
    });
    assert.ok(valueEvents.length >= 2);
    for (const event of valueEvents) {
      const serialized = JSON.stringify({
        oldValues: event.oldValues,
        newValues: event.newValues,
        reason: event.reason,
      });
      assert.equal(serialized.includes(secretText), false);
      assert.equal(serialized.includes(secretNote), false);
      assert.equal(serialized.includes("2026-03-15"), false);
      assert.ok(event.newValues && typeof event.newValues === "object");
      const newValues = event.newValues as Record<string, unknown>;
      assert.ok(Array.isArray(newValues.fieldKeys));
      assert.equal(typeof newValues.count, "number");
    }
    const definitionEvents = await prisma.auditEvent.findMany({
      where: {
        eventType: "customer.custom_field_definition_saved",
        entityType: "CustomFieldDefinition",
        entityId: { in: definitionIds },
      },
    });
    assert.equal(definitionEvents.length, definitionIds.length);
    for (const event of definitionEvents) {
      const newValues = event.newValues as Record<string, unknown> | null;
      assert.ok(newValues);
      assert.equal(typeof newValues.fieldKey, "string");
      assert.equal(typeof newValues.definitionId, "string");
      assert.ok(newValues.mode === "created" || newValues.mode === "updated");
    }
  } finally {
    await prisma.customer.deleteMany({
      where: { id: { in: [customer.id, otherCustomer.id] } },
    });
    await prisma.customFieldDefinition.deleteMany({
      where: { id: { in: definitionIds } },
    });
    await prisma.user.deleteMany({
      where: { id: { in: [owner.id, receptionist.id, staff.id] } },
    });
  }
});

test("consentimientos versionados y preferencias: versión vigente, retiro, evidencia mínima y sincronización de locale", async () => {
  const owner = await createUser("owner", "consent-owner");
  const receptionist = await createUser("receptionist", "consent-reception");
  const staff = await createUser("staff", "consent-staff");
  const customerUser = await createUser("customer", "consent-customer");
  const customer = await createCustomer({ label: "consent", userId: customerUser.id });
  const suffix = uniqueSuffix();
  const slug = `consent-${suffix}`;
  let definitionId = "";
  try {
    const firstDefaults = await ensureDefaultConsentDefinitions();
    const secondDefaults = await ensureDefaultConsentDefinitions();
    assert.equal(firstDefaults.length, 3);
    assert.deepEqual(
      secondDefaults.map((entry) => entry.slug).sort(),
      ["cookies", "marketing", "service"],
    );
    const serviceDefault = firstDefaults.find((entry) => entry.slug === "service");
    assert.equal(serviceDefault?.required, true);
    assert.equal(
      firstDefaults.find((entry) => entry.slug === "marketing")?.required,
      false,
    );
    assert.equal(
      firstDefaults.find((entry) => entry.slug === "cookies")?.required,
      false,
    );

    const definition = await saveConsentDefinition({
      actorUserId: owner.id,
      slug,
      purpose: "marketing",
      version: "1.0",
      title: { es: "Comunicaciones", en: "Communications" },
      body: {
        es: "Acepto recibir comunicaciones comerciales.",
        en: "I agree to receive marketing communications.",
      },
      required: false,
    });
    definitionId = definition.id;
    await assert.rejects(
      saveConsentDefinition({
        actorUserId: receptionist.id,
        slug: `sin-permiso-${suffix}`,
        purpose: "marketing",
        version: "1.0",
        title: { es: "No", en: "No" },
        body: { es: "No", en: "No" },
      }),
      /permiso|No tienes/i,
    );

    const t0 = new Date("2026-12-26T10:00:00.000Z");
    const recorded = await recordCustomerConsent({
      actor: { userId: owner.id, channel: "panel" },
      customerId: customer.id,
      slug,
      granted: true,
      source: "Web",
      evidence: {
        method: "web_form",
        formVersion: "2026-12",
        email: customer.email,
        ip: "203.0.113.44",
        nested: { token: "secreto" },
      },
      now: t0,
    });
    assert.equal(recorded.granted, true);
    assert.equal(recorded.version, "1.0");
    assert.equal(recorded.acceptedAt?.getTime(), t0.getTime());
    assert.equal(recorded.withdrawnAt, null);
    assert.equal(await hasCurrentConsent(customer.id, slug), true);
    assert.equal(await hasCurrentConsent(customer.id, "marketing"), false);

    const stored = await prisma.customerConsent.findUniqueOrThrow({
      where: { id: recorded.id },
    });
    assert.deepEqual(stored.evidence, {
      method: "web_form",
      formVersion: "2026-12",
    });
    assert.equal(JSON.stringify(stored.evidence).includes(customer.email), false);

    const recordedAudit = await prisma.auditEvent.findFirst({
      where: {
        eventType: "customer.consent_recorded",
        entityType: "Customer",
        entityId: customer.id,
      },
      orderBy: [{ createdAt: "desc" }],
    });
    assert.ok(recordedAudit);
    const recordedAuditSerialized = JSON.stringify({
      old: recordedAudit.oldValues,
      next: recordedAudit.newValues,
      reason: recordedAudit.reason,
    });
    assert.equal(recordedAuditSerialized.includes(customer.email), false);
    assert.equal(recordedAuditSerialized.includes("203.0.113.44"), false);

    const t1 = new Date("2026-12-26T10:05:00.000Z");
    const withdrawn = await recordCustomerConsent({
      actor: { userId: receptionist.id, channel: "panel" },
      customerId: customer.id,
      definitionId,
      granted: false,
      source: "panel",
      now: t1,
    });
    assert.equal(withdrawn.id, recorded.id);
    assert.equal(withdrawn.granted, false);
    assert.equal(withdrawn.withdrawnAt?.getTime(), t1.getTime());
    assert.equal(withdrawn.acceptedAt?.getTime(), t0.getTime());
    assert.equal(await hasCurrentConsent(customer.id, slug), false);
    assert.equal(await hasCurrentConsent(customer.id, slug, false), true);
    const withdrawnAudit = await prisma.auditEvent.findFirst({
      where: {
        eventType: "customer.consent_withdrawn",
        entityType: "Customer",
        entityId: customer.id,
      },
      orderBy: [{ createdAt: "desc" }],
    });
    assert.ok(withdrawnAudit);

    const v2 = await saveConsentDefinition({
      actorUserId: owner.id,
      id: definitionId,
      slug,
      purpose: "marketing",
      version: "2.0",
      title: { es: "Comunicaciones v2", en: "Communications v2" },
      body: {
        es: "Acepto las comunicaciones comerciales en su versión 2.",
        en: "I agree to marketing communications version 2.",
      },
    });
    assert.equal(v2.version, "2.0");
    assert.equal(await hasCurrentConsent(customer.id, slug), false);
    const v2Consent = await recordCustomerConsent({
      actor: { type: "customer", userId: customerUser.id, channel: "web" },
      customerId: customer.id,
      slug,
      granted: true,
      source: "customer_area",
      evidence: { method: "account_checkbox", formVersion: "2.0" },
      now: new Date("2026-12-26T11:00:00.000Z"),
    });
    assert.equal(v2Consent.version, "2.0");
    assert.notEqual(v2Consent.id, recorded.id);
    assert.equal(await hasCurrentConsent(customer.id, slug), true);
    const listed = await listCustomerConsents({ customerId: customer.id });
    assert.deepEqual(
      listed.filter((row) => row.slug === slug).map((row) => row.version),
      ["2.0", "1.0"],
    );

    const defaults = await getCustomerPreferences({ customerId: customer.id });
    assert.deepEqual(defaults, {
      customerId: customer.id,
      locale: null,
      channelEmail: true,
      channelInApp: true,
      remindersEnabled: true,
      securityAlerts: true,
    });
    const updatedPrefs = await updateCustomerPreferences({
      actor: { userId: owner.id, channel: "panel" },
      customerId: customer.id,
      locale: "en-US",
      channelEmail: false,
      remindersEnabled: false,
      now: t1,
    });
    assert.deepEqual(updatedPrefs, {
      customerId: customer.id,
      locale: "en-US",
      channelEmail: false,
      channelInApp: true,
      remindersEnabled: false,
      securityAlerts: true,
    });
    const synced = await prisma.customer.findUniqueOrThrow({
      where: { id: customer.id },
      select: { locale: true },
    });
    assert.equal(synced.locale, "en-US");
    await assert.rejects(
      updateCustomerPreferences({
        actor: { userId: owner.id },
        customerId: customer.id,
        locale: "fr",
      }),
      (error: unknown) =>
        error instanceof CustomerExtensionError && error.code === "invalid_locale",
    );
    await assert.rejects(
      updateCustomerPreferences({
        actor: { userId: staff.id },
        customerId: customer.id,
        channelEmail: true,
      }),
      /permiso|No tienes/i,
    );
    const selfPrefs = await updateCustomerPreferences({
      actor: { type: "customer", userId: customerUser.id, channel: "web" },
      customerId: customer.id,
      channelInApp: false,
    });
    assert.equal(selfPrefs.channelInApp, false);
    assert.equal(selfPrefs.locale, "en-US");
    const prefAudit = await prisma.auditEvent.findFirst({
      where: {
        eventType: "customer.preference_updated",
        entityType: "Customer",
        entityId: customer.id,
      },
      orderBy: [{ createdAt: "desc" }],
    });
    assert.ok(prefAudit);
    assert.ok(Array.isArray((prefAudit.newValues as Record<string, unknown>)?.changedFields));
  } finally {
    await prisma.customer.deleteMany({ where: { id: customer.id } });
    if (definitionId) {
      await prisma.consentDefinition.deleteMany({ where: { id: definitionId } });
    }
    await prisma.user.deleteMany({
      where: {
        id: { in: [owner.id, receptionist.id, staff.id, customerUser.id] },
      },
    });
  }
});

test("contactos secundarios y verificación: normalización, primario conservador, TTL/intentos/límites y auditoría sin PII", async () => {
  const owner = await createUser("owner", "contact-owner");
  const receptionist = await createUser("receptionist", "contact-reception");
  const staff = await createUser("staff", "contact-staff");
  const customerUser = await createUser("customer", "contact-customer");
  const customer = await createCustomer({
    label: "contactos",
    userId: customerUser.id,
  });
  const suffix = uniqueSuffix();
  const secondaryEmail = `secundario-${suffix}@Example.TEST`;
  const secondaryPhone = uniquePhone();
  const removableEmail = `borrar-${suffix}@example.test`;
  try {
    const primaryContacts = await prisma.customerContact.findMany({
      where: { customerId: customer.id },
    });
    const primaryEmail = primaryContacts.find((row) => row.type === "email");
    const primaryPhone = primaryContacts.find((row) => row.type === "phone");
    assert.ok(primaryEmail && primaryPhone);
    await prisma.customerContact.update({
      where: { id: primaryPhone.id },
      data: { verifiedAt: new Date(), verificationSource: "sms_verification" },
    });

    await assert.rejects(
      addCustomerContact({
        actor: { userId: staff.id, channel: "panel" },
        customerId: customer.id,
        type: "email",
        value: secondaryEmail,
        isPrimary: false,
      }),
      /permiso|No tienes/i,
    );
    const addedEmail = await addCustomerContact({
      actor: { userId: receptionist.id, channel: "panel" },
      customerId: customer.id,
      type: "email",
      value: `  ${secondaryEmail}  `,
      isPrimary: false,
    });
    assert.equal(addedEmail.value, secondaryEmail.toLowerCase());
    assert.equal(addedEmail.isPrimary, false);
    await assert.rejects(
      addCustomerContact({
        actor: { userId: owner.id },
        customerId: customer.id,
        type: "email",
        value: secondaryEmail,
        isPrimary: false,
      }),
      (error: unknown) =>
        error instanceof CustomerExtensionError && error.code === "conflict",
    );

    const updatedEmail = await updateCustomerContact({
      actor: { userId: owner.id },
      contactId: addedEmail.id,
      value: `  Nuevo-${suffix}@Example.TEST `,
    });
    assert.equal(updatedEmail.value, `nuevo-${suffix}@example.test`);
    assert.equal(updatedEmail.verifiedAt, null);

    const removable = await addCustomerContact({
      actor: { type: "customer", userId: customerUser.id },
      customerId: customer.id,
      type: "email",
      value: removableEmail,
      isPrimary: false,
    });
    await removeCustomerContact({
      actor: { userId: owner.id },
      contactId: removable.id,
    });
    await assert.rejects(
      removeCustomerContact({
        actor: { userId: owner.id },
        contactId: primaryEmail.id,
      }),
      (error: unknown) =>
        error instanceof CustomerExtensionError && error.code === "primary_required",
    );

    const secondaryPhoneContact = await addCustomerContact({
      actor: { userId: owner.id },
      customerId: customer.id,
      type: "phone",
      value: secondaryPhone,
      isPrimary: false,
    });
    await assert.rejects(
      setPrimaryCustomerContact({
        actor: { userId: owner.id },
        contactId: secondaryPhoneContact.id,
      }),
      (error: unknown) =>
        error instanceof CustomerExtensionError &&
        error.code === "verified_primary_required",
    );
    await assert.rejects(
      updateCustomerContact({
        actor: { userId: owner.id },
        contactId: primaryPhone.id,
        value: uniquePhone(),
      }),
      (error: unknown) =>
        error instanceof CustomerExtensionError &&
        error.code === "verified_primary_required",
    );
    const promoted = await setPrimaryCustomerContact({
      actor: { userId: owner.id },
      contactId: secondaryPhoneContact.id,
      evidence: "Teléfono mostrado en recepción",
    });
    assert.equal(promoted.isPrimary, true);
    const phoneRows = await prisma.customerContact.findMany({
      where: { customerId: customer.id, type: "phone" },
    });
    assert.equal(phoneRows.filter((row) => row.isPrimary).length, 1);
    assert.equal(
      phoneRows.find((row) => row.isPrimary)?.id,
      secondaryPhoneContact.id,
    );
    const primaryPhoneContact = await prisma.customerContact.findFirstOrThrow({
      where: { customerId: customer.id, type: "phone", isPrimary: true },
    });
    assert.equal(primaryPhoneContact.id, secondaryPhoneContact.id);
    assert.equal(primaryPhoneContact.value, secondaryPhone);
    await assert.rejects(
      removeCustomerContact({
        actor: { userId: owner.id },
        contactId: secondaryPhoneContact.id,
      }),
      (error: unknown) =>
        error instanceof CustomerExtensionError && error.code === "primary_required",
    );

    // Verificación por código con intento fallido y consumo.
    const codeContact = await addCustomerContact({
      actor: { userId: owner.id },
      customerId: customer.id,
      type: "email",
      value: `codigo-${suffix}@example.test`,
      isPrimary: false,
    });
    const t0 = new Date("2026-12-26T12:00:00.000Z");
    const started = await startCustomerContactVerification({
      contactId: codeContact.id,
      channel: "email",
      purpose: "verify_email",
      actor: { userId: owner.id },
      now: t0,
    });
    assert.match(started.code, /^\d{6}$/);
    assert.ok(started.token.length >= 20);
    assert.equal(
      started.expiresAt.getTime() - t0.getTime(),
      CONTACT_VERIFICATION_TTL_MS,
    );
    assert.equal(started.maxAttempts, 5);
    const storedVerification = await prisma.customerContactVerification.findUniqueOrThrow({
      where: { id: started.verificationId },
    });
    assert.notEqual(storedVerification.codeHash, started.code);
    assert.notEqual(storedVerification.tokenHash, started.token);
    assert.equal(storedVerification.tokenHash, createHash("sha256").update(started.token).digest("hex"));
    const wrongCode = started.code === "000000" ? "111111" : "000000";
    await assert.rejects(
      verifyCustomerContactCode({
        verificationId: started.verificationId,
        code: wrongCode,
        now: t0,
      }),
      (error: unknown) =>
        error instanceof CustomerExtensionError && error.code === "invalid",
    );
    const afterWrong = await prisma.customerContactVerification.findUniqueOrThrow({
      where: { id: started.verificationId },
      select: { attempts: true, consumedAt: true },
    });
    assert.equal(afterWrong.attempts, 1);
    assert.equal(afterWrong.consumedAt, null);
    const verified = await verifyCustomerContactCode({
      verificationId: started.verificationId,
      code: started.code,
      now: t0,
    });
    assert.equal(verified.contactId, codeContact.id);
    assert.equal(verified.type, "email");
    assert.equal(verified.verificationSource, "email_verification");
    const contactRow = await prisma.customerContact.findUniqueOrThrow({
      where: { id: codeContact.id },
    });
    assert.equal(contactRow.verifiedAt?.getTime(), t0.getTime());
    assert.equal(contactRow.verificationSource, "email_verification");
    await assert.rejects(
      verifyCustomerContactCode({
        verificationId: started.verificationId,
        code: started.code,
        now: t0,
      }),
      /válido o ha caducado/,
    );

    // Verificación por token.
    const tokenContact = await addCustomerContact({
      actor: { userId: owner.id },
      customerId: customer.id,
      type: "email",
      value: `token-${suffix}@example.test`,
      isPrimary: false,
    });
    const tokenStarted = await startCustomerContactVerification({
      contactId: tokenContact.id,
      channel: "email",
      purpose: "change_email",
      actor: { type: "customer", userId: customerUser.id },
      now: t0,
    });
    const tokenVerified = await verifyCustomerContactCode({
      verificationId: tokenStarted.verificationId,
      token: tokenStarted.token,
      now: t0,
    });
    assert.equal(tokenVerified.contactId, tokenContact.id);

    // TTL: caducada se revoca y no verifica el contacto.
    const ttlContact = await addCustomerContact({
      actor: { userId: owner.id },
      customerId: customer.id,
      type: "email",
      value: `ttl-${suffix}@example.test`,
      isPrimary: false,
    });
    const ttlStarted = await startCustomerContactVerification({
      contactId: ttlContact.id,
      channel: "email",
      purpose: "verify_email",
      actor: { userId: owner.id },
      now: t0,
    });
    await assert.rejects(
      verifyCustomerContactCode({
        verificationId: ttlStarted.verificationId,
        code: ttlStarted.code,
        now: new Date(t0.getTime() + CONTACT_VERIFICATION_TTL_MS + 1),
      }),
      /caducado|válido/,
    );
    const expiredRow = await prisma.customerContactVerification.findUniqueOrThrow({
      where: { id: ttlStarted.verificationId },
      select: { consumedAt: true },
    });
    assert.ok(expiredRow.consumedAt);
    const ttlContactRow = await prisma.customerContact.findUniqueOrThrow({
      where: { id: ttlContact.id },
      select: { verifiedAt: true },
    });
    assert.equal(ttlContactRow.verifiedAt, null);

    // Máximo de intentos.
    const attemptsContact = await addCustomerContact({
      actor: { userId: owner.id },
      customerId: customer.id,
      type: "phone",
      value: uniquePhone(),
      isPrimary: false,
    });
    const attemptsStarted = await startCustomerContactVerification({
      contactId: attemptsContact.id,
      channel: "sms",
      purpose: "verify_phone",
      actor: { userId: owner.id },
      now: t0,
    });
    await assert.rejects(
      startCustomerContactVerification({
        contactId: attemptsContact.id,
        channel: "email",
        purpose: "verify_phone",
        actor: { userId: owner.id },
        now: t0,
      }),
      /no corresponde/,
    );
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const wrong =
        attemptsStarted.code === String(attempt).padStart(6, "0")
          ? "999999"
          : String(attempt).padStart(6, "0");
      await assert.rejects(
        verifyCustomerContactCode({
          verificationId: attemptsStarted.verificationId,
          code: wrong,
          now: t0,
        }),
        attempt === 5 ? /Demasiados intentos/ : /válido o ha caducado/,
      );
    }
    await assert.rejects(
      verifyCustomerContactCode({
        verificationId: attemptsStarted.verificationId,
        code: attemptsStarted.code,
        now: t0,
      }),
      /Demasiados intentos/,
    );

    // Límite de solicitudes por contacto+propósito (3 cada 15 min).
    const rateContact = await addCustomerContact({
      actor: { userId: owner.id },
      customerId: customer.id,
      type: "email",
      value: `rate-${suffix}@example.test`,
      isPrimary: false,
    });
    for (let index = 0; index < 3; index += 1) {
      await startCustomerContactVerification({
        contactId: rateContact.id,
        channel: "email",
        purpose: "verify_email",
        actor: { userId: owner.id },
        now: new Date(t0.getTime() + index * 1000),
      });
    }
    await assert.rejects(
      startCustomerContactVerification({
        contactId: rateContact.id,
        channel: "email",
        purpose: "verify_email",
        actor: { userId: owner.id },
        now: new Date(t0.getTime() + 5000),
      }),
      (error: unknown) =>
        error instanceof CustomerExtensionError &&
        error.code === "too_many_requests",
    );
    await assert.rejects(
      startCustomerContactVerification({
        contactId: rateContact.id,
        channel: "email",
        purpose: "verify_email",
        actor: { userId: staff.id },
        now: new Date(t0.getTime() + CONTACT_VERIFICATION_TTL_MS + 1),
      }),
      /permiso|No tienes/i,
    );

    const contactEvents = await prisma.auditEvent.findMany({
      where: {
        entityType: "Customer",
        entityId: customer.id,
        eventType: {
          in: [
            "customer.contact_added",
            "customer.contact_updated",
            "customer.contact_removed",
            "customer.contact_verified",
          ],
        },
      },
    });
    assert.ok(contactEvents.length >= 6);
    for (const event of contactEvents) {
      const serialized = JSON.stringify({
        old: event.oldValues,
        next: event.newValues,
        reason: event.reason,
      });
      for (const value of [
        secondaryEmail.toLowerCase(),
        secondaryPhone,
        removableEmail,
        started.code,
        started.token,
        `nuevo-${suffix}@example.test`,
      ]) {
        assert.equal(serialized.includes(value), false, `audit filtró ${value}`);
      }
    }
  } finally {
    await prisma.customer.deleteMany({ where: { id: customer.id } });
    await prisma.user.deleteMany({
      where: {
        id: { in: [owner.id, receptionist.id, staff.id, customerUser.id] },
      },
    });
  }
});

test("terceros: desactivado por defecto, activación explícita, token verificado/revocado y sin vincular Customer", async () => {
  const owner = await createUser("owner", "tp-owner");
  const staff = await createUser("staff", "tp-staff");
  const customer = await createCustomer({ label: "terceros" });
  const suffix = uniqueSuffix();
  const previousSettings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
  });
  const service = await prisma.service.create({
    data: {
      name: `Servicio terceros ${suffix}`,
      slug: `tp-svc-${suffix}`,
      priceCents: 1500,
      durationMinutes: 30,
      bufferAfterMinutes: 0,
    },
    select: { id: true, name: true },
  });
  const baseStart = new Date("2027-02-01T10:00:00.000Z");
  const baseEnd = new Date(baseStart.getTime() + 30 * 60_000);
  const makeBooking = async (referenceSuffix: string) =>
    prisma.$transaction(async (tx) => {
      const root = await tx.booking.create({
        data: {
          reference: `TP-${suffix}-${referenceSuffix}`,
          customerId: customer.id,
          priceCents: 1500,
          currency: "EUR",
          policySnapshot: POLICY_SNAPSHOT,
          commercialStatus: "confirmed",
          fulfillmentStatus: "scheduled",
          source: "manual",
        },
        select: { id: true, customerId: true },
      });
      await tx.bookingItem.create({
        data: {
          bookingId: root.id,
          serviceId: service.id,
          staffId: null,
          order: 1,
          startsAt: baseStart,
          endsAt: baseEnd,
          originalStartsAt: baseStart,
          originalEndsAt: baseEnd,
          durationMinutes: 30,
          currency: "EUR",
          serviceNameSnapshot: service.name,
          policySnapshot: POLICY_SNAPSHOT,
          fulfillment: "scheduled",
          priceCents: 1500,
        },
      });
      await tx.bookingEnvelope.create({
        data: {
          bookingId: root.id,
          staffId: null,
          envelopeFrom: baseStart,
          envelopeUntil: baseEnd,
          gapMinutes: 0,
        },
      });
      return root;
    });
  const bookingIds: string[] = [];
  const beneficiaryInput = {
    firstName: "  Marta ",
    lastName: " Beneficiaria ",
    email: "Marta@Example.TEST",
    phone: "+34 600 222 333",
  };
  try {
    const booking = await makeBooking("uno");
    const booking2 = await makeBooking("dos");
    bookingIds.push(booking.id, booking2.id);
    await prisma.businessSettings.upsert({
      where: { id: 1 },
      update: { allowThirdPartyBookings: false },
      create: {
        id: 1,
        name: "Test terceros",
        allowThirdPartyBookings: false,
      },
    });
    const customerCountBefore = await prisma.customer.count();
    await assert.rejects(
      attachBookingBeneficiary({
        actor: { userId: owner.id, channel: "panel" },
        bookingId: booking.id,
        beneficiary: beneficiaryInput,
      }),
      (error: unknown) =>
        error instanceof CustomerExtensionError &&
        error.code === "third_party_disabled",
    );
    assert.equal(await prisma.bookingBeneficiary.count({ where: { bookingId: booking.id } }), 0);

    await prisma.businessSettings.update({
      where: { id: 1 },
      data: { allowThirdPartyBookings: true },
    });
    await assert.rejects(
      attachBookingBeneficiary({
        actor: { userId: owner.id },
        bookingId: booking.id,
        beneficiary: { firstName: "Marta", lastName: "Beneficiaria" },
      }),
      /al menos un correo o teléfono/,
    );
    await assert.rejects(
      attachBookingBeneficiary({
        actor: { userId: staff.id },
        bookingId: booking.id,
        beneficiary: beneficiaryInput,
      }),
      /permiso|No tienes/i,
    );

    const t0 = new Date("2027-01-15T09:00:00.000Z");
    const attached = await attachBookingBeneficiary({
      actor: { userId: owner.id, channel: "panel" },
      bookingId: booking.id,
      beneficiary: beneficiaryInput,
      now: t0,
    });
    assert.equal(attached.bookingId, booking.id);
    assert.ok(attached.token.length >= 20);
    assert.equal(
      attached.expiresAt.getTime() - t0.getTime(),
      BOOKING_BENEFICIARY_TOKEN_TTL_MS,
    );
    const stored = await prisma.bookingBeneficiary.findUniqueOrThrow({
      where: { id: attached.beneficiaryId },
    });
    assert.equal(stored.firstName, "Marta");
    assert.equal(stored.lastName, "Beneficiaria");
    assert.equal(stored.email, "marta@example.test");
    assert.equal(stored.phone, "+34600222333");
    assert.equal(stored.accessTokenHash, hashBookingBeneficiaryToken(attached.token));
    assert.notEqual(stored.accessTokenHash, attached.token);
    assert.equal(stored.accessExpiresAt?.getTime(), attached.expiresAt.getTime());
    assert.equal(stored.verifiedAt, null);
    assert.equal(await prisma.customer.count(), customerCountBefore);
    const bookingAfterAttach = await prisma.booking.findUniqueOrThrow({
      where: { id: booking.id },
      select: { customerId: true },
    });
    assert.equal(bookingAfterAttach.customerId, booking.customerId);

    await assert.rejects(
      attachBookingBeneficiary({
        actor: { userId: owner.id },
        bookingId: booking.id,
        beneficiary: beneficiaryInput,
        now: t0,
      }),
      (error: unknown) =>
        error instanceof CustomerExtensionError && error.code === "conflict",
    );
    const requestedAudit = await prisma.auditEvent.findFirst({
      where: {
        eventType: "booking.third_party_requested",
        entityId: booking.id,
      },
      orderBy: [{ createdAt: "desc" }],
    });
    assert.ok(requestedAudit);
    const requestedSerialized = JSON.stringify({
      old: requestedAudit.oldValues,
      next: requestedAudit.newValues,
      reason: requestedAudit.reason,
    });
    assert.equal(requestedSerialized.includes("Marta"), false);
    assert.equal(requestedSerialized.includes("marta@example.test"), false);
    assert.equal(requestedSerialized.includes("+34600222333"), false);
    assert.equal(requestedSerialized.includes(attached.token), false);

    const wrongToken = "x".repeat(43);
    await assert.rejects(
      verifyBookingBeneficiaryToken({
        bookingId: booking.id,
        token: wrongToken,
        now: t0,
      }),
      (error: unknown) =>
        error instanceof CustomerExtensionError && error.code === "invalid",
    );
    const stillStored = await prisma.bookingBeneficiary.findUniqueOrThrow({
      where: { id: attached.beneficiaryId },
      select: { accessTokenHash: true },
    });
    assert.ok(stillStored.accessTokenHash);

    const verified = await verifyBookingBeneficiaryToken({
      bookingId: booking.id,
      token: attached.token,
      now: t0,
    });
    assert.deepEqual(verified, {
      bookingId: booking.id,
      beneficiaryId: attached.beneficiaryId,
      firstName: "Marta",
      lastName: "Beneficiaria",
      verifiedAt: t0,
    });
    assert.equal("email" in verified, false);
    assert.equal("phone" in verified, false);
    const afterVerify = await prisma.bookingBeneficiary.findUniqueOrThrow({
      where: { id: attached.beneficiaryId },
    });
    assert.equal(afterVerify.verifiedAt?.getTime(), t0.getTime());
    assert.equal(afterVerify.accessTokenHash, null);
    assert.equal(afterVerify.accessExpiresAt, null);
    const verifiedAudit = await prisma.auditEvent.findFirst({
      where: {
        eventType: "booking.beneficiary_verified",
        entityId: booking.id,
      },
      orderBy: [{ createdAt: "desc" }],
    });
    assert.ok(verifiedAudit);
    const verifiedSerialized = JSON.stringify({
      old: verifiedAudit.oldValues,
      next: verifiedAudit.newValues,
      reason: verifiedAudit.reason,
    });
    assert.equal(verifiedSerialized.includes("Marta"), false);
    assert.equal(verifiedSerialized.includes("marta@example.test"), false);
    assert.equal(verifiedSerialized.includes(attached.token), false);
    await assert.rejects(
      verifyBookingBeneficiaryToken({
        bookingId: booking.id,
        token: attached.token,
        now: t0,
      }),
      /no es válido o ha caducado/,
    );

    const selfAttached = await attachBookingBeneficiary({
      actor: { type: "customer", customerId: booking.customerId, channel: "web" },
      bookingId: booking2.id,
      beneficiary: { firstName: "Luis", lastName: "Beneficiario", email: "luis@example.test" },
      now: t0,
    });
    await assert.rejects(
      verifyBookingBeneficiaryToken({
        bookingId: booking2.id,
        token: selfAttached.token,
        now: new Date(t0.getTime() + BOOKING_BENEFICIARY_TOKEN_TTL_MS + 1),
      }),
      (error: unknown) =>
        error instanceof CustomerExtensionError && error.code === "expired",
    );
    const expiredBeneficiary = await prisma.bookingBeneficiary.findUniqueOrThrow({
      where: { id: selfAttached.beneficiaryId },
    });
    assert.equal(expiredBeneficiary.verifiedAt, null);
    assert.equal(expiredBeneficiary.accessTokenHash, null);
    assert.equal(expiredBeneficiary.accessExpiresAt, null);
    assert.equal(await prisma.customer.count(), customerCountBefore);
  } finally {
    if (bookingIds.length > 0) {
      await prisma.booking.deleteMany({ where: { id: { in: bookingIds } } });
    }
    await prisma.service.deleteMany({ where: { id: service.id } });
    await prisma.customer.deleteMany({ where: { id: customer.id } });
    await prisma.user.deleteMany({
      where: { id: { in: [owner.id, staff.id] } },
    });
    if (previousSettings) {
      await prisma.businessSettings.update({
        where: { id: 1 },
        data: {
          allowThirdPartyBookings: previousSettings.allowThirdPartyBookings,
        },
      });
    } else {
      await prisma.businessSettings.deleteMany({ where: { id: 1 } });
    }
  }
});
