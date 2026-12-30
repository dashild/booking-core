/**
 * Verificación/reaplicación operativa de anonimizaciones tras un restore.
 *
 * - `--dry-run` (o sin flags): solo lectura. Recorre `AnonymizationRecord` y
 *   comprueba si los clientes anonimizados tienen PII residual restaurada.
 *   No modifica la base y devuelve código 1 si queda algún residual.
 * - `--apply`: ejecuta `reapplyPrivacyAnonymizations()` (que procesa cada
 *   cliente en su propia transacción con `FOR UPDATE`, actualiza `reappliedAt`
 *   y escribe auditoría `privacy.anonymized`), escribe un evento operativo
 *   `privacy.retention_run` sin PII y vuelve a verificar.
 *
 * IMPORTANTE: `reapplyPrivacyAnonymizations` no admite `dryRun` en el dominio.
 * El modo de verificación usa una comprobación local equivalente a
 * `customerHasResidualPii` (función privada del dominio) para no acoplar este
 * script a cambios de dominio. `--apply` siempre delega en la función canónica.
 *
 * No imprime PII, IDs de cliente, tokens ni URLs de conexión: solo contadores.
 */
import { randomUUID } from "node:crypto";

import { Prisma, type PrismaClient } from "@prisma/client";
import { config } from "dotenv";

import {
  AUDIT_EVENT_TYPES,
  systemAuditActor,
  writeAuditEvent,
} from "../src/domain/audit";
import { normalizePhone } from "../src/domain/phone";
import { reapplyPrivacyAnonymizations } from "../src/domain/privacy";
import { prisma } from "../src/lib/prisma";
import {
  PrivacyRestoreArgError,
  PRIVACY_RESTORE_USAGE,
  buildApplyReport,
  buildVerifyReport,
  exitCodeForReport,
  parsePrivacyRestoreArgs,
  renderPrivacyRestoreReport,
  type PrivacyRestoreLedgerSummary,
  type PrivacyRestoreReport,
} from "./lib/privacy-restore";

config({ path: ".env.development.local", quiet: true });

type DbClient = Prisma.TransactionClient | PrismaClient;

const ANONYMIZED_TEXT = "[redactado]";
const ANONYMIZED_CUSTOMER_FIRST_NAME = "Cliente";
const ANONYMIZED_CUSTOMER_LAST_NAME = "Anonimizado";
const ANONYMIZED_BENEFICIARY_FIRST_NAME = "Beneficiario";
const ANONYMIZED_ACCOUNT_NAME = "Cuenta anonimizada";

function anonymizedContactValue(contactId: string): string {
  return `redacted:${contactId}`;
}

function anonymizedUserEmail(userId: string): string {
  return `anon-${userId}@anonimizado.invalid`;
}

function isNonEmptyObject(value: unknown): boolean {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value as Record<string, unknown>).length > 0
  );
}

// ---------------------------------------------------------------------------
// Espejo local de las comprobaciones de residuos de `src/domain/privacy.ts`
// ---------------------------------------------------------------------------

const CSV_IMPORT_METRIC_KEYS = new Set<string>([
  "total",
  "imported",
  "valid",
  "error",
  "duplicate",
  "duplicateInFile",
  "duplicateExisting",
  "skipped",
]);

const CSV_IMPORT_STATUS_KEYS = new Set<string>([
  "valid",
  "error",
  "duplicate",
  "imported",
  "skipped",
  "pending",
  "failed",
  "cancelled",
]);

function asPlainObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function csvImportSummaryHasResidualPii(value: unknown): boolean {
  const raw = asPlainObject(value);
  if (!raw) return true;
  for (const [key, entry] of Object.entries(raw)) {
    if (key === "statusCounts") {
      const statusCounts = asPlainObject(entry);
      if (!statusCounts) return true;
      for (const [statusKey, count] of Object.entries(statusCounts)) {
        if (
          !CSV_IMPORT_STATUS_KEYS.has(statusKey) ||
          typeof count !== "number" ||
          !Number.isFinite(count)
        ) {
          return true;
        }
      }
      continue;
    }
    if (!CSV_IMPORT_METRIC_KEYS.has(key)) return true;
    if (typeof entry !== "number" || !Number.isFinite(entry)) return true;
  }
  return false;
}

