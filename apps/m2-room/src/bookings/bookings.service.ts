import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { BookingInputSchema, roomValidationError } from "./booking-validation";
import {
  BookingConflict,
  BookingsRepository,
  BookingWriteUnavailable,
} from "./bookings.repository";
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
}
