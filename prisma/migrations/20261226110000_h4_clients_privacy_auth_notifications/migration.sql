-- H4: clients, privacy, auth and notifications (additive expand migration).
-- Adds public booking mode, MFA/session policy, customer locale, privacy
-- requests/retention/consents, internal notifications/templates/reminders,
-- configurable custom fields, CSV import/export staging and Better Auth 2FA.

CREATE TYPE "PublicBookingMode" AS ENUM ('guests', 'registered', 'both');
CREATE TYPE "CustomFieldType" AS ENUM ('text', 'number', 'date', 'boolean', 'select');
CREATE TYPE "ConsentPurpose" AS ENUM ('service', 'marketing', 'cookies');
CREATE TYPE "PrivacyRequestType" AS ENUM ('export', 'rectification', 'erasure', 'anonymization', 'access', 'portability');
CREATE TYPE "PrivacyRequestStatus" AS ENUM ('pending', 'review', 'approved', 'rejected', 'executing', 'completed', 'cancelled');
CREATE TYPE "NotificationChannel" AS ENUM ('email', 'in_app');
CREATE TYPE "NotificationReminderScope" AS ENUM ('business', 'service');
CREATE TYPE "NotificationPreferenceCategory" AS ENUM ('service', 'marketing', 'security');
CREATE TYPE "CustomerContactVerificationChannel" AS ENUM ('email', 'sms');
CREATE TYPE "CustomerContactVerificationPurpose" AS ENUM ('verify_email', 'verify_phone', 'change_email', 'change_phone');

-- Expand existing tables for H4 (safe defaults, no backfill needed).
ALTER TABLE "BusinessSettings"
  ADD COLUMN "publicBookingMode" "PublicBookingMode" NOT NULL DEFAULT 'both',
  ADD COLUMN "allowThirdPartyBookings" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "requireMfa" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "stepUpMinutes" INTEGER NOT NULL DEFAULT 15,
  ADD COLUMN "maxConcurrentSessions" INTEGER NOT NULL DEFAULT 10,
  ADD COLUMN "sessionMaxAgeDays" INTEGER NOT NULL DEFAULT 7;
ALTER TABLE "BusinessSettings"
  ADD CONSTRAINT "BusinessSettings_h4_values" CHECK (
    "stepUpMinutes" BETWEEN 1 AND 1440
    AND "maxConcurrentSessions" BETWEEN 1 AND 100
    AND "sessionMaxAgeDays" BETWEEN 1 AND 365
  );

ALTER TABLE "User"
  ADD COLUMN "locale" TEXT,
  ADD COLUMN "twoFactorEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Session" ADD COLUMN "lastActiveAt" TIMESTAMPTZ(3);
ALTER TABLE "Customer" ADD COLUMN "locale" TEXT;

CREATE TABLE "twoFactor" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "secret" TEXT NOT NULL,
  "backupCodes" TEXT NOT NULL,
  "verified" BOOLEAN NOT NULL DEFAULT true,
  "failedVerificationCount" INTEGER NOT NULL DEFAULT 0,
  "lockedUntil" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "twoFactor_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "twoFactor_valid_values" CHECK (
    "failedVerificationCount" >= 0
    AND length(btrim("userId")) > 0
    AND length("secret") > 0
    AND length("backupCodes") > 0
  )
);
CREATE INDEX "twoFactor_userId_idx" ON "twoFactor"("userId");

CREATE TABLE "CustomFieldDefinition" (
  "id" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "label" JSONB NOT NULL DEFAULT '{}',
  "type" "CustomFieldType" NOT NULL,
  "options" JSONB NOT NULL DEFAULT '[]',
  "required" BOOLEAN NOT NULL DEFAULT false,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "archivedAt" TIMESTAMPTZ(3),
  "visibleToCustomer" BOOLEAN NOT NULL DEFAULT false,
  "displayOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "CustomFieldDefinition_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CustomFieldDefinition_valid_values" CHECK (
    length(btrim("key")) > 0
    AND "displayOrder" >= 0
    AND jsonb_typeof("label") = 'object'
    AND jsonb_typeof("options") = 'array'
  )
);
CREATE UNIQUE INDEX "CustomFieldDefinition_key_key" ON "CustomFieldDefinition"("key");
CREATE INDEX "CustomFieldDefinition_active_displayOrder_idx" ON "CustomFieldDefinition"("active", "displayOrder");