const CUSTOMER_CSV_EXPORT_EXPLICIT_KEYS = new Set<string>([
  "customerid",
  "customerids",
  "customer",
  "customers",
  "clientid",
  "clientids",
  "client",
  "clients",
  "email",
  "emails",
  "phone",
  "phones",
  "all",
  "includeall",
  "allcustomers",
]);

function filterStringList(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (typeof value === "number" || typeof value === "boolean") {
    return [String(value)];
  }
  if (Array.isArray(value)) return value.flatMap(filterStringList);
  return [];
}

function isCsvAllFilterValue(value: unknown): boolean {
  if (value === true) return true;
  if (typeof value === "number") return value === 1;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    return (
      normalized === "all" ||
      normalized === "*" ||
      normalized === "todos" ||
      normalized === "todas" ||
      normalized === "true" ||
      normalized === "1"
    );
  }
  return false;
}

interface CustomerCsvFilterIdentity {
  customerId: string;
  userId: string | null;
  emails: readonly string[];
  phones: readonly string[];
}

function evaluateCustomerCsvExportFilters(
  filters: unknown,
  identity: CustomerCsvFilterIdentity,
): {
  referencesCustomer: boolean;
  allCustomers: boolean;
  explicitConstraint: boolean;
  broad: boolean;
} {
  const emailSet = new Set(
    identity.emails.map((email) => email.trim().toLowerCase()).filter(Boolean),
  );
  const phoneSet = new Set<string>();
  for (const phone of identity.phones) {
    const raw = phone.trim();
    if (!raw) continue;
    phoneSet.add(raw);
    const normalized = normalizePhone(raw);
    if (normalized) phoneSet.add(normalized);
  }
  let referencesCustomer = false;
  let allCustomers = false;
  let explicitConstraint = false;

  const matchesEmail = (value: string): boolean => {
    const lower = value.trim().toLowerCase();
    if (!lower) return false;
    if (isCsvAllFilterValue(value)) return true;
    for (const email of emailSet) {
      if (lower === email || lower.includes(email)) return true;
    }
    return false;
  };

  const matchesPhone = (value: string): boolean => {
    const raw = value.trim();
    if (!raw) return false;
    if (isCsvAllFilterValue(value)) return true;
    const normalized = normalizePhone(raw) ?? raw;
    for (const phone of phoneSet) {
      if (
        raw === phone ||
        normalized === phone ||
        raw.includes(phone) ||
        (normalized.length >= 6 && phone.includes(normalized))
      ) {
        return true;
      }
    }
    return false;
  };

  const matchesCustomerId = (value: string): boolean => {
    const trimmed = value.trim();
    if (!trimmed) return false;
    if (isCsvAllFilterValue(trimmed)) return true;
    return (
      trimmed === identity.customerId ||
      trimmed.includes(identity.customerId)
    );
  };

  const visit = (value: unknown, key: string | null): void => {
    if (value === null || value === undefined) return;
    if (key) {
      const compact = key.trim().toLowerCase().replace(/[_\-\s]/g, "");
      if (CUSTOMER_CSV_EXPORT_EXPLICIT_KEYS.has(compact)) {
        explicitConstraint = true;
      }
      if (
        compact === "all" ||
        compact === "includeall" ||
        compact === "allcustomers"
      ) {
        if (isCsvAllFilterValue(value)) {
          allCustomers = true;
          referencesCustomer = true;
        }
      }
      if (
        compact === "customerid" ||
        compact === "customerids" ||
        compact === "customer" ||
        compact === "customers" ||
        compact === "clientid" ||
        compact === "clientids"
      ) {
        for (const item of filterStringList(value)) {
          if (isCsvAllFilterValue(item)) {
            allCustomers = true;
            referencesCustomer = true;
          } else if (matchesCustomerId(item)) {
            referencesCustomer = true;
          }
        }
      }
      if (compact === "email" || compact === "emails") {
        for (const item of filterStringList(value)) {
          if (isCsvAllFilterValue(item)) {
            allCustomers = true;
            referencesCustomer = true;
          } else if (emailSet.size > 0 && matchesEmail(item)) {
            referencesCustomer = true;
          }
        }
      }
      if (compact === "phone" || compact === "phones") {
        for (const item of filterStringList(value)) {
          if (isCsvAllFilterValue(item)) {
            allCustomers = true;
            referencesCustomer = true;
          } else if (phoneSet.size > 0 && matchesPhone(item)) {
            referencesCustomer = true;
          }
        }
      }
    }
    if (typeof value === "string") {
      if (value.includes(identity.customerId)) referencesCustomer = true;
      if (emailSet.size > 0 && matchesEmail(value)) referencesCustomer = true;
      if (phoneSet.size > 0 && matchesPhone(value)) referencesCustomer = true;
    } else if (Array.isArray(value)) {
      for (const item of value) visit(item, key);
    } else if (typeof value === "object") {
      for (const [childKey, childValue] of Object.entries(
        value as Record<string, unknown>,
      )) {
        visit(childValue, childKey);
      }
    }
  };

  if (filters && typeof filters === "object" && !Array.isArray(filters)) {
    for (const [key, value] of Object.entries(
      filters as Record<string, unknown>,
    )) {
      visit(value, key);
    }
  }
  return {
    referencesCustomer,
    allCustomers,
    explicitConstraint,
    broad: !explicitConstraint && !referencesCustomer,
  };
}

