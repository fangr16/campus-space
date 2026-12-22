import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaService } from "../prisma/prisma.service";
import {
  BookingDecisionConflict,
  BookingNotFound,
  BookingsRepository,
} from "./bookings.repository";

describe("approval transactions", () => {
  const prisma = new PrismaService();
  const repository = new BookingsRepository(prisma, {
    block: async () => {},
    release: async () => {},
  });
  const roomId = randomUUID();

  beforeAll(() => prisma.$connect());
  afterAll(async () => {
    try {
      await prisma.roomBooking.deleteMany({ where: { roomId } });
    } finally {
      await prisma.$disconnect();
    }
  });

  function createBooking() {
    return prisma.roomBooking.create({
      data: {
        roomId,
        applicantId: "applicant",
        purpose: "seminar",
        attendees: 1,
        from: new Date("2026-12-20T01:00:00Z"),
        to: new Date("2026-12-20T02:00:00Z"),
        expiresAt: new Date("2026-12-19T00:00:00Z"),
        requiredLevels: 2,
      },
    });
  }

  it("advances through levels and refuses further decisions after completion", async () => {
    const booking = await createBooking();
    await repository.recordDecision(booking.id, 1, "reviewer-1", "APPROVED");
    await repository.recordDecision(booking.id, 2, "reviewer-2", "APPROVED");
    const saved = await prisma.roomBooking.findUniqueOrThrow({
      where: { id: booking.id },
      include: { approvals: true },
    });
    expect(saved.status).toBe("APPROVED");
    expect(saved.approvals).toHaveLength(2);
    await expect(
      repository.recordDecision(booking.id, 2, "reviewer-3", "APPROVED"),
    ).rejects.toBeInstanceOf(BookingDecisionConflict);
  });

  it("reports a missing booking", async () => {
    await expect(
      repository.recordDecision(randomUUID(), 1, "reviewer", "APPROVED"),
    ).rejects.toBeInstanceOf(BookingNotFound);
  });

  it("allows only one concurrent decision for the same level", async () => {
    const booking = await createBooking();
    const results = await Promise.allSettled([
      repository.recordDecision(booking.id, 1, "reviewer-1", "APPROVED"),
      repository.recordDecision(booking.id, 1, "reviewer-2", "REJECTED", "reason"),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const records = await prisma.approvalRecord.findMany({ where: { bookingId: booking.id } });
    expect(records).toHaveLength(1);
    const saved = await prisma.roomBooking.findUniqueOrThrow({ where: { id: booking.id } });
    expect(saved.currentLevel).toBe(records[0]?.decision === "APPROVED" ? 2 : 1);
    expect(saved.status).toBe(records[0]?.decision === "APPROVED" ? "PENDING" : "REJECTED");
  });
  it("rolls back the final decision when block fails", async () => {
    const booking = await createBooking();
    await repository.recordDecision(booking.id, 1, "reviewer-1", "APPROVED");
    const failing = new BookingsRepository(prisma, {
      block: async () => {
        throw new Error("M1 unavailable");
      },
      release: async () => {},
    });
    await expect(failing.recordDecision(booking.id, 2, "reviewer-2", "APPROVED")).rejects.toThrow(
      "M1 unavailable",
    );
    const saved = await prisma.roomBooking.findUniqueOrThrow({
      where: { id: booking.id },
      include: { approvals: true },
    });
    expect(saved.status).toBe("PENDING");
    expect(saved.currentLevel).toBe(2);
    expect(saved.approvals).toHaveLength(1);
  });
  it("rolls back cancellation when release fails", async () => {
    const booking = await createBooking();
    await prisma.roomBooking.update({ where: { id: booking.id }, data: { status: "APPROVED" } });
    const failing = new BookingsRepository(prisma, {
      block: async () => {},
      release: async () => {
        throw new Error("M1 unavailable");
      },
    });
    await expect(failing.cancel(booking.id)).rejects.toThrow("M1 unavailable");
    const saved = await prisma.roomBooking.findUniqueOrThrow({ where: { id: booking.id } });
    expect(saved.status).toBe("APPROVED");
  });
});