CREATE TABLE "CustomerCustomFieldValue" (
  "id" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "definitionId" TEXT NOT NULL,
  "value" JSONB NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "CustomerCustomFieldValue_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CustomerCustomFieldValue_valid_values" CHECK (
    jsonb_typeof("value") IN ('string', 'number', 'boolean', 'null')
  )
);
CREATE UNIQUE INDEX "CustomerCustomFieldValue_customerId_definitionId_key" ON "CustomerCustomFieldValue"("customerId", "definitionId");
CREATE INDEX "CustomerCustomFieldValue_definitionId_idx" ON "CustomerCustomFieldValue"("definitionId");

CREATE TABLE "ConsentDefinition" (
  "id" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "purpose" "ConsentPurpose" NOT NULL,
  "version" TEXT NOT NULL,
  "title" JSONB NOT NULL DEFAULT '{}',
  "body" JSONB NOT NULL DEFAULT '{}',
  "required" BOOLEAN NOT NULL DEFAULT false,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "ConsentDefinition_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ConsentDefinition_valid_values" CHECK (
    length(btrim("slug")) > 0
    AND length(btrim("version")) > 0
    AND jsonb_typeof("title") = 'object'
    AND jsonb_typeof("body") = 'object'
  )
);
CREATE UNIQUE INDEX "ConsentDefinition_slug_key" ON "ConsentDefinition"("slug");

CREATE TABLE "CustomerConsent" (
  "id" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "definitionId" TEXT NOT NULL,
  "version" TEXT NOT NULL,
  "granted" BOOLEAN NOT NULL,
  "source" TEXT NOT NULL DEFAULT 'panel',
  "evidence" JSONB NOT NULL DEFAULT '{}',
  "acceptedAt" TIMESTAMPTZ(3),
  "withdrawnAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "CustomerConsent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CustomerConsent_valid_values" CHECK (
    length(btrim("version")) > 0
    AND length(btrim("source")) > 0
    AND jsonb_typeof("evidence") = 'object'
    AND ("withdrawnAt" IS NULL OR "acceptedAt" IS NULL OR "withdrawnAt" >= "acceptedAt")
  )
);
CREATE INDEX "CustomerConsent_customerId_definitionId_version_idx" ON "CustomerConsent"("customerId", "definitionId", "version");

CREATE TABLE "CustomerPreference" (
  "id" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "locale" TEXT,
  "channelEmail" BOOLEAN NOT NULL DEFAULT true,
  "channelInApp" BOOLEAN NOT NULL DEFAULT true,
  "remindersEnabled" BOOLEAN NOT NULL DEFAULT true,
  "securityAlerts" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "CustomerPreference_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CustomerPreference_customerId_key" ON "CustomerPreference"("customerId");

CREATE TABLE "BookingBeneficiary" (
  "id" TEXT NOT NULL,
  "bookingId" TEXT NOT NULL,
  "firstName" TEXT NOT NULL,
  "lastName" TEXT NOT NULL,
  "email" TEXT,
  "phone" TEXT,
  "verifiedAt" TIMESTAMPTZ(3),
  "accessTokenHash" TEXT,
  "accessExpiresAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "BookingBeneficiary_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BookingBeneficiary_valid_values" CHECK (
    length(btrim("firstName")) > 0
    AND length(btrim("lastName")) > 0
    AND ("email" IS NULL OR (length(btrim("email")) > 0 AND position('@' in "email") > 1))
    AND ("phone" IS NULL OR length(btrim("phone")) > 0)
    AND ("accessTokenHash" IS NULL OR "accessExpiresAt" IS NOT NULL)
  )
);
CREATE UNIQUE INDEX "BookingBeneficiary_bookingId_key" ON "BookingBeneficiary"("bookingId");
CREATE UNIQUE INDEX "BookingBeneficiary_accessTokenHash_key" ON "BookingBeneficiary"("accessTokenHash");
CREATE INDEX "BookingBeneficiary_bookingId_idx" ON "BookingBeneficiary"("bookingId");

