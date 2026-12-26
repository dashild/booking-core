-- H3: internal hole release / partial cancellation needs the item allocations
-- (StaffAllocation GiST) to be the source of truth for foundation bookings.
-- The coarse legacy Booking range constraint remains for legacy_incomplete rows.
ALTER TABLE "Booking" DROP CONSTRAINT "Booking_staff_no_overlap";
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_staff_no_overlap" EXCLUDE USING gist (
  "staffId" WITH =,
  tstzrange("startsAt", "occupiedUntil", '[)') WITH &&
) WHERE (
  "status" <> 'cancelled'
  AND "status" <> 'expired'
  AND "snapshotStatus" = 'legacy_incomplete'
);
