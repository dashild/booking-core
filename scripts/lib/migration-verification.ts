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
  warnings: MigrationVerificationIssue[];
}

const COUNTED_TABLES = [
  "User",
  "Role",
  "RolePermission",
  "UserPermission",
  "ServiceCategory",
  "Service",
  "ServiceVariant",
  "StaffService",
  "StaffServiceVariant",
  "Pack",
  "PackItem",
  "Resource",
  "ResourceGroup",
  "ResourceGroupMember",
  "ServiceResourceRequirement",
  "Customer",
  "CustomerContact",
  "CustomerBlockEvent",
  "CustomerAccountLink",
  "CustomerIdentityVerification",
  "CustomerMerge",
  "Staff",
  "BusinessSettings",
  "BusinessHour",
  "StaffHour",
  "StaffAbsence",
  "BusinessClosure",
  "ManualBlock",
  "Booking",
  "BookingEvent",
  "BookingAccessToken",
  "GuestVerification",
  "NotificationMessage",
  "RateLimitEvent",
  "MediaAsset",
  "BookingItem",
  "StaffAllocation",
  "BookingEnvelope",
  "BookingGap",
  "Hold",
  "IdempotencyRecord",
  "AuditEvent",
  "AuditRedaction",
  "Session",
  "Account",
  "Verification",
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
  "passkey",
] as const;

const REQUIRED_CONSTRAINTS = [
  "ServiceCategory_valid_extra",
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
  "BusinessSettings_singleton",
  "BusinessSettings_lifecycle_values",
  "BusinessSettings_h3_values",
  "BusinessSettings_h4_values",
  "BusinessSettings_template_slug_valid",
  "BusinessHour_valid_period",
  "StaffHour_valid_period",
  "StaffAbsence_valid_period",
  "BusinessClosure_valid_period",
  "ManualBlock_valid_period",
  "Booking_valid_values",
  "BookingItem_valid_values",
  "BookingItem_lifecycle_values",
  "StaffAllocation_valid_range",
  "StaffAllocation_staff_no_overlap",
  "BookingEnvelope_valid_range",
  "BookingGap_valid_range",
  "Hold_valid_range",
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
  "GuestVerification_valid_attempts",
  "AuditEvent_valid_fields",
  "AuditRedaction_valid",
  "twoFactor_valid_values",
  "RecoveryCode_valid_values",
  "Passkey_valid_values",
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
  "User_email_key",
  "RolePermission_permission_idx",
  "UserPermission_permission_idx",
  "ServiceCategory_slug_key",
  "Service_slug_key",
  "ServiceVariant_serviceId_slug_key",
  "StaffService_staffId_serviceId_key",
  "StaffServiceVariant_staffServiceId_variantId_key",
  "Pack_slug_key",
  "PackItem_packId_order_key",
  "Resource_slug_key",
  "ResourceGroup_slug_key",
  "Customer_userId_key",
  "CustomerContact_customerId_type_value_key",
  "CustomerContact_one_primary_per_type_idx",
  "CustomerAccountLink_one_active_per_customer_idx",
  "CustomerAccountLink_one_active_per_user_idx",
  "CustomerIdentityVerification_tokenHash_key",
  "CustomerMerge_sourceCustomerId_key",
  "CustomerMerge_idempotencyKey_key",
  "Staff_userId_key",
  "Booking_reference_key",
  "Booking_idempotencyKey_key",
  "Booking_occurrenceKey_key",
  "Booking_commercialStatus_pendingExpiresAt_idx",
  "Booking_seriesId_createdAt_idx",
  "BookingItem_bookingId_order_key",
  "BookingItem_bookingId_fulfillment_startsAt_idx",
  "StaffAllocation_staffId_occupiedFrom_occupiedUntil_idx",
  "BookingEnvelope_bookingId_key",
  "BookingGap_bookingId_startsAt_idx",
  "Hold_status_expiresAt_idx",
  "IdempotencyRecord_scope_key_key",
  "AuditEvent_customerVisible_bookingId_createdAt_idx",
  "AuditRedaction_eventId_createdAt_idx",
  "BookingEvent_bookingId_createdAt_idx",
  "BookingAccessToken_tokenHash_key",
  "GuestVerification_tokenHash_key",
  "NotificationMessage_dedupeKey_key",
  "BookingBeneficiary_bookingId_key",
  "BookingBeneficiary_accessTokenHash_key",
  "CustomFieldDefinition_key_key",
  "CustomerCustomFieldValue_customerId_definitionId_key",
  "ConsentDefinition_slug_key",
  "CustomerPreference_customerId_key",
  "CustomerContactVerification_tokenHash_key",
  "PrivacyRequest_idempotencyKey_key",
  "PrivacyRequest_status_createdAt_idx",
  "NotificationTemplate_key_locale_channel_key",
  "NotificationTemplateVersion_templateKey_locale_channel_vers_key",
  "NotificationReminderRule_scope_serviceId_enabled_idx",
  "InternalNotification_dedupeKey_key",
  "CsvImportJob_idempotencyKey_key",
  "CsvImportRow_jobId_rowNumber_key",
  "CsvExportToken_tokenHash_key",
  "twoFactor_userId_idx",
  "RecoveryCode_codeHash_key",
  "RecoveryCode_userId_usedAt_idx",
  "passkey_userId_idx",
  "passkey_credentialID_idx",
  "ResourceExclusiveAllocation_resourceId_occupiedFrom_occupie_idx",
  "GroupSessionEnrollment_idempotencyKey_key",
  "GroupSessionSeat_sessionId_seatNumber_key",
] as const;

