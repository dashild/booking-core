export interface MigrationVerificationQueryable {
  query(
    text: string,
    params?: unknown[],
  ): Promise<{ rows: Array<Record<string, unknown>> }>;
}

export interface MigrationVerificationIssue {
  code: string;
  count: number;
}

export interface MigrationVerificationReport {
  ok: boolean;
  checkedAt: string;
  counts: Record<string, number>;
  sums: Record<string, number>;
  constraints: {
    missingConstraints: string[];
    missingIndexes: string[];
    missingTriggers: string[];
  };
  issues: MigrationVerificationIssue[];
}

const COUNTED_TABLES = [
  "Booking",
  "BookingItem",
  "StaffAllocation",
  "BookingEnvelope",
  "BookingGap",
  "Hold",
  "IdempotencyRecord",
  "AuditEvent",
  "AuditRedaction",
  "BookingEvent",
  "NotificationMessage",
  "Service",
  "Staff",
  "Customer",
  "CustomerContact",
  "StaffService",
  "ServiceVariant",
  "Pack",
  "Resource",
  "ScheduleRule",
  "ScheduleSeason",
  "ScheduleException",
  "ResourceBlock",
  "ResourceExclusiveAllocation",
  "ResourceSharedUsage",
  "GroupSession",
  "GroupSessionEnrollment",
  "GroupSessionSeat",
  "Series",
  "WaitlistEntry",
  "WaitlistOffer",
  "twoFactor",
  "RecoveryCode",
  "CustomFieldDefinition",
  "CustomerCustomFieldValue",
  "ConsentDefinition",
  "CustomerConsent",
  "CustomerPreference",
  "BookingBeneficiary",
  "CustomerContactVerification",
  "PrivacyRequest",
  "PrivacyRequestEvent",
  "AnonymizationRecord",
  "RetentionPolicy",
  "RetentionRun",
  "NotificationTemplate",
  "NotificationTemplateVersion",
  "NotificationReminderRule",
  "NotificationPreference",
  "InternalNotification",
  "CsvImportJob",
  "CsvImportRow",
  "CsvExportToken",
] as const;

const REQUIRED_CONSTRAINTS = [
  "Booking_valid_values",
  "Booking_staff_no_overlap",
  "BookingItem_valid_values",
  "StaffAllocation_valid_range",
  "StaffAllocation_staff_no_overlap",
  "BookingEnvelope_valid_range",
  "BookingGap_valid_range",
  "Hold_valid_range",
  "Service_valid_numbers",
  "Service_valid_extra",
  "ServiceVariant_valid_values",
  "StaffService_valid_overrides",
  "StaffServiceVariant_valid_overrides",
  "Pack_valid_pricing",
  "PackItem_valid_values",
  "Resource_valid_capacity",
  "ResourceGroup_valid_extra",
  "ServiceResourceRequirement_valid_target",
  "BusinessHour_valid_period",
  "StaffHour_valid_period",
  "AuditEvent_valid_fields",
  "AuditRedaction_valid",
  "Booking_lifecycle_values",
  "BusinessSettings_lifecycle_values",
  "BusinessSettings_h3_values",
  "ScheduleRule_valid_values",
  "ScheduleSeason_valid_values",
  "ScheduleException_valid_values",
  "ResourceBlock_valid_range",
  "ResourceExclusiveAllocation_valid_range",
  "ResourceExclusiveAllocation_resource_no_overlap",
  "ResourceSharedUsage_valid_values",
  "GroupSession_valid_values",
  "GroupSessionEnrollment_valid_values",
  "GroupSessionSeat_valid_values",
  "Series_valid_values",
  "WaitlistEntry_valid_values",
  "WaitlistOffer_valid_range",
  "BusinessSettings_h4_values",
  "BusinessSettings_template_slug_valid",
  "twoFactor_valid_values",
  "RecoveryCode_valid_values",
  "CustomFieldDefinition_valid_values",
  "CustomerCustomFieldValue_valid_values",
  "ConsentDefinition_valid_values",
  "CustomerConsent_valid_values",
  "BookingBeneficiary_valid_values",
  "CustomerContactVerification_valid_values",
  "PrivacyRequest_valid_values",
  "PrivacyRequestEvent_valid_values",
  "AnonymizationRecord_valid_values",
  "RetentionPolicy_valid_values",
  "RetentionRun_valid_values",
  "NotificationTemplate_valid_values",
  "NotificationTemplateVersion_valid_values",
  "NotificationReminderRule_valid_values",
  "NotificationPreference_valid_values",
  "InternalNotification_valid_values",
  "CsvImportJob_valid_values",
  "CsvImportRow_valid_values",
  "CsvExportToken_valid_values",
] as const;

