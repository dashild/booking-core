-- BC-SEC-02: shared customer contacts (non-unique phones), block online
-- bookings granularly with audit, and backfill existing customer contacts.

DROP INDEX IF EXISTS "Customer_phone_key";
CREATE INDEX "Customer_phone_idx" ON "Customer"("phone");
CREATE INDEX "Customer_email_idx" ON "Customer"("email");

ALTER TABLE "Customer"
  ADD COLUMN "onlineBookingBlocked" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "onlineBookingBlockedUntil" TIMESTAMPTZ(3),
  ADD COLUMN "onlineBookingBlockReason" TEXT,
  ADD COLUMN "onlineBookingBlockedAt" TIMESTAMPTZ(3),
  ADD COLUMN "onlineBookingBlockedById" TEXT;

CREATE TYPE "CustomerContactType" AS ENUM ('phone', 'email');
CREATE TYPE "CustomerBlockAction" AS ENUM ('blocked', 'unblocked');

CREATE TABLE "CustomerContact" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "type" "CustomerContactType" NOT NULL,
    "value" TEXT NOT NULL,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "verifiedAt" TIMESTAMPTZ(3),
    "verificationSource" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CustomerContact_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CustomerBlockEvent" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "action" "CustomerBlockAction" NOT NULL,
    "reason" TEXT,
    "until" TIMESTAMPTZ(3),
    "actorUserId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerBlockEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CustomerContact_customerId_type_value_key"
  ON "CustomerContact"("customerId", "type", "value");
CREATE INDEX "CustomerContact_type_value_idx" ON "CustomerContact"("type", "value");
CREATE UNIQUE INDEX "CustomerContact_one_primary_per_type_idx"
  ON "CustomerContact"("customerId", "type") WHERE "isPrimary";

CREATE INDEX "CustomerBlockEvent_customerId_createdAt_idx"
  ON "CustomerBlockEvent"("customerId", "createdAt");

ALTER TABLE "CustomerContact"
  ADD CONSTRAINT "CustomerContact_customerId_fkey"
  FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CustomerBlockEvent"
  ADD CONSTRAINT "CustomerBlockEvent_customerId_fkey"
  FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Backfill primary contacts from legacy Customer.phone/email.
INSERT INTO "CustomerContact"
  ("id", "customerId", "type", "value", "isPrimary", "createdAt", "updatedAt")
SELECT
  'cc-' || substr(md5(c."id" || ':phone'), 1, 24),
  c."id",
  'phone'::"CustomerContactType",
  c."phone",
  true,
  NOW(),
  NOW()
FROM "Customer" c
WHERE c."phone" <> '';

INSERT INTO "CustomerContact"
  ("id", "customerId", "type", "value", "isPrimary", "createdAt", "updatedAt")
SELECT
  'cc-' || substr(md5(c."id" || ':email'), 1, 24),
  c."id",
  'email'::"CustomerContactType",
  lower(trim(c."email")),
  true,
  NOW(),
  NOW()
FROM "Customer" c
WHERE c."email" IS NOT NULL AND trim(c."email") <> ''
ON CONFLICT ("customerId", "type", "value") DO NOTHING;

-- Keep the normalized primary contacts in sync for every write path
-- (panel forms, CSV import, domain actions and direct Prisma updates).
CREATE OR REPLACE FUNCTION sync_customer_primary_contacts() RETURNS trigger AS $$
DECLARE
  phone_value TEXT := btrim(NEW."phone");
  email_value TEXT := lower(btrim(COALESCE(NEW."email", '')));
BEGIN
  IF phone_value <> '' THEN
    UPDATE "CustomerContact"
      SET "isPrimary" = false, "updatedAt" = NOW()
      WHERE "customerId" = NEW."id"
        AND "type" = 'phone'
        AND "isPrimary" = true
        AND "value" <> phone_value;
    INSERT INTO "CustomerContact"
      ("id", "customerId", "type", "value", "isPrimary", "createdAt", "updatedAt")
    VALUES
      ('cc-' || substr(md5(NEW."id" || ':phone:' || phone_value), 1, 24), NEW."id", 'phone', phone_value, true, NOW(), NOW())
    ON CONFLICT ("customerId", "type", "value")
    DO UPDATE SET "isPrimary" = true, "updatedAt" = NOW();
  ELSE
    UPDATE "CustomerContact"
      SET "isPrimary" = false, "updatedAt" = NOW()
      WHERE "customerId" = NEW."id" AND "type" = 'phone' AND "isPrimary" = true;
  END IF;

  IF email_value <> '' THEN
    UPDATE "CustomerContact"
      SET "isPrimary" = false, "updatedAt" = NOW()
      WHERE "customerId" = NEW."id"
        AND "type" = 'email'
        AND "isPrimary" = true
        AND "value" <> email_value;
    INSERT INTO "CustomerContact"
      ("id", "customerId", "type", "value", "isPrimary", "createdAt", "updatedAt")
    VALUES
      ('cc-' || substr(md5(NEW."id" || ':email:' || email_value), 1, 24), NEW."id", 'email', email_value, true, NOW(), NOW())
    ON CONFLICT ("customerId", "type", "value")
    DO UPDATE SET "isPrimary" = true, "updatedAt" = NOW();
  ELSE
    UPDATE "CustomerContact"
      SET "isPrimary" = false, "updatedAt" = NOW()
      WHERE "customerId" = NEW."id" AND "type" = 'email' AND "isPrimary" = true;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "customer_primary_contacts_sync" ON "Customer";
CREATE TRIGGER "customer_primary_contacts_sync"
AFTER INSERT OR UPDATE OF "phone", "email" ON "Customer"
FOR EACH ROW EXECUTE FUNCTION sync_customer_primary_contacts();
