-- BC-LIFE-01: explicit lifecycle execution fields, pending expiry, policy
-- snapshot and configurable no-show tolerance/pending expiry.

ALTER TYPE "BookingStatus" ADD VALUE IF NOT EXISTS 'interrupted';
ALTER TYPE "BookingStatus" ADD VALUE IF NOT EXISTS 'expired';

ALTER TABLE "Booking"
  ADD COLUMN "actualStartedAt" TIMESTAMPTZ(3),
  ADD COLUMN "actualEndedAt" TIMESTAMPTZ(3),
  ADD COLUMN "interruptedAt" TIMESTAMPTZ(3),
  ADD COLUMN "interruptionReason" TEXT,
  ADD COLUMN "pendingExpiresAt" TIMESTAMPTZ(3),
  ADD COLUMN "expiredAt" TIMESTAMPTZ(3),
  ADD COLUMN "policySnapshot" JSONB;

CREATE INDEX "Booking_status_pendingExpiresAt_idx"
  ON "Booking"("status", "pendingExpiresAt");

ALTER TABLE "Booking"
  ADD CONSTRAINT "Booking_lifecycle_values" CHECK (
    "actualEndedAt" IS NULL
    OR "actualStartedAt" IS NULL
    OR "actualEndedAt" >= "actualStartedAt"
  );

ALTER TABLE "BusinessSettings"
  ADD COLUMN "noShowToleranceMinutes" INTEGER NOT NULL DEFAULT 15,
  ADD COLUMN "pendingExpiryMinutes" INTEGER NOT NULL DEFAULT 30;

ALTER TABLE "BusinessSettings"
  ADD CONSTRAINT "BusinessSettings_lifecycle_values" CHECK (
    "noShowToleranceMinutes" BETWEEN 0 AND 10080
    AND "pendingExpiryMinutes" BETWEEN 1 AND 10080
  );
