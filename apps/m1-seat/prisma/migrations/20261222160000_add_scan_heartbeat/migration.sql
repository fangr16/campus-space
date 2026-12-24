-- CreateTable
CREATE TABLE "scan_heartbeats" (
    "name" TEXT NOT NULL,
    "availableSince" TIMESTAMP(3) NOT NULL,
    "lastScanAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "scan_heartbeats_pkey" PRIMARY KEY ("name")
);

-- CreateIndex
CREATE INDEX "reservations_status_from_idx" ON "reservations"("status", "from");
