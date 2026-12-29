import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test, { after, before } from "node:test";
import { parse as parseEnv } from "dotenv";
// @ts-expect-error pg no incluye declaraciones de tipos en este proyecto.
import { Client } from "pg";

import {
  getCustomerCustomFieldValues,
  getCustomerPreferences,
  hasCurrentConsent,
  listCustomerConsents,
} from "../../src/domain/customer-extensions";
import {
  resolvePublicBookingCapabilities,
} from "../../src/domain/public-booking-extensions";
import type { CustomerExtensionActionState } from "../../src/lib/customer-extension-action-types";
import {
  updateMyPreferencesFromForm,
  recordMyConsentFromForm,
} from "../../src/lib/customer-preferences-operations";
import {
  addCustomerContactFromForm,
  attachBookingBeneficiaryFromForm,
  recordCustomerConsentFromForm,
  removeCustomerContactFromForm,
  saveConsentDefinitionFromForm,
  saveCustomFieldDefinitionFromForm,
  saveCustomerCustomFieldValuesFromForm,
  setPrimaryCustomerContactFromForm,
  startContactVerificationFromForm,
  updateCustomerContactFromForm,
  updateCustomerPreferencesFromForm,
  verifyBookingBeneficiaryTokenFromForm,
  verifyContactCodeFromForm,
} from "../../src/lib/customer-extension-operations";
import { bookingSettingsSchema } from "../../src/domain/settings";
import { saveBusinessSettingsWithAudit } from "../../src/domain/settings-admin";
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
  isolatedDatabaseName = `${baseDbName}_extui`;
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
  return `+3467${Math.floor(10000000 + Math.random() * 89999999)}`;
}

