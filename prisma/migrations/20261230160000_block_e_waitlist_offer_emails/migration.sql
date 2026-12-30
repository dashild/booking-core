-- CreateTable
CREATE TABLE "WaitlistOfferEmail" (
    "id" TEXT NOT NULL,
    "offerId" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "recipient" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 5,
    "lastError" TEXT,
    "scheduledFor" TIMESTAMP(3) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedAt" TIMESTAMP(3) WITH TIME ZONE,
    "lockedBy" TEXT,
    "leaseExpiresAt" TIMESTAMP(3) WITH TIME ZONE,
    "sentAt" TIMESTAMP(3) WITH TIME ZONE,
    "createdAt" TIMESTAMP(3) WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) WITH TIME ZONE NOT NULL,

    CONSTRAINT "WaitlistOfferEmail_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WaitlistOfferEmail_offerId_key" ON "WaitlistOfferEmail"("offerId");

-- CreateIndex
CREATE INDEX "WaitlistOfferEmail_status_scheduledFor_leaseExpiresAt_idx" ON "WaitlistOfferEmail"("status", "scheduledFor", "leaseExpiresAt");

-- CreateIndex
CREATE INDEX "WaitlistOfferEmail_entryId_idx" ON "WaitlistOfferEmail"("entryId");

-- AddForeignKey
ALTER TABLE "WaitlistOfferEmail" ADD CONSTRAINT "WaitlistOfferEmail_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "WaitlistOffer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaitlistOfferEmail" ADD CONSTRAINT "WaitlistOfferEmail_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "WaitlistEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;
