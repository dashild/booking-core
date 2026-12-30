-- Bloque D: configuración pública de series y acceso tokenizado de invitados
-- a inscripciones de sesión y lista de espera.
ALTER TABLE "BusinessSettings"
  ADD COLUMN "allowPublicSeries" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "GroupSessionEnrollment"
  ADD COLUMN "accessTokenHash" TEXT,
  ADD COLUMN "accessTokenExpiresAt" TIMESTAMPTZ(3);

CREATE UNIQUE INDEX "GroupSessionEnrollment_accessTokenHash_key"
  ON "GroupSessionEnrollment"("accessTokenHash");

ALTER TABLE "WaitlistEntry"
  ADD COLUMN "accessTokenHash" TEXT,
  ADD COLUMN "accessTokenExpiresAt" TIMESTAMPTZ(3);

CREATE UNIQUE INDEX "WaitlistEntry_accessTokenHash_key"
  ON "WaitlistEntry"("accessTokenHash");
