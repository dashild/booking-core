import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { config } from "dotenv";
// @ts-expect-error pg no incluye declaraciones de tipos en este proyecto.
import { Client } from "pg";

import {
  BusinessExportError,
  BusinessImportError,
  MemoryBusinessImportReader,
  exportBusinessData,
  importBusinessData,
} from "../../src/domain/business-export";
import {
  BUSINESS_EXPORT_DEFAULT_VERSION,
  BUSINESS_EXPORT_ENTITIES,
  getBusinessEntityColumns,
} from "../../src/domain/business-export-entities";

config({ path: ".env.development.local", quiet: true });

const baseDatabaseUrl = process.env.DATABASE_URL;
if (!baseDatabaseUrl) {
  throw new Error("Falta DATABASE_URL en .env.development.local.");
}

function databaseUrl(name: string): string {
  const url = new URL(baseDatabaseUrl!);
  url.pathname = `/${name}`;
  return url.toString();
}

const SOURCE_URL = databaseUrl("booking_core_testing_dist");
const TARGET_URL = databaseUrl("booking_core_testing_dist_import");

function maintenanceUrl(url: string): string {
  const parsed = new URL(url);
  parsed.pathname = "/postgres";
  return parsed.toString();
}

function sha256(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

function createPrisma(url: string): PrismaClient {
  return new PrismaClient({
    adapter: new PrismaPg({
      connectionString: url,
      max: 5,
      connectionTimeoutMillis: 10_000,
    }),
  });
}

async function recreateDatabase(url: string): Promise<void> {
  const name = decodeURIComponent(new URL(url).pathname.slice(1));
  assert.match(name, /^booking_core_testing_dist(_import)?$/);
  const admin = new Client({ connectionString: maintenanceUrl(url) });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.query(`CREATE DATABASE "${name}"`);
  } finally {
    await admin.end();
  }
}

function migrateDatabase(url: string): void {
  const result = spawnSync("pnpm", ["prisma", "migrate", "deploy"], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url },
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error(
      `prisma migrate deploy falló: ${result.stderr || result.stdout}`,
    );
  }
}

async function tableCount(db: PrismaClient, table: string): Promise<number> {
  const rows = await db.$queryRawUnsafe<Array<{ count: number }>>(
    `SELECT COUNT(*)::int AS "count" FROM "${table}"`,
  );
  return Number(rows[0]?.count ?? 0);
}

function cloneFiles(files: ReadonlyMap<string, Buffer>): Map<string, Buffer> {
  return new Map(
    [...files.entries()].map(([path, content]) => [path, Buffer.from(content)]),
  );
}

function readManifestObject(files: ReadonlyMap<string, Buffer>): Record<string, unknown> {
  const raw = files.get("manifest.json");
  assert.ok(raw);
  return JSON.parse(raw.toString("utf8")) as Record<string, unknown>;
}