const REQUIRED_INDEXES = [
  "Booking_idempotencyKey_key",
  "BookingItem_bookingId_order_key",
  "BookingEnvelope_bookingId_key",
  "IdempotencyRecord_scope_key_key",
  "Service_slug_key",
  "StaffService_staffId_serviceId_key",
  "StaffServiceVariant_staffServiceId_variantId_key",
  "Pack_slug_key",
  "Resource_slug_key",
  "AuditEvent_customerVisible_bookingId_createdAt_idx",
  "AuditRedaction_eventId_createdAt_idx",
  "Booking_status_pendingExpiresAt_idx",
  "Booking_occurrenceKey_key",
  "Booking_seriesId_startsAt_idx",
  "CustomFieldDefinition_key_key",
  "CustomerCustomFieldValue_customerId_definitionId_key",
  "ConsentDefinition_slug_key",
  "CustomerPreference_customerId_key",
  "BookingBeneficiary_bookingId_key",
  "BookingBeneficiary_accessTokenHash_key",
  "CustomerContactVerification_tokenHash_key",
  "PrivacyRequest_idempotencyKey_key",
  "PrivacyRequest_status_createdAt_idx",
  "NotificationTemplate_key_locale_channel_key",
  "NotificationTemplateVersion_templateKey_locale_channel_vers_key",
  "CsvImportJob_idempotencyKey_key",
  "CsvImportRow_jobId_rowNumber_key",
  "CsvExportToken_tokenHash_key",
  "InternalNotification_dedupeKey_key",
  "twoFactor_userId_idx",
  "RecoveryCode_codeHash_key",
  "RecoveryCode_userId_usedAt_idx",
];

const REQUIRED_TRIGGERS = [
  "booking_sync_foundation_statuses",
  "booking_release_allocations_on_cancel",
  "legacy_staff_services_sync",
  "customer_primary_contacts_sync",
  "audit_event_immutable_update",
  "audit_event_immutable_delete",
  "audit_redaction_immutable",
] as const;

const DATA_CHECKS: Array<{ code: string; sql: string }> = [
  {
    code: "bookingWithoutItem",
    sql: `
      SELECT count(*)::int AS count
      FROM "Booking" b
      WHERE NOT EXISTS (
        SELECT 1 FROM "BookingItem" i WHERE i."bookingId" = b."id"
      )
    `,
  },
  {
    code: "bookingWithoutEnvelope",
    sql: `
      SELECT count(*)::int AS count
      FROM "Booking" b
      WHERE NOT EXISTS (
        SELECT 1 FROM "BookingEnvelope" e WHERE e."bookingId" = b."id"
      )
    `,
  },
  {
    code: "nonCancelledBookingWithoutActiveAllocation",
    sql: `
      SELECT count(*)::int AS count
      FROM "Booking" b
      WHERE b."status" <> 'cancelled'
        AND b."status" <> 'expired'
        AND b."staffId" IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM "StaffAllocation" a
          WHERE a."bookingId" = b."id" AND a."releasedAt" IS NULL
        )
    `,
  },
  {
    code: "cancelledBookingWithActiveAllocation",
    sql: `
      SELECT count(*)::int AS count
      FROM "Booking" b
      WHERE b."status" = 'cancelled'
        AND EXISTS (
          SELECT 1 FROM "StaffAllocation" a
          WHERE a."bookingId" = b."id" AND a."releasedAt" IS NULL
        )
    `,
  },
  {
    code: "legacyItemMismatch",
    sql: `
      SELECT count(*)::int AS count
      FROM "Booking" b
      JOIN "BookingItem" i ON i."bookingId" = b."id" AND i."order" = 1
      WHERE b."snapshotStatus" = 'legacy_incomplete'
        AND (
          i."priceCents" <> b."priceCents"
          OR i."durationMinutes" <> b."durationMinutes"
          OR i."bufferBeforeMinutes" <> 0
          OR i."bufferAfterMinutes" <> b."bufferMinutes"
          OR i."gapMinutes" <> 0
          OR i."startsAt" <> b."startsAt"
          OR i."endsAt" <> b."endsAt"
          OR i."snapshotStatus" <> 'legacy_incomplete'
        )
    `,
  },
  {
    code: "legacyEnvelopeMismatch",
    sql: `
      SELECT count(*)::int AS count
      FROM "Booking" b
      JOIN "BookingEnvelope" e ON e."bookingId" = b."id"
      WHERE b."snapshotStatus" = 'legacy_incomplete'
        AND (
          e."envelopeFrom" <> b."startsAt"
          OR e."envelopeUntil" <> b."occupiedUntil"
          OR e."gapMinutes" <> 0
          OR e."snapshotStatus" <> 'legacy_incomplete'
        )
    `,
  },
  {
    code: "legacyAllocationMismatch",
    sql: `
      SELECT count(*)::int AS count
      FROM "Booking" b
      WHERE b."snapshotStatus" = 'legacy_incomplete'
        AND (
          NOT EXISTS (
            SELECT 1 FROM "StaffAllocation" a
            WHERE a."bookingId" = b."id"
          )
          OR EXISTS (
            SELECT 1 FROM "StaffAllocation" a
            WHERE a."bookingId" = b."id"
              AND (
                a."occupiedFrom" <> b."startsAt"
                OR a."occupiedUntil" <> b."occupiedUntil"
              )
          )
        )
    `,
  },
  {
    code: "legacyStaffServiceDrift",
    sql: `
      SELECT count(*)::int AS count
      FROM "_ServiceToStaff" l
      WHERE NOT EXISTS (
        SELECT 1 FROM "StaffService" s
        WHERE s."staffId" = l."B" AND s."serviceId" = l."A"
      )
    `,
  },
  {
    code: "customerMissingPrimaryPhoneContact",
    sql: `
      SELECT count(*)::int AS count
      FROM "Customer" c
      WHERE btrim(c."phone") <> ''
        AND NOT EXISTS (
          SELECT 1 FROM "CustomerContact" cc
          WHERE cc."customerId" = c."id"
            AND cc."type" = 'phone'
            AND cc."isPrimary" = true
        )
    `,
  },
];

