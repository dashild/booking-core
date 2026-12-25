-- BC-SEC-03: secure customer identity, account links, claim flows and merges.
-- Expands the model without discarding existing links, then backfills link
-- history. Legacy customer records stay `legacy_unverified` and are never
-- auto-linked by email.

CREATE TYPE "CustomerIdentityStatus" AS ENUM ('legacy_unverified', 'verified');
CREATE TYPE "CustomerAccountLinkStatus" AS ENUM ('pending', 'verified', 'revoked');
CREATE TYPE "CustomerAccountLinkMethod" AS ENUM (
  'legacy_migration',
  'registration',
  'invitation',
  'manual_verified',
  'claim_contact',
  'claim_booking',
  'claim_review',
  'merge'
);
CREATE TYPE "CustomerIdentityVerificationPurpose" AS ENUM (
  'claim_customer',
  'claim_booking',
  'merge_accounts'
);
CREATE TYPE "CustomerIdentityVerificationChannel" AS ENUM (
  'email_otp',
  'verified_booking',
  'manual_review'
);
CREATE TYPE "CustomerIdentityVerificationStatus" AS ENUM (
  'pending',
  'awaiting_review',
  'verified',
  'rejected',
  'expired',
  'cancelled'
);

ALTER TABLE "Customer"
  ADD COLUMN "identityStatus" "CustomerIdentityStatus" NOT NULL DEFAULT 'legacy_unverified',
  ADD COLUMN "mergedIntoId" TEXT,
  ADD COLUMN "mergedAt" TIMESTAMPTZ(3);

CREATE INDEX "Customer_mergedIntoId_idx" ON "Customer"("mergedIntoId");

ALTER TABLE "Customer"
  ADD CONSTRAINT "Customer_mergedIntoId_fkey"
  FOREIGN KEY ("mergedIntoId") REFERENCES "Customer"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "CustomerAccountLink" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "CustomerAccountLinkStatus" NOT NULL DEFAULT 'pending',
    "method" "CustomerAccountLinkMethod" NOT NULL,
    "evidence" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "verifiedAt" TIMESTAMPTZ(3),
    "revokedAt" TIMESTAMPTZ(3),
    "revokedByUserId" TEXT,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CustomerAccountLink_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CustomerAccountLink_customerId_status_idx"
  ON "CustomerAccountLink"("customerId", "status");
CREATE INDEX "CustomerAccountLink_userId_status_idx"
  ON "CustomerAccountLink"("userId", "status");
CREATE UNIQUE INDEX "CustomerAccountLink_one_active_per_customer_idx"
  ON "CustomerAccountLink"("customerId") WHERE "status" <> 'revoked';
CREATE UNIQUE INDEX "CustomerAccountLink_one_active_per_user_idx"
  ON "CustomerAccountLink"("userId") WHERE "status" <> 'revoked';

ALTER TABLE "CustomerAccountLink"
  ADD CONSTRAINT "CustomerAccountLink_customerId_fkey"
  FOREIGN KEY ("customerId") REFERENCES "Customer"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CustomerAccountLink"
  ADD CONSTRAINT "CustomerAccountLink_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "CustomerIdentityVerification" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "userId" TEXT,
    "bookingId" TEXT,
    "purpose" "CustomerIdentityVerificationPurpose" NOT NULL,
    "channel" "CustomerIdentityVerificationChannel" NOT NULL,
    "status" "CustomerIdentityVerificationStatus" NOT NULL DEFAULT 'pending',
    "codeHash" TEXT,
    "tokenHash" TEXT,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 5,
    "consumedAt" TIMESTAMPTZ(3),
    "requiresReview" BOOLEAN NOT NULL DEFAULT false,
    "evidence" TEXT,
    "reviewedByUserId" TEXT,
    "reviewedAt" TIMESTAMPTZ(3),
    "reviewNote" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CustomerIdentityVerification_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CustomerIdentityVerification_customerId_status_idx"
  ON "CustomerIdentityVerification"("customerId", "status");
CREATE INDEX "CustomerIdentityVerification_userId_status_idx"
  ON "CustomerIdentityVerification"("userId", "status");
CREATE INDEX "CustomerIdentityVerification_expiresAt_idx"
  ON "CustomerIdentityVerification"("expiresAt");
CREATE UNIQUE INDEX "CustomerIdentityVerification_tokenHash_key"
  ON "CustomerIdentityVerification"("tokenHash");

ALTER TABLE "CustomerIdentityVerification"
  ADD CONSTRAINT "CustomerIdentityVerification_customerId_fkey"
  FOREIGN KEY ("customerId") REFERENCES "Customer"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CustomerIdentityVerification"
  ADD CONSTRAINT "CustomerIdentityVerification_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CustomerIdentityVerification"
  ADD CONSTRAINT "CustomerIdentityVerification_bookingId_fkey"
  FOREIGN KEY ("bookingId") REFERENCES "Booking"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "CustomerMerge" (
    "id" TEXT NOT NULL,
    "sourceCustomerId" TEXT NOT NULL,
    "targetCustomerId" TEXT NOT NULL,
    "actorUserId" TEXT,
    "reason" TEXT NOT NULL,
    "absorbedUserId" TEXT,
    "idempotencyKey" TEXT,
    "summary" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerMerge_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CustomerMerge_sourceCustomerId_key"
  ON "CustomerMerge"("sourceCustomerId");
CREATE UNIQUE INDEX "CustomerMerge_idempotencyKey_key"
  ON "CustomerMerge"("idempotencyKey");
CREATE INDEX "CustomerMerge_targetCustomerId_idx"
  ON "CustomerMerge"("targetCustomerId");

ALTER TABLE "CustomerMerge"
  ADD CONSTRAINT "CustomerMerge_sourceCustomerId_fkey"
  FOREIGN KEY ("sourceCustomerId") REFERENCES "Customer"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CustomerMerge"
  ADD CONSTRAINT "CustomerMerge_targetCustomerId_fkey"
  FOREIGN KEY ("targetCustomerId") REFERENCES "Customer"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- Existing customers linked to a verified account keep their verified state.
UPDATE "Customer" c
SET "identityStatus" = 'verified'
FROM "User" u
WHERE c."userId" = u."id" AND u."emailVerified" = true;

-- Backfill link history for pre-existing customer/account pairs.
INSERT INTO "CustomerAccountLink"
  ("id", "customerId", "userId", "status", "method", "evidence", "createdAt", "verifiedAt", "updatedAt")
SELECT
  'cal-' || substr(md5(c."id" || ':' || c."userId"), 1, 24),
  c."id",
  c."userId",
  CASE WHEN u."emailVerified" THEN 'verified'::"CustomerAccountLinkStatus" ELSE 'pending'::"CustomerAccountLinkStatus" END,
  'legacy_migration'::"CustomerAccountLinkMethod",
  'migration_backfill',
  COALESCE(c."createdAt", NOW()),
  CASE WHEN u."emailVerified" THEN COALESCE(c."updatedAt", NOW()) ELSE NULL END,
  NOW()
FROM "Customer" c
JOIN "User" u ON u."id" = c."userId"
WHERE c."userId" IS NOT NULL
ON CONFLICT DO NOTHING;
