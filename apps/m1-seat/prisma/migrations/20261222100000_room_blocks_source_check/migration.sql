-- Only M2 bookings and M3 repairs take a room offline (REQ-X-01, REQ-X-02); M1's own
-- reservations never do. Prisma cannot express this check, so it lives here only.
ALTER TABLE "room_blocks" ADD CONSTRAINT "room_blocks_source_check"
  CHECK ("source" IN ('M2_ROOM_BOOKING', 'M3_REPAIR'));
