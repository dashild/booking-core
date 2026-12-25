-- BC-FND-01: foundational booking schema (expand + honest legacy backfill).
-- Keeps legacy Booking columns for compatibility until the contract phase, while
-- adding items, staff allocations (GiST), envelope/gaps, holds, idempotency,
-- audit base and separated commercial/fulfillment statuses.

CREATE TYPE "BookingCommercialStatus" AS ENUM ('pending', 'confirmed', 'cancelled', 'expired');
CREATE TYPE "BookingFulfillmentStatus" AS ENUM ('scheduled', 'in_progress', 'completed', 'no_show', 'interrupted', 'cancelled');
CREATE TYPE "SnapshotCompleteness" AS ENUM ('complete', 'legacy_incomplete');
CREATE TYPE "HoldKind" AS ENUM ('general', 'verification', 'approval', 'waitlist_offer');
CREATE TYPE "HoldStatus" AS ENUM ('active', 'released', 'expired', 'converted');
CREATE TYPE "AuditActorType" AS ENUM ('customer', 'admin', 'staff', 'system');

ALTER TABLE "Booking"
  ADD COLUMN "commercialStatus" "BookingCommercialStatus",
  ADD COLUMN "fulfillmentStatus" "BookingFulfillmentStatus",
  ADD COLUMN "snapshotStatus" "SnapshotCompleteness" NOT NULL DEFAULT 'legacy_incomplete',
  ADD COLUMN "currency" TEXT,
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "idempotencyKey" TEXT,
  ADD COLUMN "createdByUserId" TEXT;

CREATE UNIQUE INDEX "Booking_idempotencyKey_key" ON "Booking"("idempotencyKey");
CREATE INDEX "Booking_commercialStatus_startsAt_idx" ON "Booking"("commercialStatus", "startsAt");
CREATE INDEX "Booking_fulfillmentStatus_idx" ON "Booking"("fulfillmentStatus");
CREATE INDEX "Booking_createdByUserId_idx" ON "Booking"("createdByUserId");
ALTER TABLE "Booking"
  ADD CONSTRAINT "Booking_createdByUserId_fkey"
  FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "BookingItem" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "staffId" TEXT,
    "order" INTEGER NOT NULL DEFAULT 1,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "originalStartsAt" TIMESTAMPTZ(3),
    "originalEndsAt" TIMESTAMPTZ(3),
    "actualStartedAt" TIMESTAMPTZ(3),
    "actualEndedAt" TIMESTAMPTZ(3),
    "durationMinutes" INTEGER NOT NULL,
    "bufferBeforeMinutes" INTEGER NOT NULL DEFAULT 0,
    "bufferAfterMinutes" INTEGER NOT NULL DEFAULT 0,
    "gapMinutes" INTEGER NOT NULL DEFAULT 0,
    "priceCents" INTEGER NOT NULL,
    "currency" TEXT,
    "serviceNameSnapshot" TEXT,
    "staffNameSnapshot" TEXT,
    "policySnapshot" JSONB,
    "snapshotStatus" "SnapshotCompleteness" NOT NULL DEFAULT 'legacy_incomplete',
    "fulfillment" "BookingFulfillmentStatus" NOT NULL DEFAULT 'scheduled',
    "cancelledAt" TIMESTAMPTZ(3),
    "cancellationReason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "BookingItem_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "BookingItem_valid_values" CHECK (
      "durationMinutes" > 0
      AND "priceCents" >= 0
      AND "bufferBeforeMinutes" >= 0
      AND "bufferAfterMinutes" >= 0
      AND "gapMinutes" >= 0
      AND "order" >= 1
      AND "startsAt" < "endsAt"
    )
);
CREATE UNIQUE INDEX "BookingItem_bookingId_order_key" ON "BookingItem"("bookingId", "order");
CREATE INDEX "BookingItem_staffId_startsAt_idx" ON "BookingItem"("staffId", "startsAt");
CREATE INDEX "BookingItem_serviceId_startsAt_idx" ON "BookingItem"("serviceId", "startsAt");
CREATE INDEX "BookingItem_fulfillment_idx" ON "BookingItem"("fulfillment");
ALTER TABLE "BookingItem"
  ADD CONSTRAINT "BookingItem_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "BookingItem_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "BookingItem_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "StaffAllocation" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "bookingItemId" TEXT,
    "staffId" TEXT NOT NULL,
    "occupiedFrom" TIMESTAMPTZ(3) NOT NULL,
    "occupiedUntil" TIMESTAMPTZ(3) NOT NULL,
    "releasedAt" TIMESTAMPTZ(3),
    "releaseReason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "StaffAllocation_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "StaffAllocation_valid_range" CHECK ("occupiedFrom" < "occupiedUntil")
);
CREATE INDEX "StaffAllocation_staffId_occupiedFrom_occupiedUntil_idx"
  ON "StaffAllocation"("staffId", "occupiedFrom", "occupiedUntil");
