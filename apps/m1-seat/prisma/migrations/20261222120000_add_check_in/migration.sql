-- AlterTable
ALTER TABLE "reservations" ADD COLUMN     "checkInFailures" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "checkInLockedUntil" TIMESTAMP(3),
ADD COLUMN     "checkedInAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "room_screens" (
    "roomId" TEXT NOT NULL,
    "keyHash" TEXT NOT NULL,
    "secret" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "room_screens_pkey" PRIMARY KEY ("roomId")
);

-- AddForeignKey
ALTER TABLE "room_screens" ADD CONSTRAINT "room_screens_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;