CREATE TABLE "CustomerContactVerification" (
  "id" TEXT NOT NULL,
  "contactId" TEXT NOT NULL,
  "channel" "CustomerContactVerificationChannel" NOT NULL,
  "purpose" "CustomerContactVerificationPurpose" NOT NULL,
  "codeHash" TEXT,
  "tokenHash" TEXT,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "maxAttempts" INTEGER NOT NULL DEFAULT 5,
  "consumedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "CustomerContactVerification_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CustomerContactVerification_valid_values" CHECK (
    "attempts" >= 0
    AND "maxAttempts" > 0
    AND ("codeHash" IS NULL OR length(btrim("codeHash")) > 0)
    AND ("tokenHash" IS NULL OR length(btrim("tokenHash")) > 0)
    AND ("codeHash" IS NOT NULL OR "tokenHash" IS NOT NULL)
  )
);
CREATE UNIQUE INDEX "CustomerContactVerification_tokenHash_key" ON "CustomerContactVerification"("tokenHash");
CREATE INDEX "CustomerContactVerification_contactId_purpose_expiresAt_idx" ON "CustomerContactVerification"("contactId", "purpose", "expiresAt");

CREATE TABLE "PrivacyRequest" (
  "id" TEXT NOT NULL,
  "customerId" TEXT,
  "requesterUserId" TEXT,
  "type" "PrivacyRequestType" NOT NULL,
  "status" "PrivacyRequestStatus" NOT NULL DEFAULT 'pending',
  "reason" TEXT NOT NULL,
  "legalBasis" TEXT,
  "legalHold" BOOLEAN NOT NULL DEFAULT false,
  "legalHoldReason" TEXT,
  "reviewNote" TEXT,
  "resolution" TEXT,
  "metadata" JSONB NOT NULL DEFAULT '{}',
  "idempotencyKey" TEXT,
  "requestedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewedByUserId" TEXT,
  "reviewedAt" TIMESTAMPTZ(3),
  "approvedByUserId" TEXT,
  "approvedAt" TIMESTAMPTZ(3),
  "executedByUserId" TEXT,
  "executedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "PrivacyRequest_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PrivacyRequest_valid_values" CHECK (
    length(btrim("reason")) > 0
    AND jsonb_typeof("metadata") = 'object'
    AND (
      NOT "legalHold"
      OR ("legalHoldReason" IS NOT NULL AND length(btrim("legalHoldReason")) > 0)
    )
  )
);
CREATE UNIQUE INDEX "PrivacyRequest_idempotencyKey_key" ON "PrivacyRequest"("idempotencyKey");
CREATE INDEX "PrivacyRequest_customerId_status_idx" ON "PrivacyRequest"("customerId", "status");
CREATE INDEX "PrivacyRequest_status_createdAt_idx" ON "PrivacyRequest"("status", "createdAt");
CREATE INDEX "PrivacyRequest_type_status_idx" ON "PrivacyRequest"("type", "status");

CREATE TABLE "PrivacyRequestEvent" (
  "id" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "actorUserId" TEXT,
  "note" TEXT,
  "metadata" JSONB NOT NULL DEFAULT '{}',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PrivacyRequestEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PrivacyRequestEvent_valid_values" CHECK (
    length(btrim("type")) > 0
    AND jsonb_typeof("metadata") = 'object'
  )
);
CREATE INDEX "PrivacyRequestEvent_requestId_createdAt_idx" ON "PrivacyRequestEvent"("requestId", "createdAt");

