-- H3 engine foundation: advanced schedules, resources, group sessions, series,
-- waitlist, multi-item/pack booking fields and margin overflow policy.

CREATE TYPE "ScheduleScopeType" AS ENUM ('BUSINESS', 'STAFF', 'RESOURCE');
CREATE TYPE "ScheduleExceptionKind" AS ENUM ('closed', 'open');
CREATE TYPE "MarginOverflowPolicy" AS ENUM ('strict', 'before', 'after', 'both');
CREATE TYPE "ResourceBlockKind" AS ENUM ('block', 'maintenance');
CREATE TYPE "GroupSessionPriceMode" AS ENUM ('per_place', 'fixed');
CREATE TYPE "GroupSessionVisibility" AS ENUM ('open', 'private');
CREATE TYPE "GroupSessionEnrollmentStatus" AS ENUM ('pending', 'confirmed', 'cancelled');
CREATE TYPE "GroupSessionSeatStatus" AS ENUM ('held', 'booked', 'attended', 'no_show', 'cancelled');
CREATE TYPE "SeriesFrequency" AS ENUM ('daily', 'weekly', 'biweekly', 'monthly');
CREATE TYPE "SeriesMonthMissingPolicy" AS ENUM ('omit', 'adjust');
CREATE TYPE "SeriesStatus" AS ENUM ('active', 'cancelled', 'completed');
CREATE TYPE "WaitlistTargetType" AS ENUM ('service', 'resource', 'group_session');
CREATE TYPE "WaitlistEntryStatus" AS ENUM ('waiting', 'offered', 'converted', 'expired', 'cancelled');
CREATE TYPE "WaitlistOfferStatus" AS ENUM ('active', 'accepted', 'declined', 'expired', 'cancelled');

-- Expand existing tables for H3.
ALTER TABLE "ServiceVariant" ADD COLUMN "groupKey" TEXT NOT NULL DEFAULT 'default';

ALTER TABLE "BusinessSettings"
  ADD COLUMN "marginOverflowPolicy" "MarginOverflowPolicy" NOT NULL DEFAULT 'strict',
  ADD COLUMN "seriesMaxOccurrences" INTEGER NOT NULL DEFAULT 60,
  ADD COLUMN "waitlistOfferMinutes" INTEGER NOT NULL DEFAULT 30;
ALTER TABLE "BusinessSettings"
  ADD CONSTRAINT "BusinessSettings_h3_values" CHECK (
    "seriesMaxOccurrences" BETWEEN 1 AND 60
    AND "waitlistOfferMinutes" BETWEEN 1 AND 10080
  );

ALTER TABLE "Booking" ALTER COLUMN "staffId" DROP NOT NULL;
ALTER TABLE "Booking"
  ADD COLUMN "packId" TEXT,
  ADD COLUMN "seriesId" TEXT,
  ADD COLUMN "occurrenceKey" TEXT,
  ADD COLUMN "quoteHash" TEXT,
  ADD COLUMN "quoteVersion" INTEGER NOT NULL DEFAULT 1;
CREATE UNIQUE INDEX "Booking_occurrenceKey_key" ON "Booking"("occurrenceKey");
CREATE INDEX "Booking_seriesId_startsAt_idx" ON "Booking"("seriesId", "startsAt");
CREATE INDEX "Booking_packId_idx" ON "Booking"("packId");

