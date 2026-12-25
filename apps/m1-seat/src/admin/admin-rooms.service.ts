import {
  type AdminRoom,
  type AdminRoomChange,
  type AdminRoomDetail,
  AdminRule,
  findLayoutProblems,
  type HoursImpact,
  type HoursImpactQuery,
  type LayoutProblem,
  ReservationCancelReason,
  type RoomInput,
  type RoomLayoutRequest,
  type ScreenLink,
  type UpdateRoomRequest,
} from "@campus/contracts";
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { randomToken, screenPath } from "../check-in/check-in-code";
import { CLOCK, type Clock } from "../clock";
import { SeatNotice } from "../reminders/reminder-rules";
import { insideOpeningHours, type ReservationWindow } from "../reservations/reservation-rules";
import { SettingsService } from "../settings/settings.service";
import { AdminLayoutRepository } from "./admin-layout.repository";
import {
  AdminRoomsRepository,
  type LockedRoom,
  RoomNotFoundError,
  StaleVersionError,
  type Tx,
} from "./admin-rooms.repository";
import { planLayout } from "./layout-plan";

/** What a change did to bookings; the room's new state is read back after commit. */
export type ChangeEffect = Omit<AdminRoomChange, "detail">;

const NO_EFFECT: ChangeEffect = { cancelled: 0 };

const RETIRED = { reason: ReservationCancelReason.RETIRED, notice: SeatNotice.RETIRED };
const HOURS_CHANGED = {
  reason: ReservationCancelReason.HOURS_CHANGED,
  notice: SeatNotice.HOURS_CHANGED,
};

const LAYOUT_MESSAGE: Record<LayoutProblem["rule"], string> = {
  [AdminRule.OUT_OF_BOUNDS]: "a seat or outlet lies outside the floor plan",
  [AdminRule.DUPLICATE_CODE]: "two seats or two outlets share a code",
  [AdminRule.SEATS_TOO_CLOSE]: "two active seats are too close together",
  [AdminRule.UNKNOWN_ITEM]: "a seat or outlet does not belong to this room",
  [AdminRule.SEAT_HAS_HISTORY]: "a seat that was reserved can only be retired, not removed",
  [AdminRule.STALE]: "the room was changed by someone else; reload it first",
  [AdminRule.ROOM_CODE_TAKEN]: "another room already has this code",
};

function layoutRefusal(problem: LayoutProblem): BadRequestException {
  return new BadRequestException({ message: LAYOUT_MESSAGE[problem.rule], ...problem });
}

/**
 * Room management for room managers and administrators (REQ-M1-02, TASK-014): any room,
 * department rooms included (组长 2026-12-24). Rooms are retired, never deleted; retiring a room
 * or a seat, or moving opening hours off a booking, cancels the bookings that have not ended,
 * under way included, and tells the students (组长 2026-12-24). Every change names the version
 * it was based on, so two managers never overwrite each other's edits unseen.
 */
