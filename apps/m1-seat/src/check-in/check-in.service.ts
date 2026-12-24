import { timingSafeEqual } from "node:crypto";
import {
  type JwtPayload,
  type ReservationDto,
  ReservationRule,
  type RoomScreen,
} from "@campus/contracts";
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { CLOCK, type Clock } from "../clock";
import { CheckInRepository } from "./check-in.repository";
import {
  checkInWindowRule,
  codeAt,
  hashScreenKey,
  judgeCode,
  stepOf,
  validUntil,
} from "./check-in-code";

/**
 * Check-in at the seat (REQ-M1-05, ADR-0021): the student types the code on the classroom
 * screen, or scans its QR code, between 15 minutes before and 15 minutes after the start.
 * Five attempts without success lock check-in for ten minutes so the six digits cannot be
 * guessed, also when the guesses arrive in parallel (CheckInRepository.reserveAttempt).
 */
@Injectable()
export class CheckInService {
  constructor(
    private readonly repository: CheckInRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async checkIn(user: JwtPayload, reservationId: string, code: string): Promise<ReservationDto> {
    const now = this.clock.now();
    const reservation = await this.repository.findReservation(reservationId);
    if (!reservation || reservation.userId !== user.sub) {
      throw new NotFoundException("reservation not found");
    }
    if (reservation.status !== "BOOKED") {
      throw refused(`reservation is ${reservation.status}`, ReservationRule.NOT_BOOKED);
    }
    if (reservation.checkedInAt) {
      throw refused("already checked in", ReservationRule.ALREADY_CHECKED_IN);
    }
    const window = checkInWindowRule(reservation.from, reservation.createdAt, now);
    if (window) throw refused("check-in is not open at this time", window);
    if (reservation.checkInLockedUntil && reservation.checkInLockedUntil > now) {
      throw refused("too many wrong codes", ReservationRule.CHECK_IN_LOCKED, {
        lockedUntil: reservation.checkInLockedUntil.toISOString(),
      });
    }
    const screen = await this.repository.findScreen(reservation.roomId);
    if (!screen) {
      throw refused("this room has no check-in screen", ReservationRule.CHECK_IN_UNAVAILABLE);
    }

    // Reserve the attempt before judging, so a burst of parallel guesses meets the lock too.
    const attempt = await this.repository.reserveAttempt(reservation.id, now);
    if (!attempt) {
      const current = await this.repository.findReservation(reservation.id);
      const until = current?.checkInLockedUntil;
      throw refused("too many wrong codes", ReservationRule.CHECK_IN_LOCKED, {
        ...(until ? { lockedUntil: until.toISOString() } : {}),
      });
    }

    const verdict = judgeCode(screen.secret, reservation.roomId, code, now);
    if (verdict === "ok") {
      const done = await this.repository.markCheckedIn(reservation.id, now);
      if (!done) throw refused("reservation changed meanwhile", ReservationRule.NOT_BOOKED);
      return done;
    }
    const { lockedUntil } = attempt;
    throw new BadRequestException({
      message: verdict === "expired" ? "the code has expired" : "the code is wrong",
      rule: verdict === "expired" ? ReservationRule.CODE_EXPIRED : ReservationRule.WRONG_CODE,
      ...(lockedUntil ? { lockedUntil: lockedUntil.toISOString() } : {}),
    });
  }

  /** What the classroom screen shows; an unknown room or a wrong key are the same 404. */
  async screen(roomId: string, key: string | undefined): Promise<RoomScreen> {
    const screen = await this.repository.findScreen(roomId);
    if (!screen || !key || !sameHash(hashScreenKey(key), screen.keyHash)) {
      throw new NotFoundException("screen not found");
    }
    const now = this.clock.now();
    const view = await this.repository.screenView(roomId, now);
    if (!view) throw new NotFoundException("screen not found");
    return {
      roomId,
      roomCode: view.roomCode,
      roomName: view.roomName,
      code: codeAt(screen.secret, roomId, stepOf(now)),
      validUntil: validUntil(now).toISOString(),
      seatCount: view.seatCount,
      freeNow: view.freeNow,
    };
  }
}

function refused(message: string, rule: string, extra: Record<string, string> = {}) {
  return new ConflictException({ message, rule, ...extra });
}

function sameHash(a: string, b: string): boolean {
  return a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
}
