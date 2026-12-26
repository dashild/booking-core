-- BC-LIFE-01: early completion/interruption/early release may shrink occupancy
-- below the planned endsAt while preserving actual service end inside margins.
ALTER TABLE "Booking" DROP CONSTRAINT "Booking_valid_values";
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_valid_values" CHECK (
  "durationMinutes" > 0
  AND "priceCents" >= 0
  AND "bufferMinutes" >= 0
  AND "startsAt" < "endsAt"
  AND (
    "endsAt" <= "occupiedUntil"
    OR ("actualEndedAt" IS NOT NULL AND "actualEndedAt" <= "occupiedUntil")
  )
);
