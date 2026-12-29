-- Bloque B: visibilidad del recurso asignado al cliente y reserva pública resource-only.
ALTER TABLE "Resource"
  ADD COLUMN "visibleToCustomer" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "BusinessSettings"
  ADD COLUMN "allowResourceOnlyPublicBooking" BOOLEAN NOT NULL DEFAULT false;
