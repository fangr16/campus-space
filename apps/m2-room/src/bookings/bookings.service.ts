import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { BookingInputSchema, roomValidationError } from "./booking-validation";
import {
  BookingConflict,
  BookingDecisionConflict,
  BookingNotFound,
  BookingsRepository,
  BookingWriteUnavailable,
} from "./bookings.repository";
import { DecisionInputSchema } from "./decision-input";
import { RoomLookupPort } from "./room-lookup.port";

@Injectable()
export class BookingsService {
  constructor(
    private readonly bookings: BookingsRepository,
    private readonly rooms: RoomLookupPort,
  ) {}

  async submit(body: unknown, applicantId: string, now = new Date()) {
    const parsed = BookingInputSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException("invalid booking fields");
    const input = parsed.data;
    const room = await this.rooms.findRoom(input.roomId);
    if (!room) throw new NotFoundException("room not found");
    const error = roomValidationError(input, room, process.env.ROOM_TIMEZONE ?? "Asia/Shanghai");
    if (error) throw new BadRequestException(error);
    const levels = Number(process.env.M2_BOOKING_APPROVAL_LEVELS ?? 1);
    const hours = Number(process.env.M2_BOOKING_TTL_HOURS ?? 48);
    if (!Number.isSafeInteger(levels) || levels < 1 || !Number.isSafeInteger(hours) || hours < 1) {
      throw new Error("invalid M2 booking configuration");
    }
    const expiresAt = new Date(now.getTime() + hours * 3_600_000);
    if (!Number.isFinite(expiresAt.getTime())) throw new Error("invalid booking deadline");
    try {
      return await this.bookings.create(input, applicantId, levels, expiresAt);
    } catch (error) {
      if (error instanceof BookingConflict) throw new ConflictException("room booking overlaps");
      if (error instanceof BookingWriteUnavailable) {
        throw new ServiceUnavailableException("booking temporarily unavailable");
      }
      throw error;
    }
  }

  /** REQ-M2-03: one approver decides at the current level; own bookings are rejected (409). */
  async decide(id: string, body: unknown, approverId: string) {
    const parsed = DecisionInputSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException("invalid decision input");
    const { decision, comment } = parsed.data;
    const booking = await this.bookings.findById(id);
    if (!booking) throw new NotFoundException("booking not found");
    if (booking.applicantId === approverId) {
      throw new ConflictException("approver cannot decide their own booking");
    }
    try {
      return await this.bookings.recordDecision(
        id,
        booking.currentLevel,
        approverId,
        decision,
        comment,
      );
    } catch (error) {
      if (error instanceof BookingNotFound) throw new NotFoundException("booking not found");
      if (error instanceof BookingDecisionConflict) {
        throw new ConflictException("booking can no longer be decided at this level");
      }
      throw error;
    }
  }

  /** REQ-M2-05: the applicant sees only their own bookings. */
  async listMine(applicantId: string) {
    return this.bookings.findMine(applicantId);
  }

  /** Approvers see pending bookings excluding their own. */
  async listPending(approverId: string) {
    return this.bookings.findPendingApprovals(approverId);
  }

  /** REQ-M2-05: the applicant cancels their own PENDING or APPROVED booking. */
  async cancel(id: string, applicantId: string) {
    const booking = await this.bookings.findById(id);
    if (!booking) throw new NotFoundException("booking not found");
    if (booking.applicantId !== applicantId) {
      throw new ForbiddenException("only the applicant can cancel the booking");
    }
    try {
      return await this.bookings.cancel(id);
    } catch (error) {
      if (error instanceof BookingNotFound) throw new NotFoundException("booking not found");
      if (error instanceof BookingDecisionConflict) {
        throw new ConflictException("booking cannot be cancelled in its current state");
      }
      throw error;
    }
  }
}