async function hasActiveCustomerCsvExportTokenForCustomer(
  db: DbClient,
  identity: CustomerCsvFilterIdentity,
): Promise<boolean> {
  const tokens = await db.csvExportToken.findMany({
    where: {
      kind: "customer",
      revokedAt: null,
      consumedAt: null,
    },
    select: { id: true, actorUserId: true, filters: true },
  });
  const matched = new Set<string>();
  const actorsReferencingCustomer = new Set<string>();
  for (const token of tokens) {
    const evaluation = evaluateCustomerCsvExportFilters(
      token.filters,
      identity,
    );
    const actorOfCustomer = Boolean(
      identity.userId && token.actorUserId === identity.userId,
    );
    if (evaluation.referencesCustomer || evaluation.allCustomers) {
      actorsReferencingCustomer.add(token.actorUserId);
    }
    if (
      actorOfCustomer ||
      evaluation.referencesCustomer ||
      evaluation.allCustomers ||
      evaluation.broad
    ) {
      matched.add(token.id);
    }
  }
  for (const token of tokens) {
    if (
      !matched.has(token.id) &&
      actorsReferencingCustomer.has(token.actorUserId)
    ) {
      matched.add(token.id);
    }
  }
  return matched.size > 0;
}

async function hasActivePrivacyExportTokenForCustomer(
  db: DbClient,
  input: { customerId: string; userId: string | null },
): Promise<boolean> {
  const rows = await db.csvExportToken.findMany({
    where: {
      kind: "privacy_export",
      revokedAt: null,
      consumedAt: null,
    },
    select: { filters: true, actorUserId: true },
  });
  return rows.some((row) => {
    if (input.userId && row.actorUserId === input.userId) return true;
    const filters =
      row.filters && typeof row.filters === "object" && !Array.isArray(row.filters)
        ? (row.filters as Record<string, unknown>)
        : {};
    return filters.customerId === input.customerId;
  });
}