CREATE TABLE "AnonymizationRecord" (
  "id" TEXT NOT NULL,
  "customerId" TEXT,
  "requestId" TEXT,
  "actorUserId" TEXT,
  "scope" JSONB NOT NULL DEFAULT '{}',
  "fields" JSONB NOT NULL DEFAULT '[]',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reappliedAt" TIMESTAMPTZ(3),
  CONSTRAINT "AnonymizationRecord_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AnonymizationRecord_valid_values" CHECK (
    jsonb_typeof("scope") = 'object'
    AND jsonb_typeof("fields") = 'array'
  )
);
CREATE INDEX "AnonymizationRecord_customerId_idx" ON "AnonymizationRecord"("customerId");

CREATE TABLE "RetentionPolicy" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "scope" TEXT NOT NULL,
  "retentionDays" INTEGER NOT NULL,
  "action" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "legalHoldAware" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "RetentionPolicy_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RetentionPolicy_valid_values" CHECK (
    length(btrim("name")) > 0
    AND length(btrim("scope")) > 0
    AND "retentionDays" > 0
    AND length(btrim("action")) > 0
  )
);
CREATE INDEX "RetentionPolicy_scope_enabled_idx" ON "RetentionPolicy"("scope", "enabled");

CREATE TABLE "RetentionRun" (
  "id" TEXT NOT NULL,
  "policyId" TEXT,
  "mode" TEXT NOT NULL,
  "cutoff" TIMESTAMPTZ(3),
  "counts" JSONB NOT NULL DEFAULT '{}',
  "report" JSONB NOT NULL DEFAULT '{}',
  "actorUserId" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RetentionRun_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RetentionRun_valid_values" CHECK (
    length(btrim("mode")) > 0
    AND jsonb_typeof("counts") = 'object'
    AND jsonb_typeof("report") = 'object'
  )
);
CREATE INDEX "RetentionRun_mode_createdAt_idx" ON "RetentionRun"("mode", "createdAt");

CREATE TABLE "NotificationTemplate" (
  "id" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "locale" TEXT NOT NULL,
  "channel" "NotificationChannel" NOT NULL DEFAULT 'email',
  "subject" TEXT NOT NULL,
  "bodyText" TEXT NOT NULL,
  "bodyHtml" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "updatedByUserId" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "NotificationTemplate_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "NotificationTemplate_valid_values" CHECK (
    length(btrim("key")) > 0
    AND length(btrim("locale")) > 0
    AND "version" >= 1
  )
);
CREATE UNIQUE INDEX "NotificationTemplate_key_locale_channel_key" ON "NotificationTemplate"("key", "locale", "channel");
CREATE INDEX "NotificationTemplate_channel_locale_idx" ON "NotificationTemplate"("channel", "locale");

CREATE TABLE "NotificationTemplateVersion" (
  "id" TEXT NOT NULL,
  "templateKey" TEXT NOT NULL,
  "locale" TEXT NOT NULL,
  "channel" "NotificationChannel" NOT NULL,
  "version" INTEGER NOT NULL,
  "subject" TEXT NOT NULL,
  "bodyText" TEXT NOT NULL,
  "bodyHtml" TEXT,
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "NotificationTemplateVersion_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "NotificationTemplateVersion_valid_values" CHECK (
    length(btrim("templateKey")) > 0
    AND length(btrim("locale")) > 0
    AND "version" >= 1
  )
);
CREATE UNIQUE INDEX "NotificationTemplateVersion_templateKey_locale_channel_vers_key" ON "NotificationTemplateVersion"("templateKey", "locale", "channel", "version");

