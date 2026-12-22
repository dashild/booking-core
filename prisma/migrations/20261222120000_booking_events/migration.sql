-- CreateEnum
CREATE TYPE "BookingEventType" AS ENUM ('created', 'confirmed', 'modified', 'cancelled');

-- CreateEnum
CREATE TYPE "BookingEventActor" AS ENUM ('customer', 'admin', 'staff', 'system');

-- CreateTable
CREATE TABLE "BookingEvent" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "type" "BookingEventType" NOT NULL,
    "actor" "BookingEventActor" NOT NULL DEFAULT 'system',
    "actorUserId" TEXT,
    "fromStartsAt" TIMESTAMPTZ(3),
    "toStartsAt" TIMESTAMPTZ(3),
    "reason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BookingEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BookingEvent_bookingId_createdAt_idx" ON "BookingEvent"("bookingId", "createdAt");

-- AddForeignKey
ALTER TABLE "BookingEvent" ADD CONSTRAINT "BookingEvent_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill a creation event for existing bookings so the customer timeline
-- starts with the booking itself.
INSERT INTO "BookingEvent" ("id", "bookingId", "type", "actor", "toStartsAt", "createdAt")
SELECT
    'evt_' || md5("id" || ':created'),
    "id",
    'created',
    'system',
    "startsAt",
    "createdAt"
FROM "Booking";
