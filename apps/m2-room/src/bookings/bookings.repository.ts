import { Inject, Injectable, Optional } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { type ApprovalDecision, applyDecision, canTransition } from "./booking-status";
import type { BookingInput } from "./booking-validation";
import { SeatBlocker, writeBookingTransition } from "./seat-blocker";

export class BookingConflict extends Error {}
export class BookingWriteUnavailable extends Error {}
export class BookingDecisionConflict extends Error {}
export class BookingNotFound extends Error {}

@Injectable()
export class BookingsRepository {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() @Inject(SeatBlocker) private readonly blocker?: SeatBlocker,
  ) {}

  /** Conditional update prevents a scan from overwriting a concurrent decision. */
  async expirePending(now: Date): Promise<number> {
    const result = await this.prisma.roomBooking.updateMany({
      where: { status: "PENDING", expiresAt: { lte: now } },
      data: { status: "EXPIRED" },
    });
    return result.count;
  }

  async recordDecision(
    bookingId: string,
    level: number,
    approverId: string,
    decision: ApprovalDecision,
    comment?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const booking = await tx.roomBooking.findUnique({ where: { id: bookingId } });
      if (!booking) throw new BookingNotFound("booking not found");
      if (booking.status !== "PENDING" || booking.currentLevel !== level) {
        throw new BookingDecisionConflict("approval level has changed");
      }
      const next = applyDecision(booking, decision);
      const updated = await tx.roomBooking.updateMany({
        where: { id: bookingId, status: "PENDING", currentLevel: level },
        data: { status: next.status, currentLevel: next.currentLevel },
      });
      if (updated.count !== 1) throw new BookingDecisionConflict("approval level has changed");
      await tx.approvalRecord.create({
        data: { bookingId, level, approverId, decision, comment },
      });
      await writeBookingTransition(this.blocker, booking, booking.status, next.status);
      return { ...booking, ...next };
    });
  }

  async cancel(bookingId: string) {
    return this.prisma.$transaction(async (tx) => {
      const booking = await tx.roomBooking.findUnique({ where: { id: bookingId } });
      if (!booking) throw new BookingNotFound("booking not found");
      if (!canTransition(booking.status, "CANCELLED")) {
        throw new BookingDecisionConflict("booking cannot be cancelled");
      }
      const updated = await tx.roomBooking.updateMany({
        where: { id: booking.id, status: booking.status, currentLevel: booking.currentLevel },
        data: { status: "CANCELLED" },
      });
      if (updated.count !== 1) throw new BookingDecisionConflict("booking status has changed");
      await writeBookingTransition(this.blocker, booking, booking.status, "CANCELLED");
      return { ...booking, status: "CANCELLED" as const };
    });
  }

  /** Check and insert in one serializable transaction. Retry serialization conflicts. */
  async create(input: BookingInput, applicantId: string, requiredLevels: number, expiresAt: Date) {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.prisma.$transaction(
          async (tx) => {
            const existing = await tx.roomBooking.findFirst({
              where: {
                roomId: input.roomId,
                status: { in: ["PENDING", "APPROVED"] },
                from: { lt: input.to },
                to: { gt: input.from },
              },
              select: { id: true },
            });
            if (existing) throw new BookingConflict("room booking overlaps");
            return tx.roomBooking.create({
              data: { ...input, applicantId, requiredLevels, expiresAt },
            });
          },
          { isolationLevel: "Serializable" },
        );
      } catch (error) {
        const retryable =
          typeof error === "object" && error !== null && "code" in error && error.code === "P2034";
        if (!retryable) throw error;
        if (attempt >= 2)
          throw new BookingWriteUnavailable("booking transaction retry limit reached");
      }
    }
  }

  async findById(id: string) {
    return this.prisma.roomBooking.findUnique({ where: { id } });
  }

  /** REQ-M2-05: only the applicant's own bookings, newest first. */
  async findMine(applicantId: string) {
    return this.prisma.roomBooking.findMany({
      where: { applicantId },
      orderBy: { createdAt: "desc" },
    });
  }

  /** Pending bookings excluding the approver's own (self-decision is rejected at write time). */
  async findPendingApprovals(approverId: string) {
    return this.prisma.roomBooking.findMany({
      where: { status: "PENDING", NOT: { applicantId: approverId } },
      orderBy: { createdAt: "asc" },
    });
  }
}