const REQUIRED_TRIGGERS = [
  "audit_event_immutable_update",
  "audit_event_immutable_delete",
  "audit_redaction_immutable",
] as const;

const LEGACY_COLUMNS: ReadonlyArray<{ table: string; column: string }> = [
  ...(
    [
      "status",
      "staffId",
      "serviceId",
      "startsAt",
      "endsAt",
      "occupiedUntil",
      "durationMinutes",
      "bufferMinutes",
      "actualStartedAt",
      "actualEndedAt",
      "interruptedAt",
      "interruptionReason",
      "snapshotStatus",
      "occupancyExempt",
    ] as const
  ).map((column) => ({ table: "Booking", column })),
  { table: "Service", column: "bufferMinutes" },
  { table: "Customer", column: "phone" },
  { table: "Customer", column: "email" },
];

const LEGACY_TABLES = ["_ServiceToStaff"] as const;

const LEGACY_ENUMS = ["BookingStatus", "SnapshotCompleteness", "UserRole"] as const;

const LEGACY_ENUM_VALUES: ReadonlyArray<{ type: string; value: string }> = [
  { type: "CustomerIdentityStatus", value: "legacy_unverified" },
  { type: "CustomerAccountLinkMethod", value: "legacy_migration" },
];

const LEGACY_TRIGGERS = [
  "booking_sync_foundation_statuses",
  "booking_release_allocations_on_cancel",
  "legacy_staff_services_sync",
  "customer_primary_contacts_sync",
] as const;

const LEGACY_FUNCTIONS = [
  "sync_booking_foundation_statuses",
  "release_booking_allocations_on_cancel",
  "sync_staff_service_from_legacy",
  "sync_customer_primary_contacts",
] as const;

const LEGACY_CONSTRAINTS = ["Booking_staff_no_overlap"] as const;

const LEGACY_INDEXES = [
  "Booking_staffId_startsAt_idx",
  "Booking_customerId_startsAt_idx",
  "Booking_serviceId_startsAt_idx",
  "Booking_status_startsAt_idx",
  "Booking_startsAt_idx",
  "Booking_status_pendingExpiresAt_idx",
  "Booking_seriesId_startsAt_idx",
  "Booking_packId_idx",
  "Customer_phone_idx",
  "Customer_email_idx",
  "Customer_phone_key",
  "_ServiceToStaff_B_index",
  "BookingNotification_dedupeKey_key",
  "BookingNotification_bookingId_idx",
  "BookingNotification_status_scheduledFor_idx",
] as const;

