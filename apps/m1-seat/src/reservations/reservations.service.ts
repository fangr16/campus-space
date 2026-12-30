import { PermissionChecker } from "@campus/auth";
import {
  type CreateReservationRequest,
  type JwtPayload,
  type MyReservationsQuery,
  type NextSlot,
  type NextSlotQuery,
  type ReservationDto,
  ReservationRule,
} from "@campus/contracts";
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { CLOCK, type Clock } from "../clock";
import { canSeeRoom, visibilityOf } from "../rooms/room-visibility";
import { SettingsService } from "../settings/settings.service";
import { bookableMinutes, nextFreeSlot } from "./next-slot";
import { cancelRule, startOfCurrentSlot, validateReservationWindow } from "./reservation-rules";
import {
  CheckedInError,
  NotBookedError,
  ReservationsRepository,
  SeatBlockedError,
  type SeatForReservation,
  SeatRetiredError,
  SeatTakenError,
  UpcomingLimitError,
  UserOverlapError,
} from "./reservations.repository";

const DAY_MS = 24 * 3_600_000;

/**
 * Seat reservations (REQ-M1-04). Rules are checked in application code for a clear error;
 * the seat itself is guarded by the database exclusion constraint, so two concurrent requests
 * for the same seat and window can never both succeed (ADR-0009).
 */
@Injectable()
export class ReservationsService {
  constructor(
    private readonly reservations: ReservationsRepository,
    private readonly settings: SettingsService,
    private readonly permissions: PermissionChecker,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async create(user: JwtPayload, request: CreateReservationRequest): Promise<ReservationDto> {
    const seat = await this.visibleSeat(user, request.seatId);
    const window = { from: new Date(request.from), to: new Date(request.to) };
    const settings = await this.settings.getReservationSettings();
    const now = this.clock.now();
    const rule = validateReservationWindow(window, seat.room, settings, now);
    if (rule) {
      throw new BadRequestException({ message: `reservation violates rule ${rule}`, rule });
    }

    try {
      return await this.reservations.create(
        {
          seatId: seat.id,
          roomId: seat.roomId,
          userId: user.sub,
          username: user.username,
          userDisplayName: user.displayName,
          from: window.from,
          to: window.to,
        },
        { maxUpcoming: settings.maxUpcoming, now },
      );
    } catch (error: unknown) {
      throw conflictFor(error, settings.maxUpcoming);
    }
  }

  /**
   * The earliest window the caller could book on the seat, for "再约" (REQ-M1-07): the length
   * they ask for, capped at the longest allowed, avoiding the seat's statuses and their own
   * reservations. The upcoming limit is left to the booking itself, which explains it.
   */
  async nextSlot(user: JwtPayload, query: NextSlotQuery): Promise<NextSlot> {
    const seat = await this.visibleSeat(user, query.seatId);
    const settings = await this.settings.getReservationSettings();
    const now = this.clock.now();
    const minutes = bookableMinutes(query.minutes, settings);
    // Covers every candidate: starts within the book-ahead days, each at most a day long.
    const range = {
      from: startOfCurrentSlot(now, settings.slotMinutes),
      to: new Date(now.getTime() + (settings.bookAheadDays + 1) * DAY_MS),
    };
    const busy = await this.reservations.busyFor(seat.id, user.sub, range);
    const slot = nextFreeSlot(now, minutes, seat.room, settings, busy);
    return { slot: slot && { from: slot.from.toISOString(), to: slot.to.toISOString() } };
  }

  /**
   * Cancels the caller's own reservation: before it starts, or after it started until its
   * check-in closes if not checked in. Never a violation (REQ-M1-04, REQ-M1-06).
   */
  async cancel(user: JwtPayload, id: string): Promise<ReservationDto> {
    const reservation = await this.reservations.findById(id);
    // Someone else's reservation is reported like a missing one, so ids cannot be probed.
    if (!reservation || reservation.userId !== user.sub) {
      throw new NotFoundException("reservation not found");
    }
    if (reservation.status !== "BOOKED") {
      throw new ConflictException({
        message: `reservation is ${reservation.status}`,
        rule: ReservationRule.NOT_BOOKED,
      });
    }
    const now = this.clock.now();
    const rule = cancelRule(
      {
        from: new Date(reservation.from),
        bookedAt: new Date(reservation.createdAt),
        checkedInAt: reservation.checkedInAt ? new Date(reservation.checkedInAt) : null,
      },
      now,
    );
    if (rule) throw new ConflictException({ message: `cannot cancel: ${rule}`, rule });
    try {
      return await this.reservations.cancel(id, "user", now);
    } catch (error: unknown) {
      if (error instanceof NotBookedError) {
        throw new ConflictException({
          message: "reservation is no longer booked",
          rule: ReservationRule.NOT_BOOKED,
        });
      }
      if (error instanceof CheckedInError) {
        throw new ConflictException({
          message: "reservation was checked in meanwhile",
          rule: ReservationRule.ALREADY_CHECKED_IN,
        });
      }
      throw error;
    }
  }

  listMine(user: JwtPayload, query: MyReservationsQuery): Promise<ReservationDto[]> {
    const after =
      query.before && query.beforeId
        ? { from: new Date(query.before), id: query.beforeId }
        : undefined;
    return this.reservations.listByUser(user.sub, query.limit, after);
  }

  /** The seat, if it and its room are active and the room is open to the caller (REQ-M1-02). */
  private async visibleSeat(user: JwtPayload, seatId: string): Promise<SeatForReservation> {
    const seat = await this.reservations.findSeat(seatId);
    if (
      !seat?.isActive ||
      !seat.room.isActive ||
      !canSeeRoom(await visibilityOf(this.permissions, user), seat.room.departmentId)
    ) {
      throw new NotFoundException("seat not found");
    }
    return seat;
  }
}

/** Turns a refused booking into the HTTP error the student sees; anything else passes through. */
function conflictFor(error: unknown, maxUpcoming: number): unknown {
  if (error instanceof UserOverlapError) {
    return new ConflictException({
      message: "you already hold a seat in this period",
      rule: ReservationRule.USER_OVERLAP,
    });
  }
  if (error instanceof UpcomingLimitError) {
    return new ConflictException({
      message: `you already hold ${maxUpcoming} reservations that have not started`,
      rule: ReservationRule.TOO_MANY_UPCOMING,
      maxUpcoming,
    });
  }
  if (error instanceof SeatBlockedError) {
    return new ConflictException({
      message: "the room is not available in this period",
      rule: ReservationRule.SEAT_BLOCKED,
      blockedBy: error.blockedBy,
    });
  }
  if (error instanceof SeatTakenError) {
    return new ConflictException({
      message: "seat is already taken in this period",
      rule: ReservationRule.SEAT_OVERLAP,
    });
  }
  // Retired meanwhile: answered like a seat that was never there, as visibleSeat does.
  if (error instanceof SeatRetiredError) return new NotFoundException("seat not found");
  return error;
}