async function hasResidualIdempotencyForCustomer(
  db: DbClient,
  input: {
    customerId: string;
    userId: string | null;
    bookingIds: readonly string[];
    seriesIds: readonly string[];
  },
): Promise<boolean> {
  const patterns = [input.customerId, ...input.bookingIds, ...input.seriesIds]
    .filter(Boolean)
    .map((id) => `%${id}%`);
  const conditions: Prisma.Sql[] = [];
  if (input.userId) {
    conditions.push(Prisma.sql`"actorKey" = ${input.userId}`);
  }
  for (const pattern of patterns) {
    conditions.push(
      Prisma.sql`("resultJson" IS NOT NULL AND "resultJson"::text LIKE ${pattern})`,
    );
  }
  if (conditions.length === 0) return false;
  const rows = await db.$queryRaw<Array<{ requestHash: string }>>(
    Prisma.sql`
      SELECT "requestHash" FROM "IdempotencyRecord"
      WHERE ${Prisma.join(conditions, " OR ")}
    `,
  );
  return rows.some((row) => row.requestHash !== ANONYMIZED_TEXT);
}

async function hasResidualCsvArtifactsForCustomer(
  db: DbClient,
  identity: CustomerCsvFilterIdentity,
): Promise<string | null> {
  const linkedWhere: Prisma.CsvImportJobWhereInput = {
    OR: [
      ...(identity.userId ? [{ actorUserId: identity.userId }] : []),
      { rows: { some: { customerId: identity.customerId } } },
    ],
  };
  const previewCount = await db.csvImportJob.count({
    where: { AND: [linkedWhere, { status: "preview" }] },
  });
  if (previewCount > 0) return "CsvImportJob";

  const jobs = await db.csvImportJob.findMany({
    where: linkedWhere,
    select: { id: true, filename: true, summary: true },
  });
  if (
    jobs.some(
      (job) =>
        job.filename !== "import.csv" ||
        csvImportSummaryHasResidualPii(job.summary),
    )
  ) {
    return "CsvImportJob";
  }

  const jobIds = jobs.map((job) => job.id);
  const dirtyRows = await db.csvImportRow.count({
    where: {
      AND: [
        {
          OR: [
            { customerId: identity.customerId },
            { duplicateOfCustomerId: identity.customerId },
            ...(jobIds.length > 0 ? [{ jobId: { in: jobIds } }] : []),
          ],
        },
        { errorMessage: { not: null } },
      ],
    },
  });
  if (dirtyRows > 0) return "CsvImportRow";

  if (await hasActiveCustomerCsvExportTokenForCustomer(db, identity)) {
    return "CsvExportToken";
  }
  return null;
}

interface CustomerResidualInspection {
  missing: boolean;
  category: string | null;
}

function storedAnonymizedUserId(scope: unknown): string | null {
  if (!scope || typeof scope !== "object" || Array.isArray(scope)) return null;
  const value = (scope as Record<string, unknown>).userId;
  return typeof value === "string" && value.length > 0 ? value : null;
}

