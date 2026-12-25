import {
  type RoomBlockRequest,
  type RoomBlockResult,
  type RoomReleaseRequest,
  SeatBlockRule,
} from "@campus/contracts";
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { CLOCK, type Clock } from "../clock";
import { blockNotice } from "../reminders/reminder-rules";
import { blockRejection, cancelReasonFor, deriveSegments } from "./room-blocks";
import { RoomNotFoundError, SeatStatusRepository, type Tx } from "./seat-status.repository";

/**
 * Whole-room blocks requested by M3 (repair, REQ-X-01) and M2 (approved booking, REQ-X-02).
 * Booked reservations inside a block are cancelled with the reason recorded, never counted as a
 * no-show; a repair wins over a booking and a room under repair takes no new booking (REQ-X-06).
 * Both calls are idempotent per (source, refId) so callers may retry.
 */
@Injectable()
export class SeatStatusService {
  constructor(
    private readonly repository: SeatStatusRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async block(request: RoomBlockRequest): Promise<RoomBlockResult> {
    const { roomId, source, refId } = request;
    const window = { from: new Date(request.from), to: new Date(request.to) };
    if (window.to <= window.from) {
      throw new BadRequestException({
        message: "a block must end after it starts",
        rule: SeatBlockRule.INVALID_WINDOW,
      });
    }
    return this.inRoom(roomId, async (tx, now) => {
      const existing = await this.repository.findBlock(tx, source, refId);
      if (existing && existing.roomId !== roomId) {
        throw new ConflictException({
          message: `${source} ${refId} already blocks another room`,
          rule: SeatBlockRule.ROOM_MISMATCH,
        });
      }
      const active = await this.repository.activeBlocks(tx, roomId);
      const rule = blockRejection(source, refId, active, now);
      if (rule) throw new ConflictException({ message: "the room is under repair", rule });
      await this.repository.saveBlock(
        tx,
        { roomId, source, refId, ...window, reason: request.reason ?? null },
        existing !== null,
      );
      await this.repository.cancelReservationsIn(
        tx,
        roomId,
        window,
        cancelReasonFor(source),
        now,
        blockNotice(source),
      );
      return { roomId, affectedSeats: await this.rederive(tx, roomId, now) };
    });
  }

  release(request: RoomReleaseRequest): Promise<RoomBlockResult> {
    const { roomId, source, refId } = request;
    return this.inRoom(roomId, async (tx, now) => {
      // A reference blocks one room; "releasing" it from another would leave that room held.
      const existing = await this.repository.findBlock(tx, source, refId);
      if (existing && existing.roomId !== roomId) {
        throw new ConflictException({
          message: `${source} ${refId} blocks another room`,
          rule: SeatBlockRule.ROOM_MISMATCH,
        });
      }
      const released = await this.repository.releaseBlock(tx, roomId, source, refId, now);
      if (!released) return { roomId, affectedSeats: 0 };
      return { roomId, affectedSeats: await this.rederive(tx, roomId, now) };
    });
  }

  private async rederive(tx: Tx, roomId: string, now: Date): Promise<number> {
    const segments = deriveSegments(await this.repository.activeBlocks(tx, roomId), now);
    return this.repository.rewriteBlockedRows(tx, roomId, segments, now);
  }

  private async inRoom<T>(roomId: string, work: (tx: Tx, now: Date) => Promise<T>): Promise<T> {
    try {
      return await this.repository.withRoomLock(roomId, (tx) => work(tx, this.clock.now()));
    } catch (error: unknown) {
      if (error instanceof RoomNotFoundError) throw new NotFoundException("room not found");
      if (isUniqueViolation(error)) {
        throw new ConflictException({
          message: "this reference already blocks another room",
          rule: SeatBlockRule.ROOM_MISMATCH,
        });
      }
      throw error;
    }
  }
}

/** Prisma reports a unique-index violation as P2002. */
function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === "P2002";
}
