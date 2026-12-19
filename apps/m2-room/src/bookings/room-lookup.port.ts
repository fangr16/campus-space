import type { RoomDto } from "@campus/contracts";

/** Room fields needed to validate a whole-room booking. */
export abstract class RoomLookupPort {
  abstract findRoom(
    id: string,
  ): Promise<Pick<RoomDto, "id" | "isActive" | "seatCount" | "openFrom" | "openTo"> | null>;
}
