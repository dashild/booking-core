-- BC-LIFE-01: synchronize expanded lifecycle statuses, release occupancy for
-- expired bookings, keep GiST excluding both cancelled and expired rows and
-- seed the dedicated correction permission.

ALTER TABLE "Booking" DROP CONSTRAINT "Booking_staff_no_overlap";
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_staff_no_overlap" EXCLUDE USING gist (
  "staffId" WITH =,
  tstzrange("startsAt", "occupiedUntil", '[)') WITH &&
) WHERE ("status" <> 'cancelled' AND "status" <> 'expired');

CREATE OR REPLACE FUNCTION sync_booking_foundation_statuses() RETURNS trigger AS $$
BEGIN
  NEW."commercialStatus" := CASE NEW."status"::text
    WHEN 'pending' THEN 'pending'::"BookingCommercialStatus"
    WHEN 'confirmed' THEN 'confirmed'::"BookingCommercialStatus"
    WHEN 'in_progress' THEN 'confirmed'::"BookingCommercialStatus"
    WHEN 'completed' THEN 'confirmed'::"BookingCommercialStatus"
    WHEN 'no_show' THEN 'confirmed'::"BookingCommercialStatus"
    WHEN 'interrupted' THEN 'confirmed'::"BookingCommercialStatus"
    WHEN 'cancelled' THEN 'cancelled'::"BookingCommercialStatus"
    WHEN 'expired' THEN 'expired'::"BookingCommercialStatus"
  END;
  NEW."fulfillmentStatus" := CASE NEW."status"::text
    WHEN 'pending' THEN 'scheduled'::"BookingFulfillmentStatus"
    WHEN 'confirmed' THEN 'scheduled'::"BookingFulfillmentStatus"
    WHEN 'in_progress' THEN 'in_progress'::"BookingFulfillmentStatus"
    WHEN 'completed' THEN 'completed'::"BookingFulfillmentStatus"
    WHEN 'no_show' THEN 'no_show'::"BookingFulfillmentStatus"
    WHEN 'interrupted' THEN 'interrupted'::"BookingFulfillmentStatus"
    WHEN 'cancelled' THEN 'cancelled'::"BookingFulfillmentStatus"
    WHEN 'expired' THEN 'cancelled'::"BookingFulfillmentStatus"
  END;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION release_booking_allocations_on_cancel() RETURNS trigger AS $$
BEGIN
  IF NEW."status"::text IN ('cancelled', 'expired') THEN
    UPDATE "StaffAllocation"
    SET "releasedAt" = COALESCE(
          NEW."cancelledAt",
          NEW."expiredAt",
          NEW."updatedAt",
          NOW()
        ),
        "releaseReason" = COALESCE(
          NEW."cancellationReason",
          CASE WHEN NEW."status"::text = 'expired' THEN 'expired' ELSE 'cancelled' END
        ),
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
WHEN (NEW."status"::text IN ('cancelled', 'expired'))
EXECUTE FUNCTION release_booking_allocations_on_cancel();

INSERT INTO "RolePermission" ("roleKey", "permission", "createdAt")
VALUES ('owner', 'booking.correct_status', NOW())
ON CONFLICT ("roleKey", "permission") DO NOTHING;
