-- CreateTable
CREATE TABLE "reservation_notices" (
    "id" TEXT NOT NULL,
    "reservationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "sentAt" TIMESTAMP(3),
    "droppedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reservation_notices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "violations" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "reservationId" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "violations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "reservation_notices_sentAt_droppedAt_idx" ON "reservation_notices"("sentAt", "droppedAt");

-- CreateIndex
CREATE UNIQUE INDEX "reservation_notices_reservationId_kind_key" ON "reservation_notices"("reservationId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "violations_reservationId_key" ON "violations"("reservationId");

-- CreateIndex
CREATE INDEX "violations_userId_occurredAt_idx" ON "violations"("userId", "occurredAt");

-- AddForeignKey
ALTER TABLE "reservation_notices" ADD CONSTRAINT "reservation_notices_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "reservations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "violations" ADD CONSTRAINT "violations_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "reservations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
