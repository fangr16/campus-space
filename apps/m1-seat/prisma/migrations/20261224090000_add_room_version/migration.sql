-- Optimistic lock for room management (TASK-014). Existing rows start at version 1.
ALTER TABLE "rooms" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;