CREATE TABLE "NotificationReminderRule" (
  "id" TEXT NOT NULL,
  "scope" "NotificationReminderScope" NOT NULL DEFAULT 'business',
  "serviceId" TEXT,
  "offsetMinutes" INTEGER NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "essential" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "NotificationReminderRule_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "NotificationReminderRule_valid_values" CHECK (
    "offsetMinutes" > 0
    AND (
      ("scope" = 'business' AND "serviceId" IS NULL)
      OR ("scope" = 'service' AND "serviceId" IS NOT NULL)
    )
  )
);
CREATE INDEX "NotificationReminderRule_scope_serviceId_enabled_idx" ON "NotificationReminderRule"("scope", "serviceId", "enabled");

CREATE TABLE "NotificationPreference" (
  "id" TEXT NOT NULL,
  "customerId" TEXT,
  "userId" TEXT,
  "category" "NotificationPreferenceCategory" NOT NULL,
  "channel" "NotificationChannel" NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "NotificationPreference_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "NotificationPreference_valid_values" CHECK (
    ("customerId" IS NOT NULL AND "userId" IS NULL)
    OR ("customerId" IS NULL AND "userId" IS NOT NULL)
  )
);
CREATE INDEX "NotificationPreference_customerId_category_channel_idx" ON "NotificationPreference"("customerId", "category", "channel");
CREATE INDEX "NotificationPreference_userId_category_channel_idx" ON "NotificationPreference"("userId", "category", "channel");

CREATE TABLE "InternalNotification" (
  "id" TEXT NOT NULL,
  "userId" TEXT,
  "customerId" TEXT,
  "bookingId" TEXT,
  "kind" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "metadata" JSONB NOT NULL DEFAULT '{}',
  "dedupeKey" TEXT,
  "readAt" TIMESTAMPTZ(3),
  "dismissedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InternalNotification_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "InternalNotification_valid_values" CHECK (
    length(btrim("kind")) > 0
    AND length(btrim("title")) > 0
    AND jsonb_typeof("metadata") = 'object'
  )
);
CREATE UNIQUE INDEX "InternalNotification_dedupeKey_key" ON "InternalNotification"("dedupeKey");
CREATE INDEX "InternalNotification_userId_readAt_createdAt_idx" ON "InternalNotification"("userId", "readAt", "createdAt");
CREATE INDEX "InternalNotification_customerId_readAt_createdAt_idx" ON "InternalNotification"("customerId", "readAt", "createdAt");

CREATE TABLE "CsvImportJob" (
  "id" TEXT NOT NULL,
  "actorUserId" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'customer',
  "filename" TEXT NOT NULL,
  "fileHash" TEXT NOT NULL,
  "fileSize" INTEGER NOT NULL,
  "rowCount" INTEGER NOT NULL,
  "mode" TEXT NOT NULL DEFAULT 'partial',
  "status" TEXT NOT NULL DEFAULT 'preview',
  "mapping" JSONB NOT NULL DEFAULT '{}',
  "summary" JSONB NOT NULL DEFAULT '{}',
  "idempotencyKey" TEXT,
  "expiresAt" TIMESTAMPTZ(3),
  "confirmedAt" TIMESTAMPTZ(3),
  "completedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "CsvImportJob_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CsvImportJob_valid_values" CHECK (
    length(btrim("kind")) > 0
    AND length(btrim("filename")) > 0
    AND length(btrim("fileHash")) > 0
    AND "fileSize" >= 0
    AND "rowCount" >= 0
    AND length(btrim("mode")) > 0
    AND length(btrim("status")) > 0
    AND jsonb_typeof("mapping") = 'object'
    AND jsonb_typeof("summary") = 'object'
  )
);
CREATE UNIQUE INDEX "CsvImportJob_idempotencyKey_key" ON "CsvImportJob"("idempotencyKey");
CREATE INDEX "CsvImportJob_actorUserId_createdAt_idx" ON "CsvImportJob"("actorUserId", "createdAt");
CREATE INDEX "CsvImportJob_status_expiresAt_idx" ON "CsvImportJob"("status", "expiresAt");

