import { PermissionChecker } from "@campus/auth";
import {
  type ApiResponse,
  type JwtPayload,
  type OccupancyQuery,
  ok,
  type RoomDto,
  type RoomLookupV2,
  type RoomOccupancy,
  type RoomQuery,
  type RoomSeatsResponse,
  type SeatQuery,
} from "@campus/contracts";
import { Injectable, NotFoundException } from "@nestjs/common";
import { SettingsService } from "../settings/settings.service";
import { canSeeRoom, visibilityOf } from "./room-visibility";
import { RoomsRepository } from "./rooms.repository";
import { availabilityFor, windowOf } from "./seat-availability";
import { withDerivedPower } from "./seat-power";
import { alignToSlot, slotOccupancy } from "./slot-occupancy";

/**
 * Read side of room and seat master data (REQ-M1-07 search, REQ-M1-09 power filter,
 * REQ-M1-10 floor plan). A room the caller may not see is reported as not found, so
 * department-only rooms do not leak their existence.
 */
@Injectable()
export class RoomsService {
  constructor(
    private readonly rooms: RoomsRepository,
    private readonly settings: SettingsService,
    private readonly permissions: PermissionChecker,
  ) {}

  async lookup(roomId: string): Promise<RoomLookupV2> {
    const room = await this.rooms.findRoomLookup(roomId);
    if (!room) throw new NotFoundException("room not found");
    return room;
  }

  /**
   * One page of the visible rooms (TASK-016) and how many there are; with a window each room
   * of the page also reports how many seats are free in it, so only the page is counted.
   */
  async listRooms(user: JwtPayload, query: RoomQuery): Promise<ApiResponse<RoomDto[]>> {
    const { rooms, total } = await this.rooms.findRooms(
      await visibilityOf(this.permissions, user),
      query,
    );
    const meta = { total, page: query.page, pageSize: query.pageSize };
    const window = windowOf(query);
    if (!window) return ok(rooms, meta);
    const occupied = await this.rooms.countOccupiedSeats(
      rooms.map((r) => r.id),
      window,
    );
    const counted = rooms.map((room) => ({
      ...room,
      freeSeatCount: room.seatCount - (occupied.get(room.id) ?? 0),
    }));
    return ok(counted, meta);
  }

  /** Every building with a room the caller may use, for the building filter. */
  async buildings(user: JwtPayload): Promise<string[]> {
    return this.rooms.findBuildings(await visibilityOf(this.permissions, user));
  }

  /**
   * Seats and outlets of one room. Power availability is derived from outlet positions and
   * ranges; `hasPower` then filters the seats while the outlet list stays complete. With a
   * window every seat carries its availability for the caller (REQ-M1-11).
   */
  async listSeats(user: JwtPayload, roomId: string, query: SeatQuery): Promise<RoomSeatsResponse> {
    const room = await this.visibleRoom(user, roomId);
    const [rawSeats, outlets] = await Promise.all([
      this.rooms.findSeats(room.id),
      this.rooms.findOutlets(room.id),
    ]);
    const powered = withDerivedPower(rawSeats, outlets).filter(
      (seat) => query.hasPower === undefined || seat.hasPowerOutlet === query.hasPower,
    );
    const window = windowOf(query);
    if (!window) return { room, seats: powered, outlets };

    const [statuses, mine] = await Promise.all([
      this.rooms.findOverlappingStatuses(room.id, window),
      this.rooms.findUserReservationIds(user.sub, window),
    ]);
    const seats = powered.map((seat) => ({
      ...seat,
      availability: availabilityFor(seat.id, statuses, mine, window.from),
    }));
    return {
      room,
      seats,
      outlets,
      window: { from: window.from.toISOString(), to: window.to.toISOString() },
    };
  }

  /**
   * Free seats in every reservation slot of [from, to), for the small bars under each hour of
   * the time bar (REQ-M1-13, design B). One query for the whole stretch instead of one per hour.
   */
  async occupancy(user: JwtPayload, roomId: string, query: OccupancyQuery): Promise<RoomOccupancy> {
    const room = await this.visibleRoom(user, roomId);
    const settings = await this.settings.getReservationSettings();
    // Count on the grid reservations start on, so every bar lines up with a start button.
    const range = {
      from: alignToSlot(new Date(query.from), settings.slotMinutes, settings.timezone),
      to: new Date(query.to),
    };
    const [seats, statuses] = await Promise.all([
      this.rooms.findSeats(room.id),
      this.rooms.findOverlappingStatuses(room.id, range),
    ]);
    const slots = slotOccupancy(
      seats.map((seat) => seat.id),
      statuses,
      range,
      settings.slotMinutes,
    );
    return {
      roomId: room.id,
      seatCount: seats.length,
      slots: slots.map((slot) => ({
        from: slot.from.toISOString(),
        to: slot.to.toISOString(),
        free: slot.free,
      })),
    };
  }

  /** The room, or not found when it does not exist or the caller may not see it. */
  private async visibleRoom(user: JwtPayload, roomId: string): Promise<RoomDto> {
    const room = await this.rooms.findRoomById(roomId);
    if (!room || !canSeeRoom(await visibilityOf(this.permissions, user), room.departmentId)) {
      throw new NotFoundException("room not found");
    }
    return room;
  }
}
