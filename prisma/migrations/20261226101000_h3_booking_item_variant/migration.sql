-- H3 multi-item/variant snapshot link.
ALTER TABLE "BookingItem" ADD COLUMN "variantId" TEXT;
CREATE INDEX "BookingItem_variantId_idx" ON "BookingItem"("variantId");
ALTER TABLE "BookingItem"
  ADD CONSTRAINT "BookingItem_variantId_fkey"
  FOREIGN KEY ("variantId") REFERENCES "ServiceVariant"("id") ON DELETE SET NULL ON UPDATE CASCADE;
