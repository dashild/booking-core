-- H3: mark bookings whose coarse legacy range no longer represents occupancy
-- after releasing an internal hole; per-item allocations + unreleased gaps rule.
ALTER TABLE "Booking" ADD COLUMN "occupancyExempt" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "Booking" DROP CONSTRAINT "Booking_staff_no_overlap";
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_staff_no_overlap" EXCLUDE USING gist (
  "staffId" WITH =,
  tstzrange("startsAt", "occupiedUntil", '[)') WITH &&
) WHERE (
  "status" <> 'cancelled'
  AND "status" <> 'expired'
  AND "occupancyExempt" = false
);