async function createUser(
  role: string,
  label: string,
  emailVerified = true,
): Promise<{ id: string; role: string }> {
  const suffix = uniqueSuffix();
  return prisma.user.create({
    data: {
      id: randomUUID(),
      name: label,
      email: `${label}-${suffix}@example.test`,
      emailVerified,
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
      lastName: input.label.slice(0, 40),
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

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

function expectSuccess(state: CustomerExtensionActionState, label: string): void {
  assert.equal(
    state.status,
    "success",
    `${label}: ${state.message ?? "sin mensaje"}`,
  );
}

function expectError(state: CustomerExtensionActionState, pattern: RegExp): void {
  assert.equal(state.status, "error", `Se esperaba error: ${JSON.stringify(state)}`);
  assert.match(state.message ?? "", pattern);
}

test("settings: modalidad pública y terceros desactivados por defecto; flag activo permite adjuntar y verificar token", async () => {
  const owner = await createUser("owner", "ui-settings-owner");
  const staff = await createUser("staff", "ui-settings-staff");
  const customer = await createCustomer({ label: "terceros" });
  const suffix = uniqueSuffix();
  const previousSettings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  const service = await prisma.service.create({
    data: {
      name: `Servicio ui terceros ${suffix}`,
      slug: `ui-tp-${suffix}`,
      priceCents: 1200,
      durationMinutes: 30,
      bufferAfterMinutes: 0,
    },
    select: { id: true, name: true },
  });
  const start = new Date("2027-05-10T10:00:00.000Z");
  const end = new Date(start.getTime() + 30 * 60_000);
  let bookingId = "";
  try {
    const booking = await prisma.$transaction(async (tx) => {
      const root = await tx.booking.create({
        data: {
          reference: `UITP-${suffix}`,
          customerId: customer.id,
          priceCents: 1200,
          currency: "EUR",
          policySnapshot: POLICY_SNAPSHOT,
          commercialStatus: "confirmed",
          fulfillmentStatus: "scheduled",
          source: "manual",
        },
        select: { id: true },
      });
      await tx.bookingItem.create({
        data: {
          bookingId: root.id,
          serviceId: service.id,
          staffId: null,
          order: 1,
          startsAt: start,
          endsAt: end,
          originalStartsAt: start,
          originalEndsAt: end,
          durationMinutes: 30,
          currency: "EUR",
          serviceNameSnapshot: service.name,
          policySnapshot: POLICY_SNAPSHOT,
          fulfillment: "scheduled",
          priceCents: 1200,
        },
      });
      await tx.bookingEnvelope.create({
        data: {
          bookingId: root.id,
          staffId: null,
          envelopeFrom: start,
          envelopeUntil: end,
          gapMinutes: 0,
        },
      });
      return root;
    });
    bookingId = booking.id;

    const parsed = bookingSettingsSchema.parse({
      onlineBooking: true,
      allowGuests: true,
      publicRegistration: false,
      publicBookingMode: "registered",
      allowThirdPartyBookings: false,
      autoConfirm: false,
      requireGuestVerification: false,
      guestVerificationMethod: "link",
      allowStaffSelection: true,
      allowStaffAssignment: true,
      allowStaffOtherAgendas: false,
      allowCancellation: false,
      allowRescheduling: false,
      cancellationMinutes: 60,
      reschedulingMinutes: 60,
      slotMinutes: 15,
      minLeadMinutes: 0,
      maxLeadDays: 30,
      gapMinutes: 0,
      confirmationMessage: "",
    });
    await saveBusinessSettingsWithAudit({
      data: parsed,
      actorUserId: owner.id,
      actorRole: owner.role,
      reason: "Prueba integración modalidad pública",
    });
    const saved = await prisma.businessSettings.findUniqueOrThrow({
      where: { id: 1 },
      select: { publicBookingMode: true, allowThirdPartyBookings: true },
    });
    assert.equal(saved.publicBookingMode, "registered");
    assert.equal(saved.allowThirdPartyBookings, false);
    assert.deepEqual(
      resolvePublicBookingCapabilities({
        onlineBooking: true,
        allowGuests: true,
        publicRegistration: false,
        publicBookingMode: saved.publicBookingMode,
      }),
      { allowGuests: false, allowRegistered: true, allowNewRegistration: false },
    );

    const attachForm = form({
      bookingId: booking.id,
      firstName: "Marta",
      lastName: "Beneficiaria",
      email: "marta.ui@example.test",
      phone: "+34 600 111 222",
    });
    const disabled = await attachBookingBeneficiaryFromForm(owner.id, attachForm);
    expectError(disabled, /terceros están desactivadas/);
    assert.equal(
      await prisma.bookingBeneficiary.count({ where: { bookingId: booking.id } }),
      0,
    );

    await saveBusinessSettingsWithAudit({
      data: { allowThirdPartyBookings: true },
      actorUserId: owner.id,
      actorRole: owner.role,
      reason: "Activar terceros en prueba",
    });
    const denied = await attachBookingBeneficiaryFromForm(staff.id, attachForm);
    expectError(denied, /permiso/i);

    const attached = await attachBookingBeneficiaryFromForm(owner.id, attachForm);
    expectSuccess(attached, "adjuntar beneficiario");
    assert.ok(attached.beneficiaryToken && attached.beneficiaryToken.length >= 20);
    assert.ok(attached.beneficiaryExpiresAt);
    const stored = await prisma.bookingBeneficiary.findUniqueOrThrow({
      where: { bookingId: booking.id },
    });
    assert.notEqual(stored.accessTokenHash, attached.beneficiaryToken);
    assert.equal(stored.verifiedAt, null);

    const verified = await verifyBookingBeneficiaryTokenFromForm(
      owner.id,
      form({ bookingId: booking.id, token: attached.beneficiaryToken! }),
    );
    expectSuccess(verified, "verificar token");
    assert.match(verified.message ?? "", /Marta Beneficiaria/);
    const verifiedStored = await prisma.bookingBeneficiary.findUniqueOrThrow({
      where: { bookingId: booking.id },
    });
    assert.ok(verifiedStored.verifiedAt);
    assert.equal(verifiedStored.accessTokenHash, null);

    const reused = await verifyBookingBeneficiaryTokenFromForm(
      owner.id,
      form({ bookingId: booking.id, token: attached.beneficiaryToken! }),
    );
    expectError(reused, /no es válido o ha caducado/);
  } finally {
    if (bookingId) {
      await prisma.booking.deleteMany({ where: { id: bookingId } });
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
          publicBookingMode: previousSettings.publicBookingMode,
          allowThirdPartyBookings: previousSettings.allowThirdPartyBookings,
        },
      });
    } else {
      await prisma.businessSettings.deleteMany({ where: { id: 1 } });
    }
  }
});

test("campos personalizados: permisos, definición, valores tipados y visibilidad por viewer", async () => {
  const owner = await createUser("owner", "ui-fields-owner");
  const receptionist = await createUser("receptionist", "ui-fields-reception");
  const staff = await createUser("staff", "ui-fields-staff");
  const customer = await createCustomer({ label: "campos-ui" });
  const suffix = uniqueSuffix();
  const definitionIds: string[] = [];
  const keys = {
    empresa: `empresa-${suffix}`,
    nota: `nota-${suffix}`,
    tamano: `tamano-${suffix}`,
  };
  try {
    const empresa = await saveCustomFieldDefinitionFromForm(
      owner.id,
      form({
        key: keys.empresa,
        labelEs: "Empresa",
        labelEn: "Company",
        type: "text",
        required: "on",
        visibleToCustomer: "on",
        active: "on",
        displayOrder: "1",
        options: "",
      }),
    );
    expectSuccess(empresa, "crear campo texto");
    const nota = await saveCustomFieldDefinitionFromForm(
      owner.id,
      form({
        key: keys.nota,
        labelEs: "Nota interna",
        labelEn: "Internal note",
        type: "text",
        visibleToCustomer: "",
        active: "on",
        displayOrder: "2",
        options: "",
      }),
    );
    expectSuccess(nota, "crear campo privado");
    const tamano = await saveCustomFieldDefinitionFromForm(
      owner.id,
      form({
        key: keys.tamano,
        labelEs: "Tamaño",
        labelEn: "Size",
        type: "select",
        options: "pequeno|Pequeño|Small\ngrande|Grande|Large",
        visibleToCustomer: "on",
        active: "on",
        displayOrder: "3",
      }),
    );
    expectSuccess(tamano, "crear campo select");

    const definitions = await prisma.customFieldDefinition.findMany({
      where: { key: { in: Object.values(keys) } },
    });
    definitionIds.push(...definitions.map((definition) => definition.id));
    assert.equal(definitions.length, 3);
    const selectDefinition = definitions.find((definition) => definition.key === keys.tamano);
    assert.ok(selectDefinition);

    const forbiddenDefinition = await saveCustomFieldDefinitionFromForm(
      receptionist.id,
      form({
        key: `sin-permiso-${suffix}`,
        labelEs: "Sin permiso",
        type: "text",
        active: "on",
      }),
    );
    expectError(forbiddenDefinition, /permiso/i);

    const forbiddenValues = await saveCustomerCustomFieldValuesFromForm(
      staff.id,
      form({ customerId: customer.id, [`field_${keys.empresa}`]: "Sin permiso" }),
    );
    expectError(forbiddenValues, /permiso/i);

    const invalidSelect = await saveCustomerCustomFieldValuesFromForm(
      receptionist.id,
      form({
        customerId: customer.id,
        [`field_${keys.empresa}`]: "Acme SL",
        [`field_${keys.tamano}`]: "mediano",
      }),
    );
    expectError(invalidSelect, /opción/);

    const saved = await saveCustomerCustomFieldValuesFromForm(
      receptionist.id,
      form({
        customerId: customer.id,
        [`field_${keys.empresa}`]: "Acme SL",
        [`field_${keys.nota}`]: "Privada",
        [`field_${keys.tamano}`]: "grande",
      }),
    );
    expectSuccess(saved, "guardar valores");

    const panelValues = await getCustomerCustomFieldValues({
      customerId: customer.id,
      viewer: "panel",
    });
    assert.equal(panelValues.length, 3);
    const byKey = new Map(panelValues.map((row) => [row.key, row.value]));
    assert.equal(byKey.get(keys.empresa), "Acme SL");
    assert.equal(byKey.get(keys.tamano), "grande");
    const customerValues = await getCustomerCustomFieldValues({
      customerId: customer.id,
      viewer: "customer",
    });
    assert.equal(customerValues.length, 2);
    assert.equal(customerValues.some((row) => row.key === keys.nota), false);

    const edited = await saveCustomFieldDefinitionFromForm(
      owner.id,
      form({
        id: selectDefinition.id,
        key: keys.tamano,
        labelEs: "Tamaño editado",
        labelEn: "Edited size",
        type: "select",
        options: "pequeno|Pequeño|Small\ngrande|Grande|Large\nmediano|Mediano|Medium",
        visibleToCustomer: "on",
        active: "on",
        displayOrder: "3",
      }),
    );
    expectSuccess(edited, "editar campo");
    const editedDefinition = await prisma.customFieldDefinition.findUniqueOrThrow({
      where: { id: selectDefinition.id },
    });
    assert.match(JSON.stringify(editedDefinition.label), /Tamaño editado/);
  } finally {
    await prisma.customer.deleteMany({ where: { id: customer.id } });
    await prisma.customFieldDefinition.deleteMany({
      where: { id: { in: definitionIds } },
    });
    await prisma.user.deleteMany({
      where: { id: { in: [owner.id, receptionist.id, staff.id] } },
    });
  }
});

test("consentimientos y preferencias: versión vigente, retiro, permisos y cliente solo modifica su ficha", async () => {
  const owner = await createUser("owner", "ui-consent-owner");
  const receptionist = await createUser("receptionist", "ui-consent-reception");
  const staff = await createUser("staff", "ui-consent-staff");
  const customerUser = await createUser("customer", "ui-consent-customer");
  const otherCustomerUser = await createUser("customer", "ui-consent-other");
  const customer = await createCustomer({ label: "consent-ui", userId: customerUser.id });
  const otherCustomer = await createCustomer({
    label: "consent-otro",
    userId: otherCustomerUser.id,
  });
  const suffix = uniqueSuffix();
  const slug = `ui-consent-${suffix}`;
  let definitionId = "";
  try {
    const created = await saveConsentDefinitionFromForm(
      owner.id,
      form({
        slug,
        purpose: "marketing",
        version: "1.0",
        titleEs: "Comunicaciones comerciales",
        titleEn: "Marketing communications",
        bodyEs: "Acepto recibir comunicaciones comerciales.",
        bodyEn: "I agree to receive marketing communications.",
        required: "",
        active: "on",
      }),
    );
    expectSuccess(created, "crear consentimiento");
    const definition = await prisma.consentDefinition.findUniqueOrThrow({
      where: { slug },
    });
    definitionId = definition.id;

    const deniedDefinition = await saveConsentDefinitionFromForm(
      receptionist.id,
      form({
        slug: `ui-consent-denied-${suffix}`,
        purpose: "marketing",
        version: "1.0",
        titleEs: "No",
        titleEn: "No",
        bodyEs: "No",
        bodyEn: "No",
        active: "on",
      }),
    );
    expectError(deniedDefinition, /permiso/i);

    const deniedConsent = await recordCustomerConsentFromForm(
      staff.id,
      form({ customerId: customer.id, slug, action: "grant" }),
    );
    expectError(deniedConsent, /permiso/i);

    const granted = await recordCustomerConsentFromForm(
      receptionist.id,
      form({ customerId: customer.id, slug, action: "grant" }),
    );
    expectSuccess(granted, "registrar consentimiento");
    assert.equal(await hasCurrentConsent(customer.id, slug), true);

    const withdrawn = await recordCustomerConsentFromForm(
      owner.id,
      form({ customerId: customer.id, slug, action: "withdraw" }),
    );
    expectSuccess(withdrawn, "retirar consentimiento");
    assert.equal(await hasCurrentConsent(customer.id, slug), false);
    assert.equal(await hasCurrentConsent(customer.id, slug, false), true);

    const v2 = await saveConsentDefinitionFromForm(
      owner.id,
      form({
        id: definitionId,
        slug,
        purpose: "marketing",
        version: "2.0",
        titleEs: "Comunicaciones v2",
        titleEn: "Communications v2",
        bodyEs: "Acepto comunicaciones versión 2.",
        bodyEn: "I agree to communications version 2.",
        active: "on",
      }),
    );
    expectSuccess(v2, "actualizar versión consentimiento");
    assert.equal(await hasCurrentConsent(customer.id, slug), false);

    const stale = await recordMyConsentFromForm(
      customerUser.id,
      form({ slug, version: "1.0", action: "grant" }),
    );
    expectError(stale, /versión del consentimiento ha cambiado/);
    const selfConsent = await recordMyConsentFromForm(
      customerUser.id,
      form({ slug, version: "2.0", action: "grant" }),
    );
    expectSuccess(selfConsent, "consentimiento propio");
    assert.equal(await hasCurrentConsent(customer.id, slug), true);
    const history = await listCustomerConsents({ customerId: customer.id });
    assert.deepEqual(
      history.filter((entry) => entry.slug === slug).map((entry) => entry.version),
      ["2.0", "1.0"],
    );

    const deniedPrefs = await updateCustomerPreferencesFromForm(
      staff.id,
      form({
        customerId: customer.id,
        locale: "en",
        channelEmail: "on",
        channelInApp: "on",
        remindersEnabled: "on",
        securityAlerts: "on",
      }),
    );
    expectError(deniedPrefs, /permiso/i);

    const selfPrefs = await updateMyPreferencesFromForm(
      customerUser.id,
      form({
        customerId: otherCustomer.id,
        locale: "en-US",
        channelInApp: "on",
        securityAlerts: "on",
      }),
    );
    expectSuccess(selfPrefs, "preferencias propias");
    const own = await getCustomerPreferences({ customerId: customer.id });
    assert.equal(own.locale, "en-US");
    assert.equal(own.channelEmail, false);
    assert.equal(own.channelInApp, true);
    assert.equal(own.remindersEnabled, false);
    const other = await getCustomerPreferences({ customerId: otherCustomer.id });
    assert.equal(other.locale, null);
    assert.equal(other.channelEmail, true);

    const nonCustomer = await updateMyPreferencesFromForm(
      owner.id,
      form({ locale: "es", channelEmail: "on" }),
    );
    expectError(nonCustomer, /sesión ha caducado|permiso/i);

    const panelPrefs = await updateCustomerPreferencesFromForm(
      receptionist.id,
      form({
        customerId: otherCustomer.id,
        locale: "es",
        channelEmail: "on",
        channelInApp: "on",
        remindersEnabled: "on",
        securityAlerts: "on",
      }),
    );
    expectSuccess(panelPrefs, "preferencias panel");
    assert.equal(
      (await getCustomerPreferences({ customerId: otherCustomer.id })).locale,
      "es",
    );
  } finally {
    await prisma.customer.deleteMany({
      where: { id: { in: [customer.id, otherCustomer.id] } },
    });
    if (definitionId) {
      await prisma.consentDefinition.deleteMany({ where: { id: definitionId } });
    }
    await prisma.user.deleteMany({
      where: {
        id: {
          in: [
            owner.id,
            receptionist.id,
            staff.id,
            customerUser.id,
            otherCustomerUser.id,
          ],
        },
      },
    });
  }
});

test("contactos y verificación OTP: permisos, primario, código mostrado una vez y verificación", async () => {
  const owner = await createUser("owner", "ui-contact-owner");
  const receptionist = await createUser("receptionist", "ui-contact-reception");
  const staff = await createUser("staff", "ui-contact-staff");
  const customer = await createCustomer({ label: "contactos-ui" });
  const suffix = uniqueSuffix();
  const secondaryEmail = `ui-secundario-${suffix}@example.test`;
  const removableEmail = `ui-remover-${suffix}@example.test`;
  const contactIds: string[] = [];
  try {
    const denied = await addCustomerContactFromForm(
      staff.id,
      form({
        customerId: customer.id,
        type: "email",
        value: secondaryEmail,
        isPrimary: "",
      }),
    );
    expectError(denied, /permiso/i);

    const added = await addCustomerContactFromForm(
      receptionist.id,
      form({
        customerId: customer.id,
        type: "email",
        value: secondaryEmail,
        isPrimary: "",
      }),
    );
    expectSuccess(added, "añadir contacto");
    const contact = await prisma.customerContact.findFirstOrThrow({
      where: { customerId: customer.id, value: secondaryEmail },
    });
    contactIds.push(contact.id);

    const updated = await updateCustomerContactFromForm(
      owner.id,
      form({
        contactId: contact.id,
        value: `  Nuevo-${suffix}@Example.TEST `,
        evidence: "",
      }),
    );
    expectSuccess(updated, "editar contacto");
    const updatedContact = await prisma.customerContact.findUniqueOrThrow({
      where: { id: contact.id },
    });
    assert.equal(updatedContact.value, `nuevo-${suffix}@example.test`);

    const primary = await addCustomerContactFromForm(
      receptionist.id,
      form({
        customerId: customer.id,
        type: "email",
        value: `ui-primario-${suffix}@example.test`,
        isPrimary: "on",
      }),
    );
    expectSuccess(primary, "añadir primario");
    const primaryContact = await prisma.customerContact.findFirstOrThrow({
      where: { customerId: customer.id, isPrimary: true, type: "email" },
    });
    contactIds.push(primaryContact.id);

    const primaryDenied = await removeCustomerContactFromForm(owner.id, form({ contactId: primaryContact.id }));
    expectError(primaryDenied, /contacto primario/);

    const setPrimary = await setPrimaryCustomerContactFromForm(
      owner.id,
      form({ contactId: contact.id, evidence: "verificado por recepción" }),
    );
    expectSuccess(setPrimary, "cambiar primario");
    const newPrimary = await prisma.customerContact.findUniqueOrThrow({
      where: { id: contact.id },
    });
    assert.equal(newPrimary.isPrimary, true);

    const started = await startContactVerificationFromForm(
      receptionist.id,
      form({ contactId: contact.id }),
    );
    expectSuccess(started, "iniciar verificación");
    assert.ok(started.verificationId);
    assert.match(started.verificationCode ?? "", /^\d{6}$/);
    assert.ok((started.verificationToken ?? "").length >= 20);
    assert.ok(started.expiresAt);

    const wrongCode = started.verificationCode === "000000" ? "111111" : "000000";
    const wrong = await verifyContactCodeFromForm(
      owner.id,
      form({ verificationId: started.verificationId!, code: wrongCode }),
    );
    expectError(wrong, /válido o ha caducado/);

    const verified = await verifyContactCodeFromForm(
      owner.id,
      form({ verificationId: started.verificationId!, code: started.verificationCode! }),
    );
    expectSuccess(verified, "verificar contacto");
    const verifiedContact = await prisma.customerContact.findUniqueOrThrow({
      where: { id: contact.id },
    });
    assert.ok(verifiedContact.verifiedAt);
    assert.equal(verifiedContact.verificationSource, "email_verification");

    const removable = await addCustomerContactFromForm(
      owner.id,
      form({
        customerId: customer.id,
        type: "email",
        value: removableEmail,
        isPrimary: "",
      }),
    );
    expectSuccess(removable, "añadir contacto eliminable");
    const removableContact = await prisma.customerContact.findFirstOrThrow({
      where: { customerId: customer.id, value: removableEmail },
    });
    contactIds.push(removableContact.id);
    const removed = await removeCustomerContactFromForm(
      owner.id,
      form({ contactId: removableContact.id }),
    );
    expectSuccess(removed, "eliminar contacto");
    assert.equal(
      await prisma.customerContact.count({ where: { id: removableContact.id } }),
      0,
    );

    const verifyAudit = await prisma.auditEvent.findFirst({
      where: {
        eventType: "customer.contact_verified",
        entityType: "Customer",
        entityId: customer.id,
      },
      orderBy: [{ createdAt: "desc" }],
    });
    assert.ok(verifyAudit);
    const serialized = JSON.stringify({
      oldValues: verifyAudit.oldValues,
      newValues: verifyAudit.newValues,
      reason: verifyAudit.reason,
    });
    assert.equal(serialized.includes(started.verificationCode!), false);
    assert.equal(serialized.includes(started.verificationToken!), false);
    assert.equal(serialized.includes(secondaryEmail), false);
  } finally {
    await prisma.customer.deleteMany({ where: { id: customer.id } });
    await prisma.user.deleteMany({
      where: { id: { in: [owner.id, receptionist.id, staff.id] } },
    });
    void contactIds;
  }
});
