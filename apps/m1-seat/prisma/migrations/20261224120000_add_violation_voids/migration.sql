-- Managers recognise students by the name their token carried at booking time (TASK-014).
ALTER TABLE "reservations" ADD COLUMN "username" TEXT,
ADD COLUMN "userDisplayName" TEXT;

-- A manager may void a violation with a reason; it stays on record (REQ-M1-06).
ALTER TABLE "violations" ADD COLUMN "voidedAt" TIMESTAMP(3),
ADD COLUMN "voidedById" TEXT,
ADD COLUMN "voidedByName" TEXT,
ADD COLUMN "voidReason" TEXT;

-- The violations page lists the latest first.
CREATE INDEX "violations_occurredAt_idx" ON "violations"("occurredAt");