async function numberOf(
  db: MigrationVerificationQueryable,
  sql: string,
  params?: unknown[],
): Promise<number> {
  const result = await db.query(sql, params);
  return Number(result.rows[0]?.count ?? 0);
}

async function existingNames(
  db: MigrationVerificationQueryable,
  sql: string,
): Promise<Set<string>> {
  const result = await db.query(sql);
  return new Set(result.rows.map((row) => String(Object.values(row)[0])));
}

/**
 * Verifica invariantes posteriores a las migraciones H2 sobre cualquier
 * conexión PostgreSQL con el esquema aplicado. No lee ni imprime PII.
 */
export async function verifyMigrationData(
  db: MigrationVerificationQueryable,
): Promise<MigrationVerificationReport> {
  const counts: Record<string, number> = {};
  for (const table of COUNTED_TABLES) {
    counts[table] = await numberOf(
      db,
      `SELECT count(*)::int AS count FROM "${table}"`,
    );
  }

  const sums: Record<string, number> = {
    bookingPriceCents: Number(
      (
        await db.query(
          `SELECT COALESCE(SUM("priceCents"), 0)::bigint AS sum FROM "Booking"`,
        )
      ).rows[0]?.sum ?? 0,
    ),
    legacyBookingPriceCents: Number(
      (
        await db.query(
          `SELECT COALESCE(SUM("priceCents"), 0)::bigint AS sum
           FROM "Booking" WHERE "snapshotStatus" = 'legacy_incomplete'`,
        )
      ).rows[0]?.sum ?? 0,
    ),
    legacyBookingItemPriceCents: Number(
      (
        await db.query(
          `SELECT COALESCE(SUM(i."priceCents"), 0)::bigint AS sum
           FROM "Booking" b
           JOIN "BookingItem" i ON i."bookingId" = b."id" AND i."order" = 1
           WHERE b."snapshotStatus" = 'legacy_incomplete'`,
        )
      ).rows[0]?.sum ?? 0,
    ),
  };

  const constraintNames = await existingNames(
    db,
    `SELECT c.conname
     FROM pg_constraint c
     JOIN pg_namespace n ON n.oid = c.connamespace
     WHERE n.nspname = current_schema()`,
  );
  const indexNames = await existingNames(
    db,
    `SELECT indexname FROM pg_indexes WHERE schemaname = current_schema()`,
  );
  const triggerNames = await existingNames(
    db,
    `SELECT t.tgname
     FROM pg_trigger t
     JOIN pg_class c ON c.oid = t.tgrelid
     JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = current_schema() AND NOT t.tgisinternal`,
  );

  const constraints = {
    missingConstraints: REQUIRED_CONSTRAINTS.filter(
      (name) => !constraintNames.has(name),
    ),
    missingIndexes: REQUIRED_INDEXES.filter((name) => !indexNames.has(name)),
    missingTriggers: REQUIRED_TRIGGERS.filter((name) => !triggerNames.has(name)),
  };

  const issues: MigrationVerificationIssue[] = [];
  for (const check of DATA_CHECKS) {
    const count = await numberOf(db, check.sql);
    if (count > 0) issues.push({ code: check.code, count });
  }
  if (
    sums.legacyBookingPriceCents !== sums.legacyBookingItemPriceCents
  ) {
    issues.push({
      code: "legacyPriceCentsMismatch",
      count: Math.abs(
        sums.legacyBookingPriceCents - sums.legacyBookingItemPriceCents,
      ),
    });
  }
  for (const name of constraints.missingConstraints) {
    issues.push({ code: `missingConstraint:${name}`, count: 1 });
  }
  for (const name of constraints.missingIndexes) {
    issues.push({ code: `missingIndex:${name}`, count: 1 });
  }
  for (const name of constraints.missingTriggers) {
    issues.push({ code: `missingTrigger:${name}`, count: 1 });
  }

  return {
    ok: issues.length === 0,
    checkedAt: new Date().toISOString(),
    counts,
    sums,
    constraints,
    issues,
  };
}