CREATE TABLE "ScheduleRule" (
  "id" TEXT NOT NULL,
  "scopeType" "ScheduleScopeType" NOT NULL,
  "staffId" TEXT,
  "resourceId" TEXT,
  "dayOfWeek" INTEGER NOT NULL,
  "opensMinute" INTEGER NOT NULL,
  "closesMinute" INTEGER NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "ScheduleRule_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ScheduleRule_valid_values" CHECK (
    "dayOfWeek" BETWEEN 0 AND 6
    AND "opensMinute" >= 0
    AND "closesMinute" <= 1440
    AND "opensMinute" < "closesMinute"
    AND (
      ("scopeType" = 'BUSINESS' AND "staffId" IS NULL AND "resourceId" IS NULL)
      OR ("scopeType" = 'STAFF' AND "staffId" IS NOT NULL AND "resourceId" IS NULL)
      OR ("scopeType" = 'RESOURCE' AND "resourceId" IS NOT NULL AND "staffId" IS NULL)
    )
  )
);
CREATE INDEX "ScheduleRule_scopeType_staffId_dayOfWeek_idx" ON "ScheduleRule"("scopeType", "staffId", "dayOfWeek");
CREATE INDEX "ScheduleRule_scopeType_resourceId_dayOfWeek_idx" ON "ScheduleRule"("scopeType", "resourceId", "dayOfWeek");
ALTER TABLE "ScheduleRule"
  ADD CONSTRAINT "ScheduleRule_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "ScheduleRule_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ScheduleSeason" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "scopeType" "ScheduleScopeType" NOT NULL,
  "staffId" TEXT,
  "resourceId" TEXT,
  "startsOn" DATE NOT NULL,
  "endsOn" DATE NOT NULL,
  "weekly" JSONB NOT NULL DEFAULT '[]',
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "ScheduleSeason_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ScheduleSeason_valid_values" CHECK (
    "startsOn" <= "endsOn"
    AND jsonb_typeof("weekly") = 'array'
    AND (
      ("scopeType" = 'BUSINESS' AND "staffId" IS NULL AND "resourceId" IS NULL)
      OR ("scopeType" = 'STAFF' AND "staffId" IS NOT NULL AND "resourceId" IS NULL)
      OR ("scopeType" = 'RESOURCE' AND "resourceId" IS NOT NULL AND "staffId" IS NULL)
    )
  )
);
CREATE INDEX "ScheduleSeason_scopeType_staffId_startsOn_endsOn_idx" ON "ScheduleSeason"("scopeType", "staffId", "startsOn", "endsOn");
CREATE INDEX "ScheduleSeason_scopeType_resourceId_startsOn_endsOn_idx" ON "ScheduleSeason"("scopeType", "resourceId", "startsOn", "endsOn");
ALTER TABLE "ScheduleSeason"
  ADD CONSTRAINT "ScheduleSeason_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "ScheduleSeason_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ScheduleException" (
  "id" TEXT NOT NULL,
  "scopeType" "ScheduleScopeType" NOT NULL,
  "staffId" TEXT,
  "resourceId" TEXT,
  "date" DATE NOT NULL,
  "kind" "ScheduleExceptionKind" NOT NULL,
  "opensMinute" INTEGER,
  "closesMinute" INTEGER,
  "reason" TEXT NOT NULL,
  "authorizedByUserId" TEXT,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "ScheduleException_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ScheduleException_valid_values" CHECK (
    length(btrim("reason")) > 0
    AND (
      ("scopeType" = 'BUSINESS' AND "staffId" IS NULL AND "resourceId" IS NULL)
      OR ("scopeType" = 'STAFF' AND "staffId" IS NOT NULL AND "resourceId" IS NULL)
      OR ("scopeType" = 'RESOURCE' AND "resourceId" IS NOT NULL AND "staffId" IS NULL)
    )
    AND (
      ("kind" = 'closed' AND "opensMinute" IS NULL AND "closesMinute" IS NULL)
      OR ("kind" = 'open' AND "opensMinute" IS NOT NULL AND "closesMinute" IS NOT NULL
          AND "opensMinute" >= 0 AND "closesMinute" <= 1440 AND "opensMinute" < "closesMinute")
    )
  )
);
CREATE INDEX "ScheduleException_scopeType_staffId_date_idx" ON "ScheduleException"("scopeType", "staffId", "date");
CREATE INDEX "ScheduleException_scopeType_resourceId_date_idx" ON "ScheduleException"("scopeType", "resourceId", "date");
ALTER TABLE "ScheduleException"
  ADD CONSTRAINT "ScheduleException_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "ScheduleException_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ResourceBlock" (
  "id" TEXT NOT NULL,
  "resourceId" TEXT NOT NULL,
  "kind" "ResourceBlockKind" NOT NULL DEFAULT 'block',
  "startsAt" TIMESTAMPTZ(3) NOT NULL,
  "endsAt" TIMESTAMPTZ(3) NOT NULL,
  "reason" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "ResourceBlock_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ResourceBlock_valid_range" CHECK ("startsAt" < "endsAt")
);
CREATE INDEX "ResourceBlock_resourceId_startsAt_endsAt_idx" ON "ResourceBlock"("resourceId", "startsAt", "endsAt");
ALTER TABLE "ResourceBlock"
  ADD CONSTRAINT "ResourceBlock_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ResourceExclusiveAllocation" (
  "id" TEXT NOT NULL,
  "resourceId" TEXT NOT NULL,
  "bookingId" TEXT NOT NULL,
  "bookingItemId" TEXT,
  "occupiedFrom" TIMESTAMPTZ(3) NOT NULL,
  "occupiedUntil" TIMESTAMPTZ(3) NOT NULL,
  "releasedAt" TIMESTAMPTZ(3),
  "releaseReason" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "ResourceExclusiveAllocation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ResourceExclusiveAllocation_valid_range" CHECK ("occupiedFrom" < "occupiedUntil")
);
CREATE INDEX "ResourceExclusiveAllocation_resourceId_occupiedFrom_occupiedUntil_idx"
  ON "ResourceExclusiveAllocation"("resourceId", "occupiedFrom", "occupiedUntil");
