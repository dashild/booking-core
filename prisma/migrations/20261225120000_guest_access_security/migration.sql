-- Guest access security: hashed access tokens, guest email verification and
-- configured public booking guest verification (link or OTP).

CREATE TYPE "GuestVerificationMethod" AS ENUM ('link', 'otp');

ALTER TABLE "BusinessSettings"
  ADD COLUMN "requireGuestVerification" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "guestVerificationMethod" "GuestVerificationMethod" NOT NULL DEFAULT 'link';

ALTER TABLE "Booking"
  ADD COLUMN "guestVerificationRequired" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "guestEmailVerifiedAt" TIMESTAMPTZ(3),
  ADD COLUMN "guestVerificationExpiresAt" TIMESTAMPTZ(3);

CREATE TABLE "BookingAccessToken" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),
    "lastUsedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BookingAccessToken_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "GuestVerification" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "method" "GuestVerificationMethod" NOT NULL,
    "tokenHash" TEXT,
    "codeHash" TEXT,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 5,
    "consumedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GuestVerification_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "GuestVerification_valid_attempts" CHECK ("attempts" >= 0 AND "maxAttempts" > 0)
);

CREATE UNIQUE INDEX "BookingAccessToken_tokenHash_key" ON "BookingAccessToken"("tokenHash");
CREATE INDEX "BookingAccessToken_bookingId_idx" ON "BookingAccessToken"("bookingId");
CREATE INDEX "BookingAccessToken_expiresAt_idx" ON "BookingAccessToken"("expiresAt");

CREATE UNIQUE INDEX "GuestVerification_tokenHash_key" ON "GuestVerification"("tokenHash");
CREATE INDEX "GuestVerification_bookingId_method_idx" ON "GuestVerification"("bookingId", "method");
CREATE INDEX "GuestVerification_expiresAt_idx" ON "GuestVerification"("expiresAt");

ALTER TABLE "BookingAccessToken"
  ADD CONSTRAINT "BookingAccessToken_bookingId_fkey"
  FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "GuestVerification"
  ADD CONSTRAINT "GuestVerification_bookingId_fkey"
  FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;