@Injectable()
export class AdminRoomsService {
  constructor(
    private readonly rooms: AdminRoomsRepository,
    private readonly layout: AdminLayoutRepository,
    private readonly settings: SettingsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  list(): Promise<AdminRoom[]> {
    return this.rooms.listRooms();
  }

  async detail(roomId: string): Promise<AdminRoomDetail> {
    const detail = await this.rooms.findDetail(roomId, this.clock.now());
    if (!detail) throw new NotFoundException("room not found");
    return detail;
  }

  async create(input: RoomInput): Promise<AdminRoomChange> {
    try {
      const id = await this.rooms.createRoom(input);
      return { detail: await this.detail(id), ...NO_EFFECT };
    } catch (error: unknown) {
      throw refusal(error);
    }
  }

  /**
   * Saves the room's details. When the opening hours change, booked reservations that have not
   * ended and that the new hours no longer cover are cancelled (the page asks `hoursImpact`
   * first). The floor plan may not shrink under a seat or an outlet.
   */
  async update(roomId: string, request: UpdateRoomRequest): Promise<AdminRoomChange> {
    const { version, ...input } = request;
    const { timezone } = await this.settings.getReservationSettings();
    return this.change(roomId, version, async (tx, room, now) => {
      const placed = await this.rooms.placements(tx, roomId);
      const outside = findLayoutProblems(input, placed.seats, placed.outlets).find(
        (problem) => problem.rule === AdminRule.OUT_OF_BOUNDS,
      );
      if (outside) throw layoutRefusal(outside);
      await this.rooms.updateRoom(tx, roomId, input);
      if (room.openFrom === input.openFrom && room.openTo === input.openTo) return NO_EFFECT;
      const booked = await this.rooms.bookedAhead(tx, { roomId }, now);
      const off = outsideHours(booked, input, timezone).map((r) => r.id);
      return { cancelled: await this.rooms.cancelBooked(tx, off, HOURS_CHANGED, now) };
    });
  }

  /** How many bookings saving these opening hours would cancel, asked before saving them. */
  async hoursImpact(roomId: string, hours: HoursImpactQuery): Promise<HoursImpact> {
    await this.detail(roomId);
    const { timezone } = await this.settings.getReservationSettings();
    const booked = await this.rooms.bookedAhead(this.rooms.reader, { roomId }, this.clock.now());
    return { cancels: outsideHours(booked, hours, timezone).length };
  }

  /**
   * Saves the whole floor plan at once (REQ-M1-10). Seats switched off are retired, which cancels
   * their bookings that have not ended and tells the students (REQ-M1-02); seats added while
   * the room is under repair or booked whole are held like the others.
   */
  saveLayout(roomId: string, request: RoomLayoutRequest): Promise<AdminRoomChange> {
    return this.change(roomId, request.version, async (tx, room, now) => {
      const outcome = planLayout(room, await this.layout.stored(tx, roomId), request);
      if (!outcome.ok) throw layoutRefusal(outcome.problem);
      const { plan } = outcome;
      const retiring =
        plan.retireSeatIds.length > 0
          ? await this.rooms.bookedAhead(tx, { roomId, seatIds: plan.retireSeatIds }, now)
          : [];
      const ids = retiring.map((r) => r.id);
      const cancelled = await this.rooms.cancelBooked(tx, ids, RETIRED, now);
      await this.layout.apply(tx, roomId, plan);
      if (plan.createSeats.length > 0) await this.layout.holdNewSeats(tx, roomId, now);
      return { cancelled };
    });
  }

  /**
   * A new classroom screen link for the room (REQ-M1-05); the old one stops working. The key is
   * only in this answer, so a manager who loses it issues another.
   */
  async issueScreen(roomId: string): Promise<ScreenLink> {
    const key = randomToken();
    const issuedAt = await this.rooms.issueScreen(roomId, key);
    if (!issuedAt) throw new NotFoundException("room not found");
    return { path: screenPath(roomId, key), issuedAt: issuedAt.toISOString() };
  }

  /** Hides the room from students and cancels its bookings that have not ended. */
  retire(roomId: string, version: number): Promise<AdminRoomChange> {
    return this.change(roomId, version, async (tx, room, now) => {
      if (!room.isActive) return NO_EFFECT;
      const booked = await this.rooms.bookedAhead(tx, { roomId }, now);
      const ids = booked.map((r) => r.id);
      const cancelled = await this.rooms.cancelBooked(tx, ids, RETIRED, now);
      await this.rooms.setActive(tx, roomId, false);
      return { cancelled };
    });
  }

  restore(roomId: string, version: number): Promise<AdminRoomChange> {
    return this.change(roomId, version, async (tx) => {
      await this.rooms.setActive(tx, roomId, true);
      return NO_EFFECT;
    });
  }

  /** Runs one locked change of the room and returns the room as it is after commit. */
  async change(
    roomId: string,
    version: number,
    work: (tx: Tx, room: LockedRoom, now: Date) => Promise<ChangeEffect>,
  ): Promise<AdminRoomChange> {
    const now = this.clock.now();
    try {
      const effect = await this.rooms.change(roomId, version, (tx, room) => work(tx, room, now));
      return { detail: await this.detail(roomId), ...effect };
    } catch (error: unknown) {
      throw refusal(error);
    }
  }
}

/** The bookings that the given opening hours no longer cover. */
function outsideHours<T extends ReservationWindow>(
  booked: readonly T[],
  hours: { openFrom: string; openTo: string },
  timeZone: string,
): T[] {
  return booked.filter((r) => !insideOpeningHours(r, hours, timeZone));
}

/** Maps repository and database failures to the HTTP refusal a manager sees. */
function refusal(error: unknown): unknown {
  if (error instanceof RoomNotFoundError) return new NotFoundException("room not found");
  if (error instanceof StaleVersionError) {
    return new ConflictException({
      message: "the room was changed by someone else; reload it first",
      rule: AdminRule.STALE,
    });
  }
  if ((error as { code?: unknown } | null)?.code === "P2002") {
    return new ConflictException({
      message: "another room already has this code",
      rule: AdminRule.ROOM_CODE_TAKEN,
    });
  }
  return error;
}