async function inspectCustomerResiduals(
  db: DbClient,
  customerId: string,
  storedUserId: string | null = null,
): Promise<CustomerResidualInspection> {
  const customer = await db.customer.findUnique({
    where: { id: customerId },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      internalNotes: true,
      active: true,
      onlineBookingBlocked: true,
      onlineBookingBlockedUntil: true,
      onlineBookingBlockReason: true,
      onlineBookingBlockedAt: true,
      onlineBookingBlockedById: true,
      locale: true,
      userId: true,
      identityStatus: true,
    },
  });
  if (!customer) return { missing: true, category: null };
  const userId = customer.userId ?? storedUserId;

  if (
    customer.firstName !== ANONYMIZED_CUSTOMER_FIRST_NAME ||
    customer.lastName !== ANONYMIZED_CUSTOMER_LAST_NAME ||
    customer.internalNotes !== null ||
    customer.active !== false ||
    customer.onlineBookingBlocked !== false ||
    customer.onlineBookingBlockedUntil !== null ||
    customer.onlineBookingBlockReason !== null ||
    customer.onlineBookingBlockedAt !== null ||
    customer.onlineBookingBlockedById !== null ||
    customer.locale !== null ||
    customer.userId !== null ||
    customer.identityStatus !== "unverified"
  ) {
    return { missing: false, category: "Customer" };
  }

  const contacts = await db.customerContact.findMany({
    where: { customerId },
    select: {
      id: true,
      type: true,
      value: true,
      verifiedAt: true,
      verificationSource: true,
    },
  });
  if (
    contacts.some(
      (contact) =>
        contact.verifiedAt !== null ||
        contact.verificationSource !== null ||
        contact.value !== anonymizedContactValue(contact.id),
    )
  ) {
    return { missing: false, category: "CustomerContact" };
  }
  if (
    contacts.length > 0 &&
    (await db.customerContactVerification.count({
      where: { contactId: { in: contacts.map((contact) => contact.id) } },
    })) > 0
  ) {
    return { missing: false, category: "CustomerContactVerification" };
  }

  const customValues = await db.customerCustomFieldValue.findMany({
    where: { customerId },
    select: { value: true },
  });
  if (
    customValues.some(
      (row) => JSON.stringify(row.value) !== JSON.stringify(ANONYMIZED_TEXT),
    )
  ) {
    return { missing: false, category: "CustomerCustomFieldValue" };
  }

  const consents = await db.customerConsent.findMany({
    where: { customerId },
    select: { evidence: true },
  });
  if (consents.some((row) => isNonEmptyObject(row.evidence))) {
    return { missing: false, category: "CustomerConsent" };
  }

  if (
    (await db.customerPreference.count({
      where: { customerId, locale: { not: null } },
    })) > 0
  ) {
    return { missing: false, category: "CustomerPreference" };
  }

  if (
    (await db.customerBlockEvent.count({
      where: { customerId, reason: { not: null } },
    })) > 0
  ) {
    return { missing: false, category: "CustomerBlockEvent" };
  }

  const identityWhere: Prisma.CustomerIdentityVerificationWhereInput = {
    OR: [{ customerId }, ...(userId ? [{ userId }] : [])],
  };
  if (
    (await db.customerIdentityVerification.count({
      where: {
        AND: [
          identityWhere,
          {
            OR: [
              { evidence: { not: null } },
              { codeHash: { not: null } },
              { tokenHash: { not: null } },
              { reviewNote: { not: null } },
              { status: { in: ["pending", "awaiting_review"] } },
            ],
          },
        ],
      },
    })) > 0
  ) {
    return { missing: false, category: "CustomerIdentityVerification" };
  }

  if (
    (await db.customerAccountLink.count({
      where: {
        OR: [{ customerId }, ...(userId ? [{ userId }] : [])],
      },
    })) > 0
  ) {
    return { missing: false, category: "CustomerAccountLink" };
  }

  const mergeWhere: Prisma.CustomerMergeWhereInput = {
    OR: [
      { sourceCustomerId: customerId },
      { targetCustomerId: customerId },
      ...(userId ? [{ absorbedUserId: userId }] : []),
    ],
  };
  const merges = await db.customerMerge.findMany({
    where: mergeWhere,
    select: { reason: true, summary: true, absorbedUserId: true },
  });
  if (
    merges.some(
      (row) =>
        row.reason !== ANONYMIZED_TEXT ||
        row.absorbedUserId !== null ||
        isNonEmptyObject(row.summary),
    )
  ) {
    return { missing: false, category: "CustomerMerge" };
  }

  const bookingWithPii = await db.booking.findFirst({
    where: {
      customerId,
      OR: [
        { customerNotes: { not: null } },
        { internalNotes: { not: null } },
        { cancellationReason: { not: null } },
        { guestVerificationRequired: true },
        { guestEmailVerifiedAt: { not: null } },
        { guestVerificationExpiresAt: { not: null } },
        { idempotencyKey: { not: null } },
      ],
    },
    select: { id: true },
  });
  if (bookingWithPii) {
    return { missing: false, category: "Booking" };
  }
  if (
    (await db.bookingItem.count({
      where: {
        booking: { customerId },
        OR: [
          { cancellationReason: { not: null } },
          { interruptionReason: { not: null } },
        ],
      },
    })) > 0
  ) {
    return { missing: false, category: "BookingItem" };
  }
  if (
    (await db.staffAllocation.count({
      where: { booking: { customerId }, releaseReason: { not: null } },
    })) > 0
  ) {
    return { missing: false, category: "StaffAllocation" };
  }
  if (
    (await db.bookingGap.count({
      where: { booking: { customerId }, reason: { not: null } },
    })) > 0
  ) {
    return { missing: false, category: "BookingGap" };
  }
  if (
    (await db.bookingEvent.count({
      where: { booking: { customerId }, reason: { not: null } },
    })) > 0
  ) {
    return { missing: false, category: "BookingEvent" };
  }

  const beneficiaries = await db.bookingBeneficiary.findMany({
    where: { booking: { customerId } },
    select: {
      firstName: true,
      lastName: true,
      email: true,
      phone: true,
      verifiedAt: true,
      accessTokenHash: true,
      accessExpiresAt: true,
    },
  });
  if (
    beneficiaries.some(
      (row) =>
        row.firstName !== ANONYMIZED_BENEFICIARY_FIRST_NAME ||
        row.lastName !== ANONYMIZED_CUSTOMER_LAST_NAME ||
        row.email !== null ||
        row.phone !== null ||
        row.verifiedAt !== null ||
        row.accessTokenHash !== null ||
        row.accessExpiresAt !== null,
    )
  ) {
    return { missing: false, category: "BookingBeneficiary" };
  }

  if (
    (await db.notificationMessage.count({
      where: {
        booking: { customerId },
        OR: [
          { recipient: { not: ANONYMIZED_TEXT } },
          { subject: { not: ANONYMIZED_TEXT } },
          { text: { not: ANONYMIZED_TEXT } },
          { html: { not: null } },
          { lastError: { not: null } },
        ],
      },
    })) > 0
  ) {
    return { missing: false, category: "NotificationMessage" };
  }

  if (
    (await db.guestVerification.count({
      where: { booking: { customerId } },
    })) > 0
  ) {
    return { missing: false, category: "GuestVerification" };
  }

  if (
    (await db.bookingAccessToken.count({
      where: { booking: { customerId }, revokedAt: null },
    })) > 0
  ) {
    return { missing: false, category: "BookingAccessToken" };
  }

  if (
    (await db.series.count({
      where: {
        customerId,
        OR: [
          { name: { not: null } },
          { customerNotes: { not: null } },
          { internalNotes: { not: null } },
        ],
      },
    })) > 0
  ) {
    return { missing: false, category: "Series" };
  }

  if (
    (await db.groupSessionEnrollment.count({
      where: { customerId, notes: { not: null } },
    })) > 0
  ) {
    return { missing: false, category: "GroupSessionEnrollment" };
  }

  if (
    (await db.groupSessionSeat.count({
      where: { enrollment: { customerId }, participantName: { not: null } },
    })) > 0
  ) {
    return { missing: false, category: "GroupSessionSeat" };
  }

  if (
    (await db.waitlistEntry.count({
      where: {
        customerId,
        OR: [
          { guestName: { not: null } },
          { guestPhone: { not: null } },
          { guestEmail: { not: null } },
          { notes: { not: null } },
        ],
      },
    })) > 0
  ) {
    return { missing: false, category: "WaitlistEntry" };
  }

  if (
    (await db.waitlistOfferEmail.count({
      where: { entry: { customerId } },
    })) > 0
  ) {
    return { missing: false, category: "WaitlistOfferEmail" };
  }

  if (
    (await db.waitlistAccessToken.count({
      where: { entry: { customerId } },
    })) > 0
  ) {
    return { missing: false, category: "WaitlistAccessToken" };
  }

  if (
    (await db.hold.count({
      where: { customerId, reason: { not: null } },
    })) > 0
  ) {
    return { missing: false, category: "Hold" };
  }

  const internalNotifications = await db.internalNotification.findMany({
    where: {
      OR: [{ customerId }, ...(userId ? [{ userId }] : [])],
    },
    select: { title: true, body: true, metadata: true },
  });
  if (
    internalNotifications.some(
      (row) =>
        row.title !== ANONYMIZED_TEXT ||
        row.body !== ANONYMIZED_TEXT ||
        isNonEmptyObject(row.metadata),
    )
  ) {
    return { missing: false, category: "InternalNotification" };
  }

  const bookings = await db.booking.findMany({
    where: { customerId },
    select: { id: true },
  });
  const series = await db.series.findMany({
    where: { customerId },
    select: { id: true },
  });
  if (
    await hasResidualIdempotencyForCustomer(db, {
      customerId,
      userId,
      bookingIds: bookings.map((row) => row.id),
      seriesIds: series.map((row) => row.id),
    })
  ) {
    return { missing: false, category: "IdempotencyRecord" };
  }

  if (await hasActivePrivacyExportTokenForCustomer(db, { customerId, userId })) {
    return { missing: false, category: "CsvExportToken" };
  }

  const residualCsvIdentity: CustomerCsvFilterIdentity = {
    customerId,
    userId,
    emails: contacts
      .filter((contact) => contact.type === "email")
      .map((contact) => contact.value),
    phones: contacts
      .filter((contact) => contact.type === "phone")
      .map((contact) => contact.value),
  };
  const csvResidual = await hasResidualCsvArtifactsForCustomer(
    db,
    residualCsvIdentity,
  );
  if (csvResidual) return { missing: false, category: csvResidual };

  if (userId) {
    const user = await db.user.findUnique({
      where: { id: userId },
      select: {
        name: true,
        email: true,
        emailVerified: true,
        image: true,
        locale: true,
        twoFactorEnabled: true,
      },
    });
    if (
      user &&
      (user.name !== ANONYMIZED_ACCOUNT_NAME ||
        user.email !== anonymizedUserEmail(userId) ||
        user.emailVerified !== false ||
        user.image !== null ||
        user.locale !== null ||
        user.twoFactorEnabled !== false)
    ) {
      return { missing: false, category: "User" };
    }
    if (
      (await db.session.count({ where: { userId } })) > 0 ||
      (await db.account.count({ where: { userId } })) > 0 ||
      (await db.twoFactor.count({ where: { userId } })) > 0 ||
      (await db.passkey.count({ where: { userId } })) > 0 ||
      (await db.recoveryCode.count({ where: { userId } })) > 0
    ) {
      return { missing: false, category: "UserSession" };
    }
    if (
      (await db.verification.count({ where: { value: userId } })) > 0
    ) {
      return { missing: false, category: "Verification" };
    }
  }

  return { missing: false, category: null };
}