CREATE TABLE "CsvImportRow" (
  "id" TEXT NOT NULL,
  "jobId" TEXT NOT NULL,
  "rowNumber" INTEGER NOT NULL,
  "rowHash" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "errorCodes" JSONB NOT NULL DEFAULT '[]',
  "errorMessage" TEXT,
  "duplicateOfCustomerId" TEXT,
  "customerId" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CsvImportRow_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CsvImportRow_valid_values" CHECK (
    "rowNumber" >= 1
    AND length(btrim("rowHash")) > 0
    AND length(btrim("status")) > 0
    AND jsonb_typeof("errorCodes") = 'array'
  )
);
CREATE UNIQUE INDEX "CsvImportRow_jobId_rowNumber_key" ON "CsvImportRow"("jobId", "rowNumber");
CREATE INDEX "CsvImportRow_jobId_status_idx" ON "CsvImportRow"("jobId", "status");

CREATE TABLE "CsvExportToken" (
  "id" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "actorUserId" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'customer',
  "columns" JSONB NOT NULL DEFAULT '[]',
  "filters" JSONB NOT NULL DEFAULT '{}',
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "revokedAt" TIMESTAMPTZ(3),
  "consumedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CsvExportToken_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CsvExportToken_valid_values" CHECK (
    length(btrim("tokenHash")) > 0
    AND length(btrim("actorUserId")) > 0
    AND length(btrim("kind")) > 0
    AND jsonb_typeof("columns") = 'array'
    AND jsonb_typeof("filters") = 'object'
  )
);
CREATE UNIQUE INDEX "CsvExportToken_tokenHash_key" ON "CsvExportToken"("tokenHash");
CREATE INDEX "CsvExportToken_expiresAt_idx" ON "CsvExportToken"("expiresAt");

ALTER TABLE "twoFactor"
  ADD CONSTRAINT "twoFactor_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CustomerCustomFieldValue"
  ADD CONSTRAINT "CustomerCustomFieldValue_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "CustomerCustomFieldValue_definitionId_fkey" FOREIGN KEY ("definitionId") REFERENCES "CustomFieldDefinition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CustomerConsent"
  ADD CONSTRAINT "CustomerConsent_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "CustomerConsent_definitionId_fkey" FOREIGN KEY ("definitionId") REFERENCES "ConsentDefinition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CustomerPreference"
  ADD CONSTRAINT "CustomerPreference_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "BookingBeneficiary"
  ADD CONSTRAINT "BookingBeneficiary_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CustomerContactVerification"
  ADD CONSTRAINT "CustomerContactVerification_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "CustomerContact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PrivacyRequest"
  ADD CONSTRAINT "PrivacyRequest_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "PrivacyRequest_requesterUserId_fkey" FOREIGN KEY ("requesterUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "PrivacyRequest_reviewedByUserId_fkey" FOREIGN KEY ("reviewedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "PrivacyRequest_approvedByUserId_fkey" FOREIGN KEY ("approvedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "PrivacyRequest_executedByUserId_fkey" FOREIGN KEY ("executedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "PrivacyRequestEvent"
  ADD CONSTRAINT "PrivacyRequestEvent_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "PrivacyRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AnonymizationRecord"
  ADD CONSTRAINT "AnonymizationRecord_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "AnonymizationRecord_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "PrivacyRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "RetentionRun"
  ADD CONSTRAINT "RetentionRun_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "RetentionPolicy"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "NotificationTemplateVersion"
  ADD CONSTRAINT "NotificationTemplateVersion_templateKey_locale_channel_fkey" FOREIGN KEY ("templateKey", "locale", "channel") REFERENCES "NotificationTemplate"("key", "locale", "channel") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "NotificationReminderRule"
  ADD CONSTRAINT "NotificationReminderRule_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "NotificationPreference"
  ADD CONSTRAINT "NotificationPreference_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "NotificationPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "InternalNotification"
  ADD CONSTRAINT "InternalNotification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "InternalNotification_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "InternalNotification_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "CsvImportJob"
  ADD CONSTRAINT "CsvImportJob_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CsvImportRow"
  ADD CONSTRAINT "CsvImportRow_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "CsvImportJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
