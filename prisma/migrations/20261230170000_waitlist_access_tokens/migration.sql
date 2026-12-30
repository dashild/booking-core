CREATE TABLE "WaitlistAccessToken" (
  "id" TEXT NOT NULL,
  "entryId" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WaitlistAccessToken_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WaitlistAccessToken_entryId_fkey" FOREIGN KEY ("entryId")
    REFERENCES "WaitlistEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "WaitlistAccessToken_tokenHash_key" ON "WaitlistAccessToken"("tokenHash");
CREATE INDEX "WaitlistAccessToken_entryId_idx" ON "WaitlistAccessToken"("entryId");
