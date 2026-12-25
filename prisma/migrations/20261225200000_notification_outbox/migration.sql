-- BC-SEC-05: transactional notification outbox with claim/lease,
-- retry/backoff, supersession/versioning and DLQ.

ALTER TYPE "BookingNotificationStatus" ADD VALUE IF NOT EXISTS 'superseded';
ALTER TYPE "BookingNotificationStatus" ADD VALUE IF NOT EXISTS 'dead_letter';

ALTER TABLE "BookingNotification" RENAME TO "NotificationMessage";
ALTER TABLE "NotificationMessage" RENAME CONSTRAINT "BookingNotification_pkey" TO "NotificationMessage_pkey";
ALTER TABLE "NotificationMessage" RENAME CONSTRAINT "BookingNotification_bookingId_fkey" TO "NotificationMessage_bookingId_fkey";
ALTER INDEX "BookingNotification_dedupeKey_key" RENAME TO "NotificationMessage_dedupeKey_key";
ALTER INDEX "BookingNotification_bookingId_idx" RENAME TO "NotificationMessage_bookingId_idx";
DROP INDEX "BookingNotification_status_scheduledFor_idx";

ALTER TABLE "NotificationMessage"
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "maxAttempts" INTEGER NOT NULL DEFAULT 5,
  ADD COLUMN "lockedAt" TIMESTAMPTZ(3),
  ADD COLUMN "lockedBy" TEXT,
  ADD COLUMN "leaseExpiresAt" TIMESTAMPTZ(3),
  ADD COLUMN "lastAttemptAt" TIMESTAMPTZ(3),
  ADD COLUMN "supersededAt" TIMESTAMPTZ(3),
  ADD COLUMN "supersededByVersion" INTEGER,
  ADD COLUMN "deadLetteredAt" TIMESTAMPTZ(3);

CREATE INDEX "NotificationMessage_status_scheduledFor_leaseExpiresAt_idx"
  ON "NotificationMessage"("status", "scheduledFor", "leaseExpiresAt");
CREATE INDEX "NotificationMessage_bookingId_kind_idx"
  ON "NotificationMessage"("bookingId", "kind");