const REQUIRED_ROLES = ["owner", "receptionist", "staff", "customer"] as const;

const REQUIRED_ROLE_PERMISSIONS: Record<string, readonly string[]> = {
  owner: [
    "audit.redact",
    "audit.view",
    "availability.manage",
    "availability.view",
    "booking.change_status",
    "booking.correct_status",
    "booking.create",
    "booking.edit_notes",
    "booking.manage",
    "booking.reschedule",
    "booking.view",
    "booking.view_all",
    "booking.view_notes",
    "booking.view_others",
    "calendar.manage",
    "calendar.view",
    "calendar.view_others",
    "customer.block_online",
    "customer.create",
    "customer.edit",
    "customer.edit_contact",
    "customer.edit_custom_fields",
    "customer.edit_notes",
    "customer.export",
    "customer.import",
    "customer.manage_accounts",
    "customer.manage_custom_fields",
    "customer.merge",
    "customer.review_claim",
    "customer.view",
    "customer.view_contact",
    "customer.view_history",
    "customer.view_notes",
    "media.manage",
    "notification.manage",
    "notification.resend",
    "notification.view",
    "panel.access",
    "privacy.execute",
    "privacy.retention",
    "privacy.review",
    "privacy.view",
    "rbac.manage",
    "report.export",
    "report.financial",
    "report.view",
    "security.manage_sessions",
    "security.view",
    "service.manage",
    "service.view",
    "settings.manage",
    "staff.manage",
    "staff.view",
    "staff.view_contact",
    "staff.view_others",
  ],
  receptionist: [
    "availability.manage",
    "availability.view",
    "booking.change_status",
    "booking.create",
    "booking.edit_notes",
    "booking.manage",
    "booking.reschedule",
    "booking.view",
    "booking.view_all",
    "booking.view_notes",
    "calendar.manage",
    "calendar.view",
    "calendar.view_others",
    "customer.block_online",
    "customer.create",
    "customer.edit",
    "customer.edit_contact",
    "customer.edit_custom_fields",
    "customer.edit_notes",
    "customer.export",
    "customer.import",
    "customer.manage_accounts",
    "customer.merge",
    "customer.review_claim",
    "customer.view",
    "customer.view_contact",
    "customer.view_history",
    "customer.view_notes",
    "notification.resend",
    "notification.view",
    "panel.access",
    "report.export",
    "report.view",
    "service.view",
    "staff.view",
    "staff.view_contact",
    "staff.view_others",
  ],
  staff: [
    "availability.view",
    "booking.change_status",
    "booking.reschedule",
    "booking.view",
    "booking.view_notes",
    "calendar.view",
    "panel.access",
    "report.view",
    "service.view",
    "staff.view",
    "staff.view_contact",
  ],
  customer: [],
};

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
    code: "invalidBookingStatePair",
    sql: `
      SELECT count(*)::int AS count
      FROM "Booking" b
      WHERE NOT (
        (b."commercialStatus" = 'pending' AND b."fulfillmentStatus" = 'scheduled')
        OR (b."commercialStatus" = 'confirmed' AND b."fulfillmentStatus" IN ('scheduled', 'in_progress', 'completed', 'no_show', 'interrupted'))
        OR (b."commercialStatus" = 'cancelled' AND b."fulfillmentStatus" = 'cancelled')
        OR (b."commercialStatus" = 'expired' AND b."fulfillmentStatus" = 'cancelled')
      )
    `,
  },
  {
    code: "bookingSnapshotIncomplete",
    sql: `
      SELECT count(*)::int AS count
      FROM "Booking" b
      WHERE length(btrim(b."currency")) = 0
        OR b."policySnapshot" IS NULL
        OR jsonb_typeof(b."policySnapshot") <> 'object'
    `,
  },
  {
    code: "bookingItemSnapshotIncomplete",
    sql: `
      SELECT count(*)::int AS count
      FROM "BookingItem" i
      WHERE length(btrim(i."currency")) = 0
        OR length(btrim(i."serviceNameSnapshot")) = 0
        OR i."policySnapshot" IS NULL
        OR jsonb_typeof(i."policySnapshot") <> 'object'
        OR (
          i."staffId" IS NOT NULL
          AND (
            i."staffNameSnapshot" IS NULL
            OR length(btrim(i."staffNameSnapshot")) = 0
          )
        )
    `,
  },
  {
    code: "bookingCurrencyMismatch",
    sql: `
      SELECT count(*)::int AS count
      FROM "Booking" b
      WHERE EXISTS (
        SELECT 1 FROM "BookingItem" i
        WHERE i."bookingId" = b."id"
          AND i."currency" <> b."currency"
      )
    `,
  },
  {
    code: "bookingPriceMismatch",
    sql: `
      SELECT count(*)::int AS count
      FROM "Booking" b
      WHERE b."priceCents" <> COALESCE((
        SELECT SUM(i."priceCents")
        FROM "BookingItem" i
        WHERE i."bookingId" = b."id"
          AND i."fulfillment" <> 'cancelled'
      ), 0)
    `,
  },
  {
    code: "nonCancelledStaffItemWithoutActiveAllocation",
    sql: `
      SELECT count(*)::int AS count
      FROM "BookingItem" i
      JOIN "Booking" b ON b."id" = i."bookingId"
      WHERE i."staffId" IS NOT NULL
        AND i."fulfillment" <> 'cancelled'
        AND b."commercialStatus" NOT IN ('cancelled', 'expired')
        AND NOT EXISTS (
          SELECT 1 FROM "StaffAllocation" a
          WHERE a."bookingItemId" = i."id"
            AND a."staffId" = i."staffId"
            AND a."releasedAt" IS NULL
        )
    `,
  },
  {
    code: "cancelledItemWithActiveAllocation",
    sql: `
      SELECT count(*)::int AS count
      FROM "BookingItem" i
      WHERE i."fulfillment" = 'cancelled'
        AND EXISTS (
          SELECT 1 FROM "StaffAllocation" a
          WHERE a."bookingItemId" = i."id"
            AND a."releasedAt" IS NULL
        )
    `,
  },
  {
    code: "cancelledBookingWithActiveAllocation",
    sql: `
      SELECT count(*)::int AS count
      FROM "Booking" b
      WHERE b."commercialStatus" IN ('cancelled', 'expired')
        AND EXISTS (
          SELECT 1 FROM "StaffAllocation" a
          WHERE a."bookingId" = b."id"
            AND a."releasedAt" IS NULL
        )
    `,
  },
  {
    code: "staffAllocationItemMismatch",
    sql: `
      SELECT count(*)::int AS count
      FROM "StaffAllocation" a
      JOIN "BookingItem" i ON i."id" = a."bookingItemId"
      WHERE i."bookingId" <> a."bookingId"
        OR i."staffId" IS DISTINCT FROM a."staffId"
    `,
  },
  {
    code: "staffAllocationOverlapActive",
    sql: `
      SELECT count(*)::int AS count
      FROM "StaffAllocation" a
      JOIN "StaffAllocation" b
        ON b."staffId" = a."staffId"
       AND b."id" > a."id"
      WHERE a."releasedAt" IS NULL
        AND b."releasedAt" IS NULL
        AND a."occupiedFrom" < b."occupiedUntil"
        AND b."occupiedFrom" < a."occupiedUntil"
    `,
  },
  {
    code: "resourceExclusiveAllocationItemMismatch",
    sql: `
      SELECT count(*)::int AS count
      FROM "ResourceExclusiveAllocation" a
      JOIN "BookingItem" i ON i."id" = a."bookingItemId"
      WHERE i."bookingId" <> a."bookingId"
    `,
  },
  {
    code: "resourceSharedUsageItemMismatch",
    sql: `
      SELECT count(*)::int AS count
      FROM "ResourceSharedUsage" a
      JOIN "BookingItem" i ON i."id" = a."bookingItemId"
      WHERE i."bookingId" <> a."bookingId"
    `,
  },
  {
    code: "envelopeInvalidRange",
    sql: `
      SELECT count(*)::int AS count
      FROM "BookingEnvelope" e
      WHERE e."envelopeFrom" >= e."envelopeUntil"
        OR e."gapMinutes" < 0
    `,
  },
  {
    code: "activeItemOutsideEnvelope",
    sql: `
      SELECT count(*)::int AS count
      FROM "Booking" b
      JOIN "BookingEnvelope" e ON e."bookingId" = b."id"
      JOIN LATERAL (
        SELECT min(i."startsAt") AS min_start, max(i."endsAt") AS max_end
        FROM "BookingItem" i
        WHERE i."bookingId" = b."id" AND i."fulfillment" <> 'cancelled'
      ) agg ON true
      WHERE agg.min_start IS NOT NULL
        AND (
          e."envelopeFrom" > agg.min_start
          OR e."envelopeUntil" < agg.max_end
        )
    `,
  },
  {
    code: "envelopeStaffMismatch",
    sql: `
      SELECT count(*)::int AS count
      FROM "BookingEnvelope" e
      WHERE e."staffId" IS NOT NULL
        AND (
          NOT EXISTS (
            SELECT 1 FROM "BookingItem" i
            WHERE i."bookingId" = e."bookingId"
              AND i."staffId" = e."staffId"
          )
          OR EXISTS (
            SELECT 1 FROM "BookingItem" i
            WHERE i."bookingId" = e."bookingId"
              AND i."staffId" IS NOT NULL
              AND i."staffId" <> e."staffId"
          )
        )
    `,
  },
  {
    code: "gapInvalidRange",
    sql: `
      SELECT count(*)::int AS count
      FROM "BookingGap" g
      WHERE g."startsAt" >= g."endsAt"
    `,
  },
  {
    code: "unreleasedGapOutsideEnvelope",
    sql: `
      SELECT count(*)::int AS count
      FROM "BookingGap" g
      JOIN "BookingEnvelope" e ON e."bookingId" = g."bookingId"
      WHERE g."releasedAt" IS NULL
        AND (
          g."startsAt" < e."envelopeFrom"
          OR g."endsAt" > e."envelopeUntil"
        )
    `,
  },
  {
    code: "unreleasedGapOverlapsActiveItem",
    sql: `
      SELECT count(*)::int AS count
      FROM "BookingGap" g
      JOIN "BookingItem" i ON i."bookingId" = g."bookingId"
      WHERE g."releasedAt" IS NULL
        AND i."fulfillment" <> 'cancelled'
        AND g."startsAt" < i."endsAt"
        AND i."startsAt" < g."endsAt"
    `,
  },
  {
    code: "gapStaffMismatch",
    sql: `
      SELECT count(*)::int AS count
      FROM "BookingGap" g
      JOIN "BookingEnvelope" e ON e."bookingId" = g."bookingId"
      WHERE g."staffId" IS NOT NULL
        AND (
          (e."staffId" IS NOT NULL AND g."staffId" <> e."staffId")
          OR NOT EXISTS (
            SELECT 1 FROM "BookingItem" i
            WHERE i."bookingId" = g."bookingId"
              AND i."staffId" = g."staffId"
          )
        )
    `,
  },
  {
    code: "activeCustomerMissingPrimaryPhone",
    sql: `
      SELECT count(*)::int AS count
      FROM "Customer" c
      WHERE c."active" = true
        AND c."mergedIntoId" IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM "CustomerContact" cc
          WHERE cc."customerId" = c."id"
            AND cc."type" = 'phone'
            AND cc."isPrimary" = true
            AND length(btrim(cc."value")) > 0
        )
    `,
  },
  {
    code: "customerContactMultiplePrimary",
    sql: `
      SELECT count(*)::int AS count
      FROM (
        SELECT cc."customerId", cc."type"
        FROM "CustomerContact" cc
        WHERE cc."isPrimary" = true
        GROUP BY cc."customerId", cc."type"
        HAVING count(*) > 1
      ) duplicates
    `,
  },
  {
    code: "customerContactBlankValue",
    sql: `
      SELECT count(*)::int AS count
      FROM "CustomerContact" cc
      WHERE length(btrim(cc."value")) = 0
    `,
  },
  {
    code: "staffServiceDuplicate",
    sql: `
      SELECT count(*)::int AS count
      FROM (
        SELECT s."staffId", s."serviceId"
        FROM "StaffService" s
        GROUP BY s."staffId", s."serviceId"
        HAVING count(*) > 1
      ) duplicates
    `,
  },
  {
    code: "staffServiceVariantServiceMismatch",
    sql: `
      SELECT count(*)::int AS count
      FROM "StaffServiceVariant" sv
      JOIN "StaffService" ss ON ss."id" = sv."staffServiceId"
      JOIN "ServiceVariant" v ON v."id" = sv."variantId"
      WHERE v."serviceId" <> ss."serviceId"
    `,
  },
  {
    code: "holdStatusInconsistent",
    sql: `
      SELECT count(*)::int AS count
      FROM "Hold" h
      WHERE (h."status" = 'released' AND h."releasedAt" IS NULL)
         OR (h."status" = 'converted' AND h."convertedAt" IS NULL)
         OR (
           h."status" = 'active'
           AND (h."releasedAt" IS NOT NULL OR h."convertedAt" IS NOT NULL)
         )
    `,
  },
  {
    code: "holdInvalidRange",
    sql: `
      SELECT count(*)::int AS count
      FROM "Hold" h
      WHERE h."startsAt" >= h."endsAt"
    `,
  },
  {
    code: "exclusiveAllocationOnNonExclusiveResource",
    sql: `
      SELECT count(*)::int AS count
      FROM "ResourceExclusiveAllocation" a
      JOIN "Resource" r ON r."id" = a."resourceId"
      WHERE r."kind" <> 'exclusive'
    `,
  },
  {
    code: "sharedUsageOnNonSharedResource",
    sql: `
      SELECT count(*)::int AS count
      FROM "ResourceSharedUsage" a
      JOIN "Resource" r ON r."id" = a."resourceId"
      WHERE r."kind" <> 'shared'
    `,
  },
  {
    code: "exclusiveAllocationOverlapActive",
    sql: `
      SELECT count(*)::int AS count
      FROM "ResourceExclusiveAllocation" a
      JOIN "ResourceExclusiveAllocation" b
        ON b."resourceId" = a."resourceId"
       AND b."id" > a."id"
      WHERE a."releasedAt" IS NULL
        AND b."releasedAt" IS NULL
        AND a."occupiedFrom" < b."occupiedUntil"
        AND b."occupiedFrom" < a."occupiedUntil"
    `,
  },
  {
    code: "resourceExclusiveAllocationInvalidRange",
    sql: `
      SELECT count(*)::int AS count
      FROM "ResourceExclusiveAllocation" a
      WHERE a."occupiedFrom" >= a."occupiedUntil"
    `,
  },
  {
    code: "resourceSharedUsageInvalidValues",
    sql: `
      SELECT count(*)::int AS count
      FROM "ResourceSharedUsage" a
      WHERE a."startsAt" >= a."endsAt" OR a."quantity" <= 0
    `,
  },
  {
    code: "groupSessionSeatSessionMismatch",
    sql: `
      SELECT count(*)::int AS count
      FROM "GroupSessionSeat" s
      JOIN "GroupSessionEnrollment" e ON e."id" = s."enrollmentId"
      WHERE s."sessionId" <> e."sessionId"
    `,
  },
  {
    code: "groupSessionSeatCountMismatch",
    sql: `
      SELECT count(*)::int AS count
      FROM "GroupSessionEnrollment" e
      JOIN LATERAL (
        SELECT count(*)::int AS seat_count
        FROM "GroupSessionSeat" s
        WHERE s."enrollmentId" = e."id"
      ) x ON true
      WHERE x.seat_count <> e."seatsCount"
    `,
  },
  {
    code: "groupSessionOverbooked",
    sql: `
      SELECT count(*)::int AS count
      FROM "GroupSession" gs
      JOIN LATERAL (
        SELECT count(*)::int AS occupied
        FROM "GroupSessionSeat" s
        WHERE s."sessionId" = gs."id"
          AND s."status" IN ('held', 'booked', 'attended', 'no_show')
      ) x ON true
      WHERE x.occupied > gs."capacityMax"
    `,
  },
  {
    code: "seriesTooManyBookings",
    sql: `
      SELECT count(*)::int AS count
      FROM "Series" s
      JOIN LATERAL (
        SELECT count(*)::int AS booking_count
        FROM "Booking" b
        WHERE b."seriesId" = s."id"
      ) x ON true
      WHERE x.booking_count > s."maxOccurrences"
    `,
  },
  {
    code: "waitlistEntryConvertedWithoutBooking",
    sql: `
      SELECT count(*)::int AS count
      FROM "WaitlistEntry" w
      WHERE w."status" = 'converted'
        AND w."targetType" <> 'group_session'
        AND w."convertedBookingId" IS NULL
    `,
  },
  {
    code: "waitlistOfferSessionMismatch",
    sql: `
      SELECT count(*)::int AS count
      FROM "WaitlistOffer" o
      JOIN "WaitlistEntry" w ON w."id" = o."entryId"
      WHERE o."sessionId" IS NOT NULL
        AND w."sessionId" IS NOT NULL
        AND o."sessionId" <> w."sessionId"
    `,
  },
];