async function loadLedgerSummary(
  db: DbClient,
): Promise<PrivacyRestoreLedgerSummary> {
  const [
    anonymizationRecords,
    auditRedactions,
    redactedAuditEvents,
    privacyRequests,
    retentionRuns,
    revokedExportTokens,
    revokedBookingAccessTokens,
  ] = await Promise.all([
    db.anonymizationRecord.count(),
    db.auditRedaction.count(),
    db.auditEvent.count({ where: { redactedAt: { not: null } } }),
    db.privacyRequest.count(),
    db.retentionRun.count(),
    db.csvExportToken.count({ where: { revokedAt: { not: null } } }),
    db.bookingAccessToken.count({ where: { revokedAt: { not: null } } }),
  ]);
  return {
    anonymizationRecords,
    auditRedactions,
    redactedAuditEvents,
    privacyRequests,
    retentionRuns,
    revokedExportTokens,
    revokedBookingAccessTokens,
  };
}

interface ScanResult {
  recordsChecked: number;
  customersMissing: number;
  residualChecks: Record<string, number>;
  ledger: PrivacyRestoreLedgerSummary;
}

async function scanDatabase(db: DbClient): Promise<ScanResult> {
  const records = await db.anonymizationRecord.findMany({
    where: { customerId: { not: null } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { customerId: true, scope: true },
  });
  const ledger = await loadLedgerSummary(db);
  let customersMissing = 0;
  const residualChecks: Record<string, number> = {};
  for (const record of records) {
    if (!record.customerId) continue;
    const inspection = await inspectCustomerResiduals(
      db,
      record.customerId,
      storedAnonymizedUserId(record.scope),
    );
    if (inspection.missing) {
      customersMissing += 1;
      continue;
    }
    if (inspection.category) {
      residualChecks[inspection.category] =
        (residualChecks[inspection.category] ?? 0) + 1;
    }
  }
  return {
    recordsChecked: records.length,
    customersMissing,
    residualChecks,
    ledger,
  };
}

async function main() {
  const options = parsePrivacyRestoreArgs(process.argv.slice(2));
  if (options.help) {
    console.log(PRIVACY_RESTORE_USAGE);
    return;
  }
  if (!process.env.DATABASE_URL) {
    throw new Error(
      "Falta DATABASE_URL. Apunta a la base restaurada (copia/rama de validación).",
    );
  }

  let report: PrivacyRestoreReport;
  try {
    if (options.mode === "verify") {
      const scan = await scanDatabase(prisma);
      report = buildVerifyReport(scan);
    } else {
      const now = new Date();
      const result = await reapplyPrivacyAnonymizations({ now });
      const runId = randomUUID();
      const auditEvent = await writeAuditEvent(prisma, {
        eventType: AUDIT_EVENT_TYPES.privacyRetentionRun,
        entityType: "AnonymizationRecord",
        entityId: runId,
        actor: systemAuditActor("ops"),
        reason: "Reaplicación de anonimizaciones tras restauración",
        newValues: {
          runId,
          mode: "restore_reapply",
          scope: "privacy_restore",
          counts: [
            `checked:${result.checked}`,
            `reapplied:${result.reapplied}`,
            `csv_import_jobs_deleted:${result.counts.csvImportJobsDeleted}`,
            `csv_import_jobs_sanitized:${result.counts.csvImportJobsSanitized}`,
            `csv_import_rows_sanitized:${result.counts.csvImportRowsSanitized}`,
            `customer_csv_export_tokens_revoked:${result.counts.customerCsvExportTokensRevoked}`,
            `privacy_export_tokens_revoked:${result.counts.privacyExportTokensRevoked}`,
            `tokens_revoked:${result.counts.tokensRevoked}`,
          ],
          rowsProcessed: result.reapplied,
        },
        customerVisible: false,
        createdAt: now,
      });
      const postScan = await scanDatabase(prisma);
      report = buildApplyReport({
        checked: result.checked,
        reapplied: result.reapplied,
        counts: result.counts,
        postVerify: postScan,
        ledger: postScan.ledger,
        auditEventId: auditEvent.id,
        auditEventType: AUDIT_EVENT_TYPES.privacyRetentionRun,
        checkedAt: now.toISOString(),
      });
    }
  } finally {
    await prisma.$disconnect();
  }

  console.log(renderPrivacyRestoreReport(report));
  process.exitCode = exitCodeForReport(report);
}

main().catch((error: unknown) => {
  if (error instanceof PrivacyRestoreArgError) {
    console.error(error.message);
    console.error(PRIVACY_RESTORE_USAGE);
  } else {
    console.error(
      error instanceof Error
        ? error.message
        : "No se pudo ejecutar la verificación/reaplicación de privacidad.",
    );
  }
  process.exitCode = 1;
});