CREATE INDEX "StaffAllocation_bookingId_idx" ON "StaffAllocation"("bookingId");
CREATE INDEX "StaffAllocation_bookingItemId_idx" ON "StaffAllocation"("bookingItemId");
ALTER TABLE "StaffAllocation"
  ADD CONSTRAINT "StaffAllocation_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "StaffAllocation_bookingItemId_fkey" FOREIGN KEY ("bookingItemId") REFERENCES "BookingItem"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "StaffAllocation_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE "StaffAllocation" ADD CONSTRAINT "StaffAllocation_staff_no_overlap"
  EXCLUDE USING gist (
    "staffId" WITH =,
    tstzrange("occupiedFrom", "occupiedUntil", '[)') WITH &&
  ) WHERE ("releasedAt" IS NULL);

CREATE TABLE "BookingEnvelope" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "envelopeFrom" TIMESTAMPTZ(3) NOT NULL,
    "envelopeUntil" TIMESTAMPTZ(3) NOT NULL,
    "gapMinutes" INTEGER NOT NULL DEFAULT 0,
    "snapshotStatus" "SnapshotCompleteness" NOT NULL DEFAULT 'legacy_incomplete',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "BookingEnvelope_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "BookingEnvelope_valid_range" CHECK (
      "envelopeFrom" < "envelopeUntil" AND "gapMinutes" >= 0
    )
);
CREATE UNIQUE INDEX "BookingEnvelope_bookingId_key" ON "BookingEnvelope"("bookingId");
CREATE INDEX "BookingEnvelope_envelopeFrom_envelopeUntil_idx" ON "BookingEnvelope"("envelopeFrom", "envelopeUntil");
ALTER TABLE "BookingEnvelope"
  ADD CONSTRAINT "BookingEnvelope_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "BookingGap" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "releasedAt" TIMESTAMPTZ(3),
    "reason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "BookingGap_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "BookingGap_valid_range" CHECK ("startsAt" < "endsAt")
);
CREATE INDEX "BookingGap_bookingId_startsAt_idx" ON "BookingGap"("bookingId", "startsAt");
ALTER TABLE "BookingGap"
  ADD CONSTRAINT "BookingGap_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "Hold" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT,
    "customerId" TEXT,
    "staffId" TEXT,
    "kind" "HoldKind" NOT NULL DEFAULT 'general',
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "status" "HoldStatus" NOT NULL DEFAULT 'active',
    "releasedAt" TIMESTAMPTZ(3),
    "convertedAt" TIMESTAMPTZ(3),
    "reason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "Hold_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Hold_valid_range" CHECK ("startsAt" < "endsAt")
);
CREATE INDEX "Hold_status_expiresAt_idx" ON "Hold"("status", "expiresAt");
CREATE INDEX "Hold_staffId_startsAt_endsAt_idx" ON "Hold"("staffId", "startsAt", "endsAt");
CREATE INDEX "Hold_bookingId_idx" ON "Hold"("bookingId");
ALTER TABLE "Hold"
  ADD CONSTRAINT "Hold_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "Hold_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "Hold_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "IdempotencyRecord" (
    "id" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "actorKey" TEXT,
    "requestHash" TEXT NOT NULL,
    "resultJson" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3),
    CONSTRAINT "IdempotencyRecord_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "IdempotencyRecord_scope_key_key" ON "IdempotencyRecord"("scope", "key");