CREATE INDEX "ResourceExclusiveAllocation_bookingId_idx" ON "ResourceExclusiveAllocation"("bookingId");
CREATE INDEX "ResourceExclusiveAllocation_bookingItemId_idx" ON "ResourceExclusiveAllocation"("bookingItemId");
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE "ResourceExclusiveAllocation" ADD CONSTRAINT "ResourceExclusiveAllocation_resource_no_overlap"
  EXCLUDE USING gist (
    "resourceId" WITH =,
    tstzrange("occupiedFrom", "occupiedUntil", '[)') WITH &&
  ) WHERE ("releasedAt" IS NULL);
ALTER TABLE "ResourceExclusiveAllocation"
  ADD CONSTRAINT "ResourceExclusiveAllocation_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ResourceExclusiveAllocation_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "ResourceExclusiveAllocation_bookingItemId_fkey" FOREIGN KEY ("bookingItemId") REFERENCES "BookingItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ResourceSharedUsage" (
  "id" TEXT NOT NULL,
  "resourceId" TEXT NOT NULL,
  "bookingId" TEXT NOT NULL,
  "bookingItemId" TEXT,
  "startsAt" TIMESTAMPTZ(3) NOT NULL,
  "endsAt" TIMESTAMPTZ(3) NOT NULL,
  "quantity" INTEGER NOT NULL DEFAULT 1,
  "releasedAt" TIMESTAMPTZ(3),
  "releaseReason" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "ResourceSharedUsage_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ResourceSharedUsage_valid_values" CHECK ("startsAt" < "endsAt" AND "quantity" > 0)
);
CREATE INDEX "ResourceSharedUsage_resourceId_startsAt_endsAt_idx" ON "ResourceSharedUsage"("resourceId", "startsAt", "endsAt");
CREATE INDEX "ResourceSharedUsage_bookingId_idx" ON "ResourceSharedUsage"("bookingId");
CREATE INDEX "ResourceSharedUsage_bookingItemId_idx" ON "ResourceSharedUsage"("bookingItemId");
ALTER TABLE "ResourceSharedUsage"
  ADD CONSTRAINT "ResourceSharedUsage_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ResourceSharedUsage_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "ResourceSharedUsage_bookingItemId_fkey" FOREIGN KEY ("bookingItemId") REFERENCES "BookingItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "GroupSession" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "serviceId" TEXT,
  "staffId" TEXT,
  "resourceId" TEXT,
  "startsAt" TIMESTAMPTZ(3) NOT NULL,
  "endsAt" TIMESTAMPTZ(3) NOT NULL,
  "capacityMin" INTEGER,
  "capacityMax" INTEGER NOT NULL,
  "priceMode" "GroupSessionPriceMode" NOT NULL DEFAULT 'per_place',
  "priceCents" INTEGER NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'EUR',
  "visibility" "GroupSessionVisibility" NOT NULL DEFAULT 'open',
  "active" BOOLEAN NOT NULL DEFAULT true,
  "archivedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "GroupSession_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "GroupSession_valid_values" CHECK (
    "startsAt" < "endsAt"
    AND "capacityMax" BETWEEN 1 AND 500
    AND ("capacityMin" IS NULL OR ("capacityMin" >= 1 AND "capacityMin" <= "capacityMax"))
    AND "priceCents" >= 0
    AND length(btrim("name")) > 0
  )
);
CREATE INDEX "GroupSession_startsAt_active_idx" ON "GroupSession"("startsAt", "active");
ALTER TABLE "GroupSession"
  ADD CONSTRAINT "GroupSession_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "GroupSession_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "GroupSession_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "GroupSessionEnrollment" (
  "id" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "status" "GroupSessionEnrollmentStatus" NOT NULL DEFAULT 'pending',
  "seatsCount" INTEGER NOT NULL DEFAULT 1,
  "totalPriceCents" INTEGER NOT NULL,
  "holdExpiresAt" TIMESTAMPTZ(3),
  "idempotencyKey" TEXT,
  "notes" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "GroupSessionEnrollment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "GroupSessionEnrollment_valid_values" CHECK ("seatsCount" >= 1 AND "totalPriceCents" >= 0)
);
CREATE UNIQUE INDEX "GroupSessionEnrollment_idempotencyKey_key" ON "GroupSessionEnrollment"("idempotencyKey");
CREATE INDEX "GroupSessionEnrollment_sessionId_status_idx" ON "GroupSessionEnrollment"("sessionId", "status");
CREATE INDEX "GroupSessionEnrollment_customerId_createdAt_idx" ON "GroupSessionEnrollment"("customerId", "createdAt");
ALTER TABLE "GroupSessionEnrollment"
  ADD CONSTRAINT "GroupSessionEnrollment_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "GroupSession"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "GroupSessionEnrollment_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "GroupSessionSeat" (
  "id" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "enrollmentId" TEXT NOT NULL,
  "seatNumber" INTEGER NOT NULL,
  "participantName" TEXT,
  "status" "GroupSessionSeatStatus" NOT NULL DEFAULT 'held',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "GroupSessionSeat_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "GroupSessionSeat_valid_values" CHECK ("seatNumber" >= 1)
);
CREATE UNIQUE INDEX "GroupSessionSeat_sessionId_seatNumber_key" ON "GroupSessionSeat"("sessionId", "seatNumber");
CREATE INDEX "GroupSessionSeat_enrollmentId_status_idx" ON "GroupSessionSeat"("enrollmentId", "status");
ALTER TABLE "GroupSessionSeat"
  ADD CONSTRAINT "GroupSessionSeat_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "GroupSession"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "GroupSessionSeat_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "GroupSessionEnrollment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "Series" (
  "id" TEXT NOT NULL,
  "name" TEXT,
  "customerId" TEXT NOT NULL,
  "serviceId" TEXT NOT NULL,
  "staffId" TEXT,
  "resourceId" TEXT,
  "packId" TEXT,
  "frequency" "SeriesFrequency" NOT NULL,
  "intervalCount" INTEGER NOT NULL DEFAULT 1,
  "startDate" DATE NOT NULL,
  "endDate" DATE,
  "count" INTEGER,
  "monthMissingPolicy" "SeriesMonthMissingPolicy" NOT NULL DEFAULT 'omit',
  "timeOfDayMinute" INTEGER NOT NULL,
  "durationMinutes" INTEGER,
  "source" "BookingSource" NOT NULL DEFAULT 'manual',
  "customerNotes" TEXT,
  "internalNotes" TEXT,
  "status" "SeriesStatus" NOT NULL DEFAULT 'active',
  "maxOccurrences" INTEGER NOT NULL DEFAULT 60,
  "config" JSONB NOT NULL DEFAULT '{}',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "Series_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Series_valid_values" CHECK (
    "intervalCount" >= 1
    AND "timeOfDayMinute" >= 0 AND "timeOfDayMinute" <= 1439
    AND "maxOccurrences" BETWEEN 1 AND 60
    AND ("count" IS NULL OR "count" >= 1)
    AND ("endDate" IS NULL OR "endDate" >= "startDate")
    AND ("count" IS NOT NULL OR "endDate" IS NOT NULL)
    AND ("durationMinutes" IS NULL OR "durationMinutes" > 0)
  )
);
CREATE INDEX "Series_customerId_status_idx" ON "Series"("customerId", "status");
CREATE INDEX "Series_staffId_startDate_idx" ON "Series"("staffId", "startDate");
ALTER TABLE "Series"
  ADD CONSTRAINT "Series_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "Series_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "Series_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "Series_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "Series_packId_fkey" FOREIGN KEY ("packId") REFERENCES "Pack"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Booking"
  ADD CONSTRAINT "Booking_packId_fkey" FOREIGN KEY ("packId") REFERENCES "Pack"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "Booking_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "Series"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "WaitlistEntry" (
  "id" TEXT NOT NULL,
  "customerId" TEXT,
  "guestName" TEXT,
  "guestPhone" TEXT,
  "guestEmail" TEXT,
  "targetType" "WaitlistTargetType" NOT NULL,
  "serviceId" TEXT,
  "resourceId" TEXT,
  "sessionId" TEXT,
  "staffId" TEXT,
  "preferredDateFrom" DATE,
  "preferredDateTo" DATE,
  "preferredTimeFrom" INTEGER,
  "preferredTimeTo" INTEGER,
  "partySize" INTEGER NOT NULL DEFAULT 1,
  "status" "WaitlistEntryStatus" NOT NULL DEFAULT 'waiting',
  "offerExpiresAt" TIMESTAMPTZ(3),
  "convertedBookingId" TEXT,
  "notes" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "WaitlistEntry_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WaitlistEntry_valid_values" CHECK (
    "partySize" >= 1
    AND (
      ("targetType" = 'service' AND "serviceId" IS NOT NULL)
      OR ("targetType" = 'resource' AND "resourceId" IS NOT NULL)
      OR ("targetType" = 'group_session' AND "sessionId" IS NOT NULL)
    )
    AND ("preferredDateFrom" IS NULL OR "preferredDateTo" IS NULL OR "preferredDateFrom" <= "preferredDateTo")
    AND ("preferredTimeFrom" IS NULL OR ("preferredTimeFrom" >= 0 AND "preferredTimeFrom" <= 1440))
    AND ("preferredTimeTo" IS NULL OR ("preferredTimeTo" >= 0 AND "preferredTimeTo" <= 1440))
  )
);
CREATE INDEX "WaitlistEntry_targetType_status_createdAt_idx" ON "WaitlistEntry"("targetType", "status", "createdAt");
CREATE INDEX "WaitlistEntry_customerId_status_idx" ON "WaitlistEntry"("customerId", "status");
CREATE INDEX "WaitlistEntry_serviceId_status_createdAt_idx" ON "WaitlistEntry"("serviceId", "status", "createdAt");
CREATE INDEX "WaitlistEntry_resourceId_status_createdAt_idx" ON "WaitlistEntry"("resourceId", "status", "createdAt");
CREATE INDEX "WaitlistEntry_sessionId_status_createdAt_idx" ON "WaitlistEntry"("sessionId", "status", "createdAt");
ALTER TABLE "WaitlistEntry"
  ADD CONSTRAINT "WaitlistEntry_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "WaitlistEntry_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "WaitlistEntry_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "WaitlistEntry_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "GroupSession"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "WaitlistEntry_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "WaitlistEntry_convertedBookingId_fkey" FOREIGN KEY ("convertedBookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "WaitlistOffer" (
  "id" TEXT NOT NULL,
  "entryId" TEXT NOT NULL,
  "startsAt" TIMESTAMPTZ(3) NOT NULL,
  "endsAt" TIMESTAMPTZ(3) NOT NULL,
  "staffId" TEXT,
  "resourceId" TEXT,
  "sessionId" TEXT,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "status" "WaitlistOfferStatus" NOT NULL DEFAULT 'active',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "WaitlistOffer_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WaitlistOffer_valid_range" CHECK ("startsAt" < "endsAt")
);
CREATE INDEX "WaitlistOffer_entryId_status_expiresAt_idx" ON "WaitlistOffer"("entryId", "status", "expiresAt");
CREATE INDEX "WaitlistOffer_sessionId_status_idx" ON "WaitlistOffer"("sessionId", "status");
ALTER TABLE "WaitlistOffer"
  ADD CONSTRAINT "WaitlistOffer_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "WaitlistEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "WaitlistOffer_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "WaitlistOffer_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "Resource"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "WaitlistOffer_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "GroupSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;