function writeManifestObject(
  files: Map<string, Buffer>,
  manifest: Record<string, unknown>,
): void {
  files.set("manifest.json", Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`));
}

function mutateEntityLines(
  files: Map<string, Buffer>,
  entity: string,
  mutate: (records: Array<Record<string, unknown>>) => Array<Record<string, unknown>>,
): void {
  const path = `entities/${entity}.ndjson`;
  const current = files.get(path);
  assert.ok(current);
  const lines = current.toString("utf8").split("\n").filter((line) => line.length > 0);
  const records = lines.map((line) => JSON.parse(line) as Record<string, unknown>);
  const next = mutate(records);
  const content = next.length > 0 ? `${next.map((row) => JSON.stringify(row)).join("\n")}\n` : "";
  files.set(path, Buffer.from(content, "utf8"));
  const manifest = readManifestObject(files);
  const entities = manifest.entities as Record<
    string,
    { file: string; format: string; count: number; checksum: string }
  >;
  entities[entity] = {
    ...entities[entity],
    count: next.length,
    checksum: sha256(content),
  };
  writeManifestObject(files, manifest);
}

function assertImportCode(error: unknown, code: string): boolean {
  return error instanceof BusinessImportError && error.code === code;
}

test(
  "BC-DIST-01: export portable, dry-run, import aislado, checksums/media/relaciones, secretos excluidos y rollback",
  { timeout: 240_000 },
  async () => {
    await recreateDatabase(SOURCE_URL);
    await recreateDatabase(TARGET_URL);
    migrateDatabase(SOURCE_URL);
    migrateDatabase(TARGET_URL);

    const source = createPrisma(SOURCE_URL);
    const target = createPrisma(TARGET_URL);
    const tempDir = await mkdtemp(join(tmpdir(), "booking-dist-cli-"));

    try {
      const suffix = randomUUID().slice(0, 8);
      const secret = {
        accountPassword: `password-hash-${suffix}`,
        sessionToken: `session-token-${suffix}`,
        verification: `verification-${suffix}`,
        twoFactor: `totp-secret-${suffix}`,
        recovery: `recovery-hash-${suffix}`,
        passkeyPublic: `passkey-public-${suffix}`,
        passkeyCredential: `passkey-credential-${suffix}`,
        bookingAccess: `booking-access-token-${suffix}`,
        guestToken: `guest-token-${suffix}`,
        guestCode: `guest-code-${suffix}`,
        contactCode: `contact-code-${suffix}`,
        identityToken: `identity-token-${suffix}`,
        csvToken: `csv-export-token-${suffix}`,
        notificationRecipient: `receptor-secreto-${suffix}@example.test`,
        privacyReason: `motivo-privado-${suffix}`,
        auditReason: `auditoria-secreta-${suffix}`,
        idempotency: `idempotency-secreto-${suffix}`,
        beneficiaryToken: `beneficiary-token-${suffix}`,
        linkEvidence: `evidence-${suffix}`,
        mergeReason: `merge-reason-${suffix}`,
      };

      const owner = await source.user.create({
        data: {
          id: `owner-${suffix}`,
          name: "Owner Test",
          email: `owner-${suffix}@example.test`,
          emailVerified: true,
          role: "owner",
        },
      });
      const staffUser = await source.user.create({
        data: {
          id: `staff-user-${suffix}`,
          name: "Staff User",
          email: `staff-user-${suffix}@example.test`,
          emailVerified: true,
          role: "staff",
        },
      });
      const customerUser = await source.user.create({
        data: {
          id: `customer-user-${suffix}`,
          name: "Customer User",
          email: `customer-user-${suffix}@example.test`,
          emailVerified: true,
          role: "customer",
        },
      });
      const restricted = await source.user.create({
        data: {
          id: `restricted-${suffix}`,
          name: "Restricted User",
          email: `restricted-${suffix}@example.test`,
          emailVerified: true,
          role: "receptionist",
        },
      });
      // receptionist no tiene settings.manage (sí customer.export/import):
      // se usa para comprobar la autorización de negocio.
      await source.account.create({
        data: {
          id: `account-${suffix}`,
          accountId: `account-${suffix}`,
          providerId: "credential",
          userId: owner.id,
          password: secret.accountPassword,
        },
      });
      await source.session.create({
        data: {
          id: `session-${suffix}`,
          expiresAt: new Date("2028-01-01T00:00:00.000Z"),
          token: secret.sessionToken,
          userId: owner.id,
        },
      });
      await source.verification.create({
        data: {
          id: `verification-${suffix}`,
          identifier: `verify-${suffix}`,
          value: secret.verification,
          expiresAt: new Date("2028-01-01T00:00:00.000Z"),
        },
      });
      await source.twoFactor.create({
        data: {
          id: `two-factor-${suffix}`,
          userId: owner.id,
          secret: secret.twoFactor,
          backupCodes: "[]",
        },
      });
      await source.recoveryCode.create({
        data: {
          id: `recovery-${suffix}`,
          userId: owner.id,
          codeHash: secret.recovery,
        },
      });
      await source.passkey.create({
        data: {
          id: `passkey-${suffix}`,
          userId: owner.id,
          publicKey: secret.passkeyPublic,
          credentialID: secret.passkeyCredential,
          deviceType: "singleDevice",
        },
      });

      await source.businessSettings.create({
        data: {
          id: 1,
          name: `Negocio Portable ${suffix}`,
          legalName: "Negocio Portable S.L.",
          taxId: `B${suffix}`,
          templateSlug: "centro-estetica",
          email: `negocio-${suffix}@example.test`,
          timezone: "Europe/Madrid",
          locale: "es-ES",
          currency: "EUR",
          onlineBooking: true,
          allowGuests: true,
          publicBookingMode: "both",
          labels: { staffPlural: "Profesionales" },
          appearance: { primary: "#112233" },
        },
      });
      await source.businessHour.createMany({
        data: [
          { id: `bh-1-${suffix}`, dayOfWeek: 1, opensMinute: 600, closesMinute: 1020 },
          { id: `bh-2-${suffix}`, dayOfWeek: 2, opensMinute: 600, closesMinute: 1020 },
        ],
      });
      await source.businessClosure.create({
        data: {
          id: `closure-${suffix}`,
          startsAt: new Date("2027-12-25T00:00:00.000Z"),
          endsAt: new Date("2027-12-26T00:00:00.000Z"),
          reason: "Festivo",
        },
      });

      const category = await source.serviceCategory.create({
        data: {
          id: `cat-${suffix}`,
          name: "Categoría",
          slug: `cat-${suffix}`,
        },
      });
      const service = await source.service.create({
        data: {
          id: `svc-${suffix}`,
          name: "Servicio",
          slug: `svc-${suffix}`,
          priceCents: 2500,
          durationMinutes: 30,
          bufferAfterMinutes: 5,
          categoryId: category.id,
          translations: { es: "Servicio" },
        },
      });
      const variant = await source.serviceVariant.create({
        data: {
          id: `var-${suffix}`,
          serviceId: service.id,
          name: "Variante",
          slug: `var-${suffix}`,
          priceCents: 3000,
          durationMinutes: 40,
        },
      });

      const exclusiveResource = await source.resource.create({
        data: {
          id: `res-ex-${suffix}`,
          name: "Sala privada",
          slug: `res-ex-${suffix}`,
          kind: "exclusive",
          capacity: 1,
        },
      });
      const sharedResource = await source.resource.create({
        data: {
          id: `res-sh-${suffix}`,
          name: "Sala compartida",
          slug: `res-sh-${suffix}`,
          kind: "shared",
          capacity: 3,
        },
      });
      const resourceGroup = await source.resourceGroup.create({
        data: {
          id: `group-${suffix}`,
          name: "Grupo recursos",
          slug: `group-${suffix}`,
        },
      });
      await source.resourceGroupMember.create({
        data: { groupId: resourceGroup.id, resourceId: exclusiveResource.id },
      });
      await source.serviceResourceRequirement.create({
        data: {
          id: `req-${suffix}`,
          serviceId: service.id,
          variantId: variant.id,
          resourceId: exclusiveResource.id,
          quantity: 1,
        },
      });
      await source.resourceBlock.create({
        data: {
          id: `rblock-${suffix}`,
          resourceId: exclusiveResource.id,
          kind: "maintenance",
          startsAt: new Date("2027-02-05T08:00:00.000Z"),
          endsAt: new Date("2027-02-05T09:00:00.000Z"),
          reason: "Mantenimiento",
        },
      });

      const staff = await source.staff.create({
        data: {
          id: `staff-${suffix}`,
          firstName: "Ana",
          lastName: "Portable",
          email: `ana-${suffix}@example.test`,
          phone: `+34600${suffix.slice(0, 6)}`,
          userId: staffUser.id,
          specialty: "Estética",
        },
      });
      await source.staffHour.create({
        data: {
          id: `shour-${suffix}`,
          staffId: staff.id,
          dayOfWeek: 1,
          opensMinute: 600,
          closesMinute: 1020,
        },
      });
      await source.staffAbsence.create({
        data: {
          id: `sabs-${suffix}`,
          staffId: staff.id,
          kind: "vacation",
          startsAt: new Date("2027-08-01T00:00:00.000Z"),
          endsAt: new Date("2027-08-10T00:00:00.000Z"),
          notes: "Vacaciones",
        },
      });
      await source.manualBlock.create({
        data: {
          id: `mblock-${suffix}`,
          staffId: staff.id,
          startsAt: new Date("2027-02-06T12:00:00.000Z"),
          endsAt: new Date("2027-02-06T13:00:00.000Z"),
          reason: "Formación",
        },
      });
      await source.scheduleRule.create({
        data: {
          id: `srule-${suffix}`,
          scopeType: "STAFF",
          staffId: staff.id,
          dayOfWeek: 1,
          opensMinute: 600,
          closesMinute: 1020,
        },
      });
      await source.scheduleSeason.create({
        data: {
          id: `sseason-${suffix}`,
          name: "Temporada",
          scopeType: "STAFF",
          staffId: staff.id,
          startsOn: new Date("2027-06-01T00:00:00.000Z"),
          endsOn: new Date("2027-09-01T00:00:00.000Z"),
          weekly: [{ dayOfWeek: 1, opensMinute: 600, closesMinute: 1020 }],
        },
      });
      await source.scheduleException.create({
        data: {
          id: `sexc-${suffix}`,
          scopeType: "STAFF",
          staffId: staff.id,
          date: new Date("2027-02-08T00:00:00.000Z"),
          kind: "closed",
          reason: "Excepción",
          authorizedByUserId: owner.id,
        },
      });

      const staffService = await source.staffService.create({
        data: {
          id: `ss-${suffix}`,
          staffId: staff.id,
          serviceId: service.id,
          enabled: true,
        },
      });
      await source.staffServiceVariant.create({
        data: {
          id: `ssv-${suffix}`,
          staffServiceId: staffService.id,
          variantId: variant.id,
          enabled: true,
        },
      });
      const pack = await source.pack.create({
        data: {
          id: `pack-${suffix}`,
          name: "Pack",
          slug: `pack-${suffix}`,
          pricingMode: "sum",
        },
      });
      await source.packItem.create({
        data: {
          id: `packitem-${suffix}`,
          packId: pack.id,
          serviceId: service.id,
          variantId: variant.id,
          quantity: 1,
          order: 1,
        },
      });

      const customField = await source.customFieldDefinition.create({
        data: {
          id: `cfield-${suffix}`,
          key: `campo-${suffix}`,
          label: { es: "Campo" },
          type: "text",
        },
      });
      const consentDefinition = await source.consentDefinition.create({
        data: {
          id: `consentdef-${suffix}`,
          slug: `consent-${suffix}`,
          purpose: "service",
          version: "1.0",
          title: { es: "Consentimiento" },
          body: { es: "Texto" },
        },
      });

      // IDs elegidos para que la fila fusionada (a-...) se ordene antes que su
      // destino (z-...) y probar el tratamiento de la FK autorreferente.
      const customerTarget = await source.customer.create({
        data: {
          id: `cust-z-target-${suffix}`,
          firstName: "Cliente",
          lastName: "Destino",
          userId: customerUser.id,
          onlineBookingBlocked: true,
          onlineBookingBlockedById: owner.id,
          internalNotes: "Nota interna",
          locale: "es-ES",
        },
      });
      await source.customerContact.createMany({
        data: [
          {
            id: `contact-phone-${suffix}`,
            customerId: customerTarget.id,
            type: "phone",
            value: `+34611${suffix.slice(0, 6)}`,
            isPrimary: true,
          },
          {
            id: `contact-email-${suffix}`,
            customerId: customerTarget.id,
            type: "email",
            value: `cliente-${suffix}@example.test`,
            isPrimary: true,
          },
        ],
      });
      const sourceContacts = await source.customerContact.findMany({
        where: { customerId: customerTarget.id },
        orderBy: { id: "asc" },
      });
      assert.equal(sourceContacts.length, 2, "Los contactos son explícitos en el modelo único.");
      await source.customerContact.create({
        data: {
          id: `contact-extra-${suffix}`,
          customerId: customerTarget.id,
          type: "email",
          value: `alt-${suffix}@example.test`,
          isPrimary: false,
        },
      });
      const mergedCustomer = await source.customer.create({
        data: {
          id: `cust-a-merged-${suffix}`,
          firstName: "Cliente",
          lastName: "Fusionado",
          active: false,
          mergedIntoId: customerTarget.id,
          mergedAt: new Date("2026-12-20T10:00:00.000Z"),
        },
      });
      const mainCustomer = await source.customer.create({
        data: {
          id: `cust-m-main-${suffix}`,
          firstName: "Cliente",
          lastName: "Principal",
        },
      });
      await source.customerContact.createMany({
        data: [
          {
            id: `contact-main-phone-${suffix}`,
            customerId: mainCustomer.id,
            type: "phone",
            value: `+34622${suffix.slice(0, 6)}`,
            isPrimary: true,
          },
          {
            id: `contact-main-email-${suffix}`,
            customerId: mainCustomer.id,
            type: "email",
            value: `principal-${suffix}@example.test`,
            isPrimary: true,
          },
        ],
      });
      await source.customerMerge.create({
        data: {
          id: `cmerge-${suffix}`,
          sourceCustomerId: mergedCustomer.id,
          targetCustomerId: customerTarget.id,
          actorUserId: owner.id,
          reason: secret.mergeReason,
          summary: { mergedNotes: 0 },
        },
      });
      await source.customerBlockEvent.create({
        data: {
          id: `cblock-${suffix}`,
          customerId: customerTarget.id,
          action: "blocked",
          reason: "Motivo bloqueo",
          actorUserId: owner.id,
        },
      });
      await source.customerPreference.create({
        data: {
          id: `cpref-${suffix}`,
          customerId: customerTarget.id,
          locale: "es-ES",
          channelEmail: false,
          remindersEnabled: false,
        },
      });
      await source.customerConsent.create({
        data: {
          id: `cconsent-${suffix}`,
          customerId: customerTarget.id,
          definitionId: consentDefinition.id,
          version: "1.0",
          granted: true,
          source: "panel",
          evidence: { canal: "test" },
          acceptedAt: new Date("2026-12-21T10:00:00.000Z"),
        },
      });
      await source.customerCustomFieldValue.create({
        data: {
          id: `ccustom-${suffix}`,
          customerId: customerTarget.id,
          definitionId: customField.id,
          value: "valor",
        },
      });
      await source.customerContactVerification.create({
        data: {
          id: `ccverify-${suffix}`,
          contactId: sourceContacts[0].id,
          channel: "email",
          purpose: "verify_email",
          codeHash: secret.contactCode,
          tokenHash: `${secret.identityToken}-contact`,
          expiresAt: new Date("2028-01-01T00:00:00.000Z"),
        },
      });
      await source.customerIdentityVerification.create({
        data: {
          id: `civerify-${suffix}`,
          customerId: customerTarget.id,
          purpose: "claim_customer",
          channel: "email_otp",
          status: "pending",
          codeHash: secret.contactCode,
          tokenHash: secret.identityToken,
          expiresAt: new Date("2028-01-01T00:00:00.000Z"),
        },
      });
      await source.customerAccountLink.create({
        data: {
          id: `caccount-${suffix}`,
          customerId: customerTarget.id,
          userId: customerUser.id,
          status: "verified",
          method: "manual_verified",
          evidence: secret.linkEvidence,
        },
      });

      const series = await source.series.create({
        data: {
          id: `series-${suffix}`,
          name: "Serie semanal",
          customerId: customerTarget.id,
          serviceId: service.id,
          staffId: staff.id,
          resourceId: exclusiveResource.id,
          packId: pack.id,
          frequency: "weekly",
          startDate: new Date("2027-02-01T00:00:00.000Z"),
          endDate: new Date("2027-04-01T00:00:00.000Z"),
          timeOfDayMinute: 600,
          durationMinutes: 30,
          maxOccurrences: 8,
        },
      });

      const startsAt = new Date("2027-02-01T10:00:00.000Z");
      const endsAt = new Date("2027-02-01T10:30:00.000Z");
      const bookingPolicySnapshot = {
            allowCancellation: false,
            allowRescheduling: false,
            cancellationMinutes: 1440,
            reschedulingMinutes: 1440,
          };
      const booking = await source.booking.create({
        data: {
          id: `booking-${suffix}`,
          reference: `REF-${suffix}`,
          customerId: customerTarget.id,
          priceCents: 2500,
          currency: "EUR",
          commercialStatus: "confirmed",
          fulfillmentStatus: "scheduled",
          source: "manual",
          packId: pack.id,
          seriesId: series.id,
          occurrenceKey: `occ-${suffix}`,
          quoteHash: `quote-${suffix}`,
          createdByUserId: owner.id,
          policySnapshot: bookingPolicySnapshot,
        },
      });
      const bookingItem = await source.bookingItem.create({
        data: {
          id: `bitem-${suffix}`,
          bookingId: booking.id,
          serviceId: service.id,
          variantId: variant.id,
          staffId: staff.id,
          order: 1,
          startsAt,
          endsAt,
          originalStartsAt: startsAt,
          originalEndsAt: endsAt,
          durationMinutes: 30,
          priceCents: 2500,
          currency: "EUR",
          serviceNameSnapshot: service.name,
          staffNameSnapshot: `${staff.firstName} ${staff.lastName}`.trim(),
          policySnapshot: bookingPolicySnapshot,
          fulfillment: "scheduled",
        },
      });
      await source.staffAllocation.create({
        data: {
          id: `alloc-${suffix}`,
          bookingId: booking.id,
          bookingItemId: bookingItem.id,
          staffId: staff.id,
          occupiedFrom: startsAt,
          occupiedUntil: endsAt,
        },
      });
      await source.bookingEnvelope.create({
        data: {
          id: `envelope-${suffix}`,
          bookingId: booking.id,
          staffId: staff.id,
          envelopeFrom: startsAt,
          envelopeUntil: endsAt,
          gapMinutes: 0,
        },
      });
      await source.bookingGap.create({
        data: {
          id: `gap-${suffix}`,
          bookingId: booking.id,
          staffId: staff.id,
          startsAt: new Date("2027-02-01T10:10:00.000Z"),
          endsAt: new Date("2027-02-01T10:20:00.000Z"),
          reason: "Hueco",
        },
      });
      await source.resourceExclusiveAllocation.create({
        data: {
          id: `rex-${suffix}`,
          resourceId: exclusiveResource.id,
          bookingId: booking.id,
          bookingItemId: bookingItem.id,
          occupiedFrom: startsAt,
          occupiedUntil: endsAt,
        },
      });
      await source.resourceSharedUsage.create({
        data: {
          id: `rsh-${suffix}`,
          resourceId: sharedResource.id,
          bookingId: booking.id,
          bookingItemId: bookingItem.id,
          startsAt,
          endsAt,
          quantity: 1,
        },
      });
      await source.bookingBeneficiary.create({
        data: {
          id: `benef-${suffix}`,
          bookingId: booking.id,
          firstName: "Beneficiario",
          lastName: "Tercero",
          email: `benef-${suffix}@example.test`,
          accessTokenHash: secret.beneficiaryToken,
          accessExpiresAt: new Date("2028-01-01T00:00:00.000Z"),
        },
      });
      await source.bookingEvent.create({
        data: {
          id: `bevent-${suffix}`,
          bookingId: booking.id,
          type: "created",
          actor: "admin",
          actorUserId: owner.id,
          reason: "Creada",
        },
      });
      await source.bookingAccessToken.create({
        data: {
          id: `baccess-${suffix}`,
          bookingId: booking.id,
          tokenHash: secret.bookingAccess,
          expiresAt: new Date("2028-01-01T00:00:00.000Z"),
        },
      });
      await source.guestVerification.create({
        data: {
          id: `gverify-${suffix}`,
          bookingId: booking.id,
          method: "link",
          tokenHash: secret.guestToken,
          codeHash: secret.guestCode,
          expiresAt: new Date("2028-01-01T00:00:00.000Z"),
        },
      });
      await source.notificationMessage.create({
        data: {
          id: `nmsg-${suffix}`,
          bookingId: booking.id,
          kind: "booking_created",
          dedupeKey: `notif-${suffix}`,
          recipient: secret.notificationRecipient,
          subject: "Asunto",
          text: "Contenido con token",
        },
      });
      await source.hold.create({
        data: {
          id: `hold-${suffix}`,
          bookingId: booking.id,
          customerId: customerTarget.id,
          staffId: staff.id,
          kind: "general",
          startsAt,
          endsAt,
          expiresAt: new Date("2027-02-01T09:00:00.000Z"),
          status: "active",
        },
      });

      const sessionStartsAt = new Date("2027-02-02T10:00:00.000Z");
      const sessionEndsAt = new Date("2027-02-02T11:00:00.000Z");
      const groupSession = await source.groupSession.create({
        data: {
          id: `gsession-${suffix}`,
          name: "Sesión grupal",
          serviceId: service.id,
          staffId: staff.id,
          resourceId: exclusiveResource.id,
          startsAt: sessionStartsAt,
          endsAt: sessionEndsAt,
          capacityMax: 5,
          priceCents: 1500,
        },
      });
      const enrollment = await source.groupSessionEnrollment.create({
        data: {
          id: `enroll-${suffix}`,
          sessionId: groupSession.id,
          customerId: customerTarget.id,
          status: "confirmed",
          seatsCount: 1,
          totalPriceCents: 1500,
        },
      });
      await source.groupSessionSeat.create({
        data: {
          id: `seat-${suffix}`,
          sessionId: groupSession.id,
          enrollmentId: enrollment.id,
          seatNumber: 1,
          participantName: "Participante",
          status: "booked",
        },
      });
      const waitlistEntry = await source.waitlistEntry.create({
        data: {
          id: `wait-${suffix}`,
          customerId: customerTarget.id,
          targetType: "service",
          serviceId: service.id,
          staffId: staff.id,
          sessionId: groupSession.id,
          convertedBookingId: booking.id,
          preferredDateFrom: new Date("2027-03-01T00:00:00.000Z"),
          preferredDateTo: new Date("2027-03-15T00:00:00.000Z"),
          status: "converted",
        },
      });
      await source.waitlistOffer.create({
        data: {
          id: `offer-${suffix}`,
          entryId: waitlistEntry.id,
          startsAt: new Date("2027-03-02T10:00:00.000Z"),
          endsAt: new Date("2027-03-02T10:30:00.000Z"),
          staffId: staff.id,
          resourceId: exclusiveResource.id,
          sessionId: groupSession.id,
          expiresAt: new Date("2027-03-01T10:00:00.000Z"),
          status: "accepted",
        },
      });

      await source.notificationTemplate.create({
        data: {
          id: `template-${suffix}`,
          key: `template-${suffix}`,
          locale: "es",
          channel: "email",
          subject: "Asunto",
          bodyText: "Cuerpo",
          updatedByUserId: owner.id,
        },
      });
      await source.notificationTemplateVersion.create({
        data: {
          id: `templatev-${suffix}`,
          templateKey: `template-${suffix}`,
          locale: "es",
          channel: "email",
          version: 1,
          subject: "Asunto",
          bodyText: "Cuerpo",
          createdByUserId: owner.id,
        },
      });
      await source.notificationReminderRule.create({
        data: {
          id: `reminder-${suffix}`,
          scope: "service",
          serviceId: service.id,
          offsetMinutes: 1440,
          enabled: true,
          essential: true,
        },
      });
      await source.notificationPreference.create({
        data: {
          id: `npref-${suffix}`,
          customerId: customerTarget.id,
          category: "service",
          channel: "email",
          enabled: false,
        },
      });
      await source.notificationPreference.create({
        data: {
          id: `npref-user-${suffix}`,
          userId: owner.id,
          category: "marketing",
          channel: "email",
          enabled: false,
        },
      });

      const mediaBytes = Buffer.from(`media-bytes-${suffix}\u0000\u0001`, "utf8");
      const media = await source.mediaAsset.create({
        data: {
          id: `media-${suffix}`,
          filename: `logo-${suffix}.png`,
          mimeType: "image/png",
          size: mediaBytes.length,
          data: mediaBytes,
        },
      });
      await source.retentionPolicy.create({
        data: {
          id: `retention-${suffix}`,
          name: "Retención",
          scope: "audit",
          retentionDays: 90,
          action: "delete",
        },
      });
      await source.retentionRun.create({
        data: {
          id: `run-${suffix}`,
          mode: "dry_run",
          counts: { audit: 0 },
          report: { ok: true },
          actorUserId: owner.id,
        },
      });
      await source.csvExportToken.create({
        data: {
          id: `csvexport-${suffix}`,
          tokenHash: secret.csvToken,
          actorUserId: owner.id,
          expiresAt: new Date("2028-01-01T00:00:00.000Z"),
        },
      });
      await source.csvImportJob.create({
        data: {
          id: `csvjob-${suffix}`,
          actorUserId: owner.id,
          filename: "clientes.csv",
          fileHash: sha256("csv"),
          fileSize: 3,
          rowCount: 0,
        },
      });
      await source.privacyRequest.create({
        data: {
          id: `privacy-${suffix}`,
          customerId: customerTarget.id,
          type: "export",
          status: "pending",
          reason: secret.privacyReason,
        },
      });
      await source.auditEvent.create({
        data: {
          id: `audit-${suffix}`,
          eventType: "test.event",
          entityType: "Test",
          entityId: `secret-${suffix}`,
          actorUserId: owner.id,
          reason: secret.auditReason,
        },
      });
      await source.idempotencyRecord.create({
        data: {
          id: `idem-${suffix}`,
          scope: "test",
          key: secret.idempotency,
          requestHash: "hash",
          resultJson: { secret: secret.idempotency },
        },
      });
      await source.rateLimitEvent.create({
        data: { id: `rate-${suffix}`, key: `rate-${suffix}` },
      });

      const allSecrets = Object.values(secret);
      assert.ok(allSecrets.length > 10);

      // Autorización: sin actor o con rol sin settings.manage falla.
      await assert.rejects(
        () => exportBusinessData({ db: source }),
        (error: unknown) =>
          error instanceof BusinessExportError && error.code === "actor_required",
      );
      await assert.rejects(
        () => exportBusinessData({ actorUserId: restricted.id, db: source }),
        (error: unknown) =>
          typeof error === "object" &&
          error !== null &&
          "name" in error &&
          (error as { name?: string }).name === "PermissionDeniedError",
      );

      // Independiente de licencia/mantenimiento: con variables de licencia
      // caducada/vacía la exportación funciona igual.
      const savedLicenseEnv = {
        LICENSE_EXPIRED: process.env.LICENSE_EXPIRED,
        MAINTENANCE_EXPIRED: process.env.MAINTENANCE_EXPIRED,
        LICENSE_KEY: process.env.LICENSE_KEY,
        BOOKINGCORE_LICENSE_VALID: process.env.BOOKINGCORE_LICENSE_VALID,
      };
      process.env.LICENSE_EXPIRED = "true";
      process.env.MAINTENANCE_EXPIRED = "true";
      process.env.LICENSE_KEY = "";
      process.env.BOOKINGCORE_LICENSE_VALID = "false";
      let exported: Awaited<ReturnType<typeof exportBusinessData>>;
      try {
        exported = await exportBusinessData({
          actorUserId: owner.id,
          db: source,
          now: new Date("2026-12-27T12:00:00.000Z"),
        });
      } finally {
        for (const [key, value] of Object.entries(savedLicenseEnv)) {
          if (value === undefined) delete process.env[key];
          else process.env[key] = value;
        }
      }

      const files = exported.files;
      assert.ok(files instanceof Map);
      const manifest = exported.manifest;
      assert.equal(manifest.formatVersion, 2);
      assert.equal(manifest.manifestVersion, BUSINESS_EXPORT_DEFAULT_VERSION);
      assert.equal(manifest.exportedAt, "2026-12-27T12:00:00.000Z");
      assert.equal(manifest.source.app, "booking-core");
      assert.equal(manifest.source.templateSlug, "centro-estetica");
      assert.equal(Object.keys(manifest.entities).length, BUSINESS_EXPORT_ENTITIES.length);
      assert.ok(manifest.excludedEntities.includes("Session"));
      assert.ok(manifest.excludedEntities.includes("AuditEvent"));
      assert.ok(manifest.excludedEntities.includes("Hold"));
      assert.ok(!manifest.entities.StaffServiceLegacyLink);
      assert.ok(!("AuditEvent" in manifest.entities));
      assert.ok(!files.has("entities/Session.ndjson"));
      assert.ok(!files.has("entities/User.ndjson"));
      assert.equal(exported.manifestChecksum, sha256(files.get("manifest.json")!));
      assert.ok(exported.auditEventId);

      // Checksums/conteos declarados coinciden con los ficheros reales.
      for (const [name, entry] of Object.entries(manifest.entities)) {
        const content = files.get(entry.file);
        assert.ok(content, `Falta ${entry.file}`);
        assert.equal(sha256(content), entry.checksum, `Checksum de ${name}`);
        const lineCount: number =
          content.length === 0
            ? 0
            : content.toString("utf8").slice(0, -1).split("\n").length;
        assert.equal(lineCount, entry.count, `Count de ${name}`);
      }
      assert.equal(manifest.media.count, 1);
      assert.equal(manifest.media.items[0].id, media.id);
      assert.equal(manifest.media.items[0].size, mediaBytes.length);
      assert.equal(manifest.media.items[0].checksum, sha256(mediaBytes));
      assert.equal(manifest.media.totalBytes, mediaBytes.length);
      assert.deepEqual(files.get(manifest.media.items[0].file), mediaBytes);

      // Secretos/tokens/campos prohibidos nunca aparecen en el paquete.
      for (const [path, content] of files) {
        const text = content.toString("utf8");
        for (const value of allSecrets) {
          assert.ok(
            !text.includes(value),
            `El fichero ${path} no debe contener el secreto ${value.slice(0, 12)}…`,
          );
        }
      }
      const customerText = files.get("entities/Customer.ndjson")!.toString("utf8");
      assert.ok(!customerText.includes('"userId"'));
      assert.ok(!customerText.includes('"onlineBookingBlockedById"'));
      assert.ok(!customerText.includes('"phone"'));
      assert.ok(!customerText.includes('"email"'));
      const staffText = files.get("entities/Staff.ndjson")!.toString("utf8");
      assert.ok(!staffText.includes('"userId"'));
      const bookingText = files.get("entities/Booking.ndjson")!.toString("utf8");
      assert.ok(!bookingText.includes('"createdByUserId"'));
      const beneficiaryText = files.get(
        "entities/BookingBeneficiary.ndjson",
      )!.toString("utf8");
      assert.ok(!beneficiaryText.includes('"accessTokenHash"'));
      const bookingEventText = files.get(
        "entities/BookingEvent.ndjson",
      )!.toString("utf8");
      assert.ok(!bookingEventText.includes('"actorUserId"'));
      const mediaEntityText = files.get("entities/MediaAsset.ndjson")!.toString("utf8");
      assert.ok(!mediaEntityText.includes('"data"'));
      const preferenceText = files.get(
        "entities/NotificationPreference.ndjson",
      )!.toString("utf8");
      assert.equal(preferenceText.trim().split("\n").length, 1);
      assert.ok(!preferenceText.includes('"userId"'));

      // Auditoría de exportación sin PII/secretos y con counts/checksum.
      const exportAudit = await source.auditEvent.findUniqueOrThrow({
        where: { id: exported.auditEventId },
      });
      assert.equal(exportAudit.eventType, "business.exported");
      assert.equal(exportAudit.actorUserId, owner.id);
      const exportAuditText = JSON.stringify(exportAudit);
      for (const value of allSecrets) {
        assert.ok(!exportAuditText.includes(value));
      }
      assert.ok(exportAuditText.includes('"manifestVersion"'));
      assert.ok(exportAuditText.includes('"mediaCount"'));
      assert.ok(exportAuditText.includes('"entityCounts"'));

      // Dry-run sobre base destino vacía: valida sin escribir ni auditar.
      const drySummary = await importBusinessData({
        reader: new MemoryBusinessImportReader(files),
        system: true,
        dryRun: true,
        db: target,
      });
      assert.equal(drySummary.ok, true);
      assert.equal(drySummary.dryRun, true);
      assert.equal(drySummary.auditEventId, null);
      assert.equal(drySummary.mediaCount, 1);
      assert.equal(drySummary.manifestChecksum, exported.manifestChecksum);
      assert.equal(await tableCount(target, "BusinessSettings"), 0);
      assert.equal(await tableCount(target, "Booking"), 0);
      assert.equal(await tableCount(target, "AuditEvent"), 0);

      // Importación real a base vacía.
      const importSummary = await importBusinessData({
        reader: new MemoryBusinessImportReader(files),
        system: true,
        db: target,
      });
      assert.equal(importSummary.ok, true);
      assert.equal(importSummary.dryRun, false);
      assert.equal(importSummary.replaced, false);
      assert.ok(importSummary.auditEventId);
      assert.equal(importSummary.manifestChecksum, exported.manifestChecksum);
      assert.deepEqual(importSummary.entityCounts, exported.entityCounts);

      for (const [name, entry] of Object.entries(manifest.entities)) {
        const definition = BUSINESS_EXPORT_ENTITIES.find((item) => item.name === name);
        assert.ok(definition);
        assert.equal(
          await tableCount(target, definition.table),
          entry.count,
          `Conteo importado de ${name}`,
        );
      }

      const targetExport = await exportBusinessData({ system: true, db: target });
      for (const [name, entry] of Object.entries(manifest.entities)) {
        assert.equal(
          targetExport.manifest.entities[name].count,
          entry.count,
          `Re-export count ${name}`,
        );
        assert.equal(
          targetExport.manifest.entities[name].checksum,
          entry.checksum,
          `Re-export checksum ${name}`,
        );
      }
      assert.equal(targetExport.manifest.media.items[0].checksum, sha256(mediaBytes));

      // Relaciones, IDs originales, campos de usuario nulos, media y fechas.
      const importedSettings = await target.businessSettings.findUniqueOrThrow({
        where: { id: 1 },
      });
      assert.equal(importedSettings.name, `Negocio Portable ${suffix}`);
      assert.equal(importedSettings.templateSlug, "centro-estetica");

      const importedCustomer = await target.customer.findUniqueOrThrow({
        where: { id: customerTarget.id },
      });
      assert.equal(importedCustomer.userId, null);
      assert.equal(importedCustomer.onlineBookingBlockedById, null);
      const importedMerged = await target.customer.findUniqueOrThrow({
        where: { id: mergedCustomer.id },
      });
      assert.equal(importedMerged.mergedIntoId, customerTarget.id);
      const importedContacts = await target.customerContact.findMany({
        where: { customerId: customerTarget.id },
        orderBy: { id: "asc" },
      });
      assert.equal(importedContacts.length, 3);
      assert.ok(
        importedContacts.some((contact) => contact.id === sourceContacts[0].id),
        "Los IDs originales de contactos deben conservarse.",
      );
      const importedStaff = await target.staff.findUniqueOrThrow({
        where: { id: staff.id },
      });
      assert.equal(importedStaff.userId, null);

      const importedBooking = await target.booking.findUniqueOrThrow({
        where: { id: booking.id },
        include: {
          items: true,
          events: true,
          allocations: true,
          envelope: true,
          gaps: true,
          beneficiary: true,
          resourceExclusiveAllocations: true,
          resourceSharedUsages: true,
        },
      });
      assert.equal(importedBooking.createdByUserId, null);
      assert.equal(importedBooking.seriesId, series.id);
      assert.equal(importedBooking.items.length, 1);
      assert.equal(importedBooking.events.length, 1);
      assert.equal(importedBooking.events[0].actorUserId, null);
      assert.equal(importedBooking.allocations.length, 1);
      assert.ok(importedBooking.envelope);
      assert.equal(importedBooking.gaps.length, 1);
      assert.ok(importedBooking.beneficiary);
      assert.equal(importedBooking.beneficiary.accessTokenHash, null);
      assert.equal(importedBooking.resourceExclusiveAllocations.length, 1);
      assert.equal(importedBooking.resourceSharedUsages.length, 1);

      const importedBlockEvent = await target.customerBlockEvent.findUniqueOrThrow({
        where: { id: `cblock-${suffix}` },
      });
      assert.equal(importedBlockEvent.actorUserId, null);
      const importedException = await target.scheduleException.findUniqueOrThrow({
        where: { id: `sexc-${suffix}` },
      });
      assert.equal(importedException.authorizedByUserId, null);
      const importedTemplate = await target.notificationTemplate.findUniqueOrThrow({
        where: { id: `template-${suffix}` },
      });
      assert.equal(importedTemplate.updatedByUserId, null);
      const importedTemplateVersion =
        await target.notificationTemplateVersion.findUniqueOrThrow({
          where: { id: `templatev-${suffix}` },
        });
      assert.equal(importedTemplateVersion.createdByUserId, null);

      const importedSeries = await target.series.findUniqueOrThrow({
        where: { id: series.id },
      });
      assert.equal(importedSeries.startDate.toISOString().slice(0, 10), "2027-02-01");
      assert.equal(importedSeries.endDate?.toISOString().slice(0, 10), "2027-04-01");

      const importedEnrollment = await target.groupSessionEnrollment.findUniqueOrThrow({
        where: { id: enrollment.id },
      });
      assert.equal(importedEnrollment.sessionId, groupSession.id);
      const importedSeat = await target.groupSessionSeat.findUniqueOrThrow({
        where: { id: `seat-${suffix}` },
      });
      assert.equal(importedSeat.enrollmentId, enrollment.id);
      const importedOffer = await target.waitlistOffer.findUniqueOrThrow({
        where: { id: `offer-${suffix}` },
      });
      assert.equal(importedOffer.sessionId, groupSession.id);
      assert.equal(await tableCount(target, "StaffService"), 1);
      assert.equal(await tableCount(target, "StaffServiceVariant"), 1);
      const importedStaffService = await target.staffService.findUniqueOrThrow({
        where: { id: staffService.id },
      });
      assert.equal(importedStaffService.staffId, staff.id);
      assert.equal(importedStaffService.serviceId, service.id);

      const importedMedia = await target.mediaAsset.findUniqueOrThrow({
        where: { id: media.id },
      });
      assert.deepEqual(Buffer.from(importedMedia.data), mediaBytes);
      assert.equal(importedMedia.filename, media.filename);
      assert.equal(importedMedia.mimeType, media.mimeType);

      // Entidades excluidas no se recrean en destino (salvo auditing propio).
      for (const table of [
        "User",
        "Session",
        "Account",
        "Verification",
        "twoFactor",
        "RecoveryCode",
        "passkey",
        "BookingAccessToken",
        "GuestVerification",
        "CustomerIdentityVerification",
        "CustomerContactVerification",
        "CustomerAccountLink",
        "CustomerMerge",
        "CsvExportToken",
        "CsvImportJob",
        "NotificationMessage",
        "PrivacyRequest",
        "InternalNotification",
        "RetentionRun",
        "RateLimitEvent",
        "IdempotencyRecord",
        "Hold",
      ]) {
        assert.equal(await tableCount(target, table), 0, `${table} debe quedar vacía`);
      }

      const importAudit = await target.auditEvent.findMany({
        where: { eventType: "business.imported" },
      });
      assert.equal(importAudit.length, 1);
      const importAuditText = JSON.stringify(importAudit[0]);
      for (const value of allSecrets) {
        assert.ok(!importAuditText.includes(value));
      }
      assert.ok(importAuditText.includes('"manifestVersion"'));
      assert.ok(importAuditText.includes('"entityCounts"'));
      assert.ok(importAuditText.includes('"mediaCount"'));

      // Base no vacía sin replace y replace sin confirmar.
      await assert.rejects(
        () =>
          importBusinessData({
            reader: new MemoryBusinessImportReader(files),
            system: true,
            db: target,
          }),
        (error: unknown) => assertImportCode(error, "target_not_empty"),
      );
      await assert.rejects(
        () =>
          importBusinessData({
            reader: new MemoryBusinessImportReader(files),
            system: true,
            replace: true,
            db: target,
          }),
        (error: unknown) => assertImportCode(error, "confirmation_required"),
      );

      // Manifest manipulado: versión, checksum y campo prohibido.
      const badVersion = cloneFiles(files);
      const badVersionManifest = readManifestObject(badVersion);
      badVersionManifest.formatVersion = 1;
      writeManifestObject(badVersion, badVersionManifest);
      await assert.rejects(
        () =>
          importBusinessData({
            reader: new MemoryBusinessImportReader(badVersion),
            system: true,
            dryRun: true,
            replace: true,
            db: target,
          }),
        (error: unknown) => assertImportCode(error, "unsupported_version"),
      );

      const badChecksum = cloneFiles(files);
      badChecksum.set(
        "entities/Service.ndjson",
        Buffer.from(`${badChecksum.get("entities/Service.ndjson")!.toString("utf8")}\n`),
      );
      await assert.rejects(
        () =>
          importBusinessData({
            reader: new MemoryBusinessImportReader(badChecksum),
            system: true,
            dryRun: true,
            replace: true,
            db: target,
          }),
        (error: unknown) => assertImportCode(error, "checksum_mismatch"),
      );

      const forbiddenFieldPackage = cloneFiles(files);
      mutateEntityLines(forbiddenFieldPackage, "Customer", (records) => {
        assert.ok(records.length > 0);
        return [{ ...records[0], password: "leak" }, ...records.slice(1)];
      });
      await assert.rejects(
        () =>
          importBusinessData({
            reader: new MemoryBusinessImportReader(forbiddenFieldPackage),
            system: true,
            dryRun: true,
            replace: true,
            db: target,
          }),
        (error: unknown) => assertImportCode(error, "forbidden_field"),
      );

      // Validación semántica v2: el import rechaza un paquete incoherente
      // antes de escribir en la base de datos.
      const semanticalPriceMismatch = cloneFiles(files);
      mutateEntityLines(semanticalPriceMismatch, "BookingItem", (records) => {
        assert.ok(records.length > 0);
        return records.map((record) => ({ ...record, priceCents: 999 }));
      });
      await assert.rejects(
        () =>
          importBusinessData({
            reader: new MemoryBusinessImportReader(semanticalPriceMismatch),
            system: true,
            dryRun: true,
            replace: true,
            db: target,
          }),
        (error: unknown) => assertImportCode(error, "invalid_semantics"),
      );

      const semanticMissingEnvelope = cloneFiles(files);
      mutateEntityLines(semanticMissingEnvelope, "BookingEnvelope", () => []);
      await assert.rejects(
        () =>
          importBusinessData({
            reader: new MemoryBusinessImportReader(semanticMissingEnvelope),
            system: true,
            dryRun: true,
            replace: true,
            db: target,
          }),
        (error: unknown) => assertImportCode(error, "invalid_semantics"),
      );

      // Paquete legacy v1 con StaffServiceLegacyLink rechazado explícitamente.
      const legacyV1Package = cloneFiles(files);
      const legacyManifest = readManifestObject(legacyV1Package);
      legacyManifest.formatVersion = 1;
      writeManifestObject(legacyV1Package, legacyManifest);
      await assert.rejects(
        () =>
          importBusinessData({
            reader: new MemoryBusinessImportReader(legacyV1Package),
            system: true,
            dryRun: true,
            replace: true,
            db: target,
          }),
        (error: unknown) => assertImportCode(error, "unsupported_version"),
      );

      // Rollback transaccional: duplicar el slug único de un Service
      // (pasa la validación de forma/referencias/semántica, falla al insertar
      // en BD por la restricción única de slug y revierte toda la transacción).
      const duplicateServicePackage = cloneFiles(files);
      mutateEntityLines(duplicateServicePackage, "Service", (records) => {
        assert.ok(records.length > 0);
        const duplicate = {
          ...records[0],
          id: `${String(records[0].id)}-dup`,
        };
        return [...records, duplicate];
      });
      const auditBeforeRollback = await tableCount(target, "AuditEvent");
      await assert.rejects(
        () =>
          importBusinessData({
            reader: new MemoryBusinessImportReader(duplicateServicePackage),
            system: true,
            replace: true,
            confirmed: true,
            db: target,
          }),
      );
      assert.equal(await tableCount(target, "Booking"), 1, "Rollback conserva Booking");
      assert.equal(await tableCount(target, "Service"), 1, "Rollback conserva Service");
      assert.equal(
        await tableCount(target, "AuditEvent"),
        auditBeforeRollback,
        "Rollback no deja auditoría de importación",
      );
      const stillSettings = await target.businessSettings.findUniqueOrThrow({
        where: { id: 1 },
      });
      assert.equal(stillSettings.name, `Negocio Portable ${suffix}`);

      // CLI: export a directorio, dry-run, confirmación obligatoria y replace.
      const exportDir = join(tempDir, "export");
      const cliEnv = {
        ...process.env,
        DATABASE_URL: SOURCE_URL,
        DIRECT_URL: SOURCE_URL,
        OPS_CONFIRM: "",
      };
      const cliExport = spawnSync(
        "pnpm",
        ["exec", "tsx", "scripts/export-business.ts", "--out", exportDir],
        { cwd: process.cwd(), env: cliEnv, encoding: "utf8" },
      );
      assert.equal(
        cliExport.status,
        0,
        `CLI export falló: ${cliExport.stderr || cliExport.stdout}`,
      );
      const cliExportJson = JSON.parse(cliExport.stdout) as {
        ok: boolean;
        manifestChecksum: string;
        mediaCount: number;
      };
      assert.equal(cliExportJson.ok, true);
      assert.equal(cliExportJson.mediaCount, 1);
      const exportedManifestOnDisk = JSON.parse(
        await readFile(join(exportDir, "manifest.json"), "utf8"),
      ) as { formatVersion: number };
      assert.equal(exportedManifestOnDisk.formatVersion, 2);

      const targetEnv = {
        ...process.env,
        DATABASE_URL: TARGET_URL,
        DIRECT_URL: TARGET_URL,
        OPS_CONFIRM: "",
      };
      const cliDryRun = spawnSync(
        "pnpm",
        [
          "exec",
          "tsx",
          "scripts/import-business.ts",
          "--in",
          exportDir,
          "--dry-run",
          "--replace",
        ],
        { cwd: process.cwd(), env: { ...targetEnv }, encoding: "utf8" },
      );
      assert.equal(
        cliDryRun.status,
        0,
        `CLI dry-run falló: ${cliDryRun.stderr || cliDryRun.stdout}`,
      );
      const cliDryRunJson = JSON.parse(cliDryRun.stdout) as {
        ok: boolean;
        dryRun: boolean;
        replaced: boolean;
      };
      assert.equal(cliDryRunJson.ok, true);
      assert.equal(cliDryRunJson.dryRun, true);
      assert.equal(cliDryRunJson.replaced, false);

      const cliNoConfirm = spawnSync(
        "pnpm",
        [
          "exec",
          "tsx",
          "scripts/import-business.ts",
          "--in",
          exportDir,
          "--replace",
        ],
        { cwd: process.cwd(), env: { ...targetEnv }, encoding: "utf8" },
      );
      assert.notEqual(cliNoConfirm.status, 0);
      assert.match(cliNoConfirm.stderr + cliNoConfirm.stdout, /--yes|OPS_CONFIRM|Confirma/i);

      const cliReplace = spawnSync(
        "pnpm",
        [
          "exec",
          "tsx",
          "scripts/import-business.ts",
          "--in",
          exportDir,
          "--replace",
          "--yes",
        ],
        { cwd: process.cwd(), env: { ...targetEnv }, encoding: "utf8" },
      );
      assert.equal(
        cliReplace.status,
        0,
        `CLI import falló: ${cliReplace.stderr || cliReplace.stdout}`,
      );
      const cliReplaceJson = JSON.parse(cliReplace.stdout) as {
        ok: boolean;
        dryRun: boolean;
        replaced: boolean;
        mediaCount: number;
      };
      assert.equal(cliReplaceJson.ok, true);
      assert.equal(cliReplaceJson.dryRun, false);
      assert.equal(cliReplaceJson.replaced, true);
      assert.equal(cliReplaceJson.mediaCount, 1);
      assert.equal(await tableCount(target, "Booking"), 1);
      assert.equal(await tableCount(target, "Customer"), 3);
    } finally {
      await source.$disconnect();
      await target.$disconnect();
      await rm(tempDir, { recursive: true, force: true });
    }
  },
);

test("BC-DIST-01: helpers de columnas cubren todas las entidades incluidas", () => {
  for (const definition of BUSINESS_EXPORT_ENTITIES) {
    const columns = getBusinessEntityColumns(definition);
    assert.ok(columns.length > 0, `${definition.name} debe tener columnas`);
    assert.ok(
      columns.every((column) => !column.includes('"')),
      `${definition.name} no debe tener comillas en columnas`,
    );
  }
});