CREATE INDEX "IdempotencyRecord_expiresAt_idx" ON "IdempotencyRecord"("expiresAt");

CREATE TABLE "AuditEvent" (
    "id" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "bookingId" TEXT,
    "actorType" "AuditActorType" NOT NULL DEFAULT 'system',
    "actorUserId" TEXT,
    "actorStaffId" TEXT,
    "requestId" TEXT,
    "reason" TEXT,
    "oldValues" JSONB,
    "newValues" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AuditEvent_entityType_entityId_createdAt_idx" ON "AuditEvent"("entityType", "entityId", "createdAt");
CREATE INDEX "AuditEvent_bookingId_createdAt_idx" ON "AuditEvent"("bookingId", "createdAt");
CREATE INDEX "AuditEvent_eventType_createdAt_idx" ON "AuditEvent"("eventType", "createdAt");
ALTER TABLE "AuditEvent"
  ADD CONSTRAINT "AuditEvent_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Honest backfill: existing bookings become legacy_incomplete snapshots using
-- only facts already stored (no invented names, currency or policy).
UPDATE "Booking"
SET
  "commercialStatus" = CASE "status"
    WHEN 'pending' THEN 'pending'::"BookingCommercialStatus"
    WHEN 'confirmed' THEN 'confirmed'::"BookingCommercialStatus"
    WHEN 'in_progress' THEN 'confirmed'::"BookingCommercialStatus"
    WHEN 'completed' THEN 'confirmed'::"BookingCommercialStatus"
    WHEN 'no_show' THEN 'confirmed'::"BookingCommercialStatus"
    WHEN 'cancelled' THEN 'cancelled'::"BookingCommercialStatus"
  END,
  "fulfillmentStatus" = CASE "status"
    WHEN 'pending' THEN 'scheduled'::"BookingFulfillmentStatus"
    WHEN 'confirmed' THEN 'scheduled'::"BookingFulfillmentStatus"
    WHEN 'in_progress' THEN 'in_progress'::"BookingFulfillmentStatus"
    WHEN 'completed' THEN 'completed'::"BookingFulfillmentStatus"
    WHEN 'no_show' THEN 'no_show'::"BookingFulfillmentStatus"
    WHEN 'cancelled' THEN 'cancelled'::"BookingFulfillmentStatus"
  END;

INSERT INTO "BookingItem" (
  "id", "bookingId", "serviceId", "staffId", "order",
  "startsAt", "endsAt", "durationMinutes",
  "bufferBeforeMinutes", "bufferAfterMinutes", "gapMinutes",
  "priceCents", "currency", "serviceNameSnapshot", "staffNameSnapshot",
  "snapshotStatus", "fulfillment", "version", "createdAt", "updatedAt"
)
SELECT
  'bi-' || substr(md5(b."id"), 1, 24),
  b."id",
  b."serviceId",
  b."staffId",
  1,
  b."startsAt",
  b."endsAt",
  b."durationMinutes",
  0,
  b."bufferMinutes",
  0,
  b."priceCents",
  NULL,
  NULL,
  NULL,
  'legacy_incomplete'::"SnapshotCompleteness",
  CASE b."status"
    WHEN 'pending' THEN 'scheduled'::"BookingFulfillmentStatus"
    WHEN 'confirmed' THEN 'scheduled'::"BookingFulfillmentStatus"
    WHEN 'in_progress' THEN 'in_progress'::"BookingFulfillmentStatus"
    WHEN 'completed' THEN 'completed'::"BookingFulfillmentStatus"
    WHEN 'no_show' THEN 'no_show'::"BookingFulfillmentStatus"
    WHEN 'cancelled' THEN 'cancelled'::"BookingFulfillmentStatus"
  END,
  1,
  b."createdAt",
  b."updatedAt"
FROM "Booking" b
WHERE NOT EXISTS (
  SELECT 1 FROM "BookingItem" i WHERE i."bookingId" = b."id"
);

INSERT INTO "BookingEnvelope" (
  "id", "bookingId", "envelopeFrom", "envelopeUntil", "gapMinutes",
  "snapshotStatus", "createdAt", "updatedAt"
)
SELECT
  'be-' || substr(md5(b."id"), 1, 24),
  b."id",
  b."startsAt",
  b."occupiedUntil",
  0,
  'legacy_incomplete'::"SnapshotCompleteness",
  b."createdAt",
  b."updatedAt"
FROM "Booking" b
WHERE NOT EXISTS (
  SELECT 1 FROM "BookingEnvelope" e WHERE e."bookingId" = b."id"
);

INSERT INTO "StaffAllocation" (
  "id", "bookingId", "bookingItemId", "staffId",
  "occupiedFrom", "occupiedUntil", "releasedAt", "releaseReason",
  "createdAt", "updatedAt"
)
SELECT
  'sa-' || substr(md5(b."id"), 1, 24),
  b."id",
  i."id",
  b."staffId",
  b."startsAt",
  b."occupiedUntil",
  CASE WHEN b."status" = 'cancelled'
    THEN COALESCE(b."cancelledAt", b."updatedAt")
    ELSE NULL
  END,
  CASE WHEN b."status" = 'cancelled' THEN 'legacy_cancelled' ELSE NULL END,
  b."createdAt",
  b."updatedAt"
FROM "Booking" b
JOIN "BookingItem" i ON i."bookingId" = b."id" AND i."order" = 1
WHERE NOT EXISTS (
  SELECT 1 FROM "StaffAllocation" a WHERE a."bookingId" = b."id"
);

-- Legacy Booking.status stays the compatibility source during expand; these
-- triggers keep the separated statuses (and allocation release) consistent
-- for every existing code path until the contract phase.
CREATE OR REPLACE FUNCTION sync_booking_foundation_statuses() RETURNS trigger AS $$
BEGIN
  NEW."commercialStatus" := CASE NEW."status"
    WHEN 'pending' THEN 'pending'::"BookingCommercialStatus"
    WHEN 'confirmed' THEN 'confirmed'::"BookingCommercialStatus"
    WHEN 'in_progress' THEN 'confirmed'::"BookingCommercialStatus"
    WHEN 'completed' THEN 'confirmed'::"BookingCommercialStatus"
    WHEN 'no_show' THEN 'confirmed'::"BookingCommercialStatus"
    WHEN 'cancelled' THEN 'cancelled'::"BookingCommercialStatus"
  END;
  NEW."fulfillmentStatus" := CASE NEW."status"
    WHEN 'pending' THEN 'scheduled'::"BookingFulfillmentStatus"
    WHEN 'confirmed' THEN 'scheduled'::"BookingFulfillmentStatus"
    WHEN 'in_progress' THEN 'in_progress'::"BookingFulfillmentStatus"
    WHEN 'completed' THEN 'completed'::"BookingFulfillmentStatus"
    WHEN 'no_show' THEN 'no_show'::"BookingFulfillmentStatus"
    WHEN 'cancelled' THEN 'cancelled'::"BookingFulfillmentStatus"
  END;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "booking_sync_foundation_statuses" ON "Booking";
CREATE TRIGGER "booking_sync_foundation_statuses"
BEFORE INSERT OR UPDATE OF "status" ON "Booking"
FOR EACH ROW EXECUTE FUNCTION sync_booking_foundation_statuses();

CREATE OR REPLACE FUNCTION release_booking_allocations_on_cancel() RETURNS trigger AS $$
BEGIN
  IF NEW."status" = 'cancelled' THEN
    UPDATE "StaffAllocation"
    SET "releasedAt" = COALESCE(NEW."cancelledAt", NEW."updatedAt", NOW()),
        "releaseReason" = COALESCE(NEW."cancellationReason", 'cancelled'),
        "updatedAt" = NOW()
    WHERE "bookingId" = NEW."id" AND "releasedAt" IS NULL;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "booking_release_allocations_on_cancel" ON "Booking";
CREATE TRIGGER "booking_release_allocations_on_cancel"
AFTER UPDATE OF "status" ON "Booking"
FOR EACH ROW
WHEN (NEW."status" = 'cancelled')
EXECUTE FUNCTION release_booking_allocations_on_cancel();
