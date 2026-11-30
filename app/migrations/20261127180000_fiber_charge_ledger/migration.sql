-- CreateEnum
CREATE TYPE "FiberChargeStatus" AS ENUM ('RESERVED', 'CHARGED', 'UNKNOWN', 'RELEASED');

-- CreateTable
CREATE TABLE "FiberCharge" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "discoveryId" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "credits" DOUBLE PRECISION NOT NULL,
    "status" "FiberChargeStatus" NOT NULL DEFAULT 'RESERVED',
    "settledAt" TIMESTAMP(3),
    "note" TEXT,

    CONSTRAINT "FiberCharge_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FiberCharge_mode_createdAt_idx" ON "FiberCharge"("mode", "createdAt");

-- CreateIndex
CREATE INDEX "FiberCharge_status_createdAt_idx" ON "FiberCharge"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "FiberCharge" ADD CONSTRAINT "FiberCharge_discoveryId_fkey" FOREIGN KEY ("discoveryId") REFERENCES "VendorDiscovery"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill: every search that already reported a charge, counted on the day it ran.
INSERT INTO "FiberCharge" ("id", "createdAt", "discoveryId", "mode", "credits", "status", "settledAt", "note")
SELECT gen_random_uuid()::text, COALESCE("startedAt", "createdAt"), "id", "mode", "creditsCharged", 'CHARGED', COALESCE("finishedAt", "startedAt", "createdAt"),
       'Recorded before the charge ledger existed, from the search''s own record.'
FROM "VendorDiscovery"
WHERE "creditsCharged" > 0 AND "reusedFromId" IS NULL;