const WARNING_CHECKS: Array<{ code: string; sql: string }> = [
  {
    code: "activeHoldPastExpiry",
    sql: `
      SELECT count(*)::int AS count
      FROM "Hold" h
      WHERE h."status" = 'active' AND h."expiresAt" <= NOW()
    `,
  },
  {
    code: "pendingBookingPastExpiry",
    sql: `
      SELECT count(*)::int AS count
      FROM "Booking" b
      WHERE b."commercialStatus" = 'pending'
        AND b."pendingExpiresAt" IS NOT NULL
        AND b."pendingExpiresAt" <= NOW()
    `,
  },
  {
    code: "pendingGroupSessionEnrollmentPastExpiry",
    sql: `
      SELECT count(*)::int AS count
      FROM "GroupSessionEnrollment" e
      WHERE e."status" = 'pending'
        AND e."holdExpiresAt" IS NOT NULL
        AND e."holdExpiresAt" <= NOW()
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

async function sumOf(
  db: MigrationVerificationQueryable,
  sql: string,
): Promise<number> {
  const result = await db.query(sql);
  const value = result.rows[0]?.sum;
  return Number(value ?? 0);
}

/**
 * Verifica el esquema limpio 1.0 y sus invariantes sobre cualquier conexión
 * PostgreSQL con la línea base aplicada. No lee ni imprime PII: solo cuenta
 * filas y nombres estructurales.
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
    bookingPriceCents: await sumOf(
      db,
      `SELECT COALESCE(SUM("priceCents"), 0)::bigint AS sum FROM "Booking"`,
    ),
    bookingItemPriceCents: await sumOf(
      db,
      `SELECT COALESCE(SUM("priceCents"), 0)::bigint AS sum FROM "BookingItem"`,
    ),
    nonCancelledBookingItemPriceCents: await sumOf(
      db,
      `SELECT COALESCE(SUM("priceCents"), 0)::bigint AS sum
       FROM "BookingItem" WHERE "fulfillment" <> 'cancelled'`,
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
  const columnNames = await existingNames(
    db,
    `SELECT table_name || '.' || column_name AS name
     FROM information_schema.columns
     WHERE table_schema = current_schema()`,
  );
  const tableNames = await existingNames(
    db,
    `SELECT table_name
     FROM information_schema.tables
     WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'`,
  );
  const enumNames = await existingNames(
    db,
    `SELECT t.typname
     FROM pg_type t
     JOIN pg_namespace n ON n.oid = t.typnamespace
     WHERE n.nspname = current_schema() AND t.typtype = 'e'`,
  );
  const enumValueNames = await existingNames(
    db,
    `SELECT t.typname || '.' || e.enumlabel AS name
     FROM pg_enum e
     JOIN pg_type t ON t.oid = e.enumtypid
     JOIN pg_namespace n ON n.oid = t.typnamespace
     WHERE n.nspname = current_schema()`,
  );
  const functionNames = await existingNames(
    db,
    `SELECT p.proname
     FROM pg_proc p
     JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = current_schema()`,
  );

  const constraints = {
    missingConstraints: REQUIRED_CONSTRAINTS.filter(
      (name) => !constraintNames.has(name),
    ),
    missingIndexes: REQUIRED_INDEXES.filter((name) => !indexNames.has(name)),
    missingTriggers: REQUIRED_TRIGGERS.filter((name) => !triggerNames.has(name)),
  };

  const issues: MigrationVerificationIssue[] = [];
  const warnings: MigrationVerificationIssue[] = [];

  // Guardas de ausencia de legacy.
  for (const { table, column } of LEGACY_COLUMNS) {
    const name = `${table}.${column}`;
    if (columnNames.has(name)) {
      issues.push({ code: `legacyColumn:${name}`, count: 1 });
    }
  }
  for (const name of LEGACY_TABLES) {
    if (tableNames.has(name)) {
      issues.push({ code: `legacyTable:${name}`, count: 1 });
    }
  }
  for (const name of LEGACY_ENUMS) {
    if (enumNames.has(name)) {
      issues.push({ code: `legacyEnum:${name}`, count: 1 });
    }
  }
  for (const { type, value } of LEGACY_ENUM_VALUES) {
    const name = `${type}.${value}`;
    if (enumValueNames.has(name)) {
      issues.push({ code: `legacyEnumValue:${name}`, count: 1 });
    }
  }
  for (const name of LEGACY_TRIGGERS) {
    if (triggerNames.has(name)) {
      issues.push({ code: `legacyTrigger:${name}`, count: 1 });
    }
  }
  for (const name of LEGACY_FUNCTIONS) {
    if (functionNames.has(name)) {
      issues.push({ code: `legacyFunction:${name}`, count: 1 });
    }
  }
  for (const name of LEGACY_CONSTRAINTS) {
    if (constraintNames.has(name)) {
      issues.push({ code: `legacyConstraint:${name}`, count: 1 });
    }
  }
  for (const name of LEGACY_INDEXES) {
    if (indexNames.has(name)) {
      issues.push({ code: `legacyIndex:${name}`, count: 1 });
    }
  }

  // Semillas RBAC.
  const builtInRoles = await existingNames(
    db,
    `SELECT "key" FROM "Role" WHERE "builtIn" = true`,
  );
  for (const role of REQUIRED_ROLES) {
    if (!builtInRoles.has(role)) {
      issues.push({ code: `missingRole:${role}`, count: 1 });
    }
  }
  const rolePermissionNames = await existingNames(
    db,
    `SELECT "roleKey" || '.' || "permission" AS name FROM "RolePermission"`,
  );
  for (const [role, permissions] of Object.entries(REQUIRED_ROLE_PERMISSIONS)) {
    for (const permission of permissions) {
      if (!rolePermissionNames.has(`${role}.${permission}`)) {
        issues.push({
          code: `missingRolePermission:${role}.${permission}`,
          count: 1,
        });
      }
    }
  }

  for (const check of DATA_CHECKS) {
    const count = await numberOf(db, check.sql);
    if (count > 0) issues.push({ code: check.code, count });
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

  for (const check of WARNING_CHECKS) {
    const count = await numberOf(db, check.sql);
    if (count > 0) warnings.push({ code: check.code, count });
  }

  return {
    ok: issues.length === 0,
    checkedAt: new Date().toISOString(),
    counts,
    sums,
    constraints,
    issues,
    warnings,
  };
}
