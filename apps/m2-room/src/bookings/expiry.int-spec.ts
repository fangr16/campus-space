import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaService } from "../prisma/prisma.service";
import { BookingsRepository } from "./bookings.repository";
import { ExpiryService } from "./expiry.service";

describe("expiry persistence", () => {
  const prisma = new PrismaService();
  const roomId = randomUUID();
  const now = new Date("2026-12-19T00:00:00Z");
  const scanner = new ExpiryService(
    new BookingsRepository(prisma),
    { now: () => now },
    { intervalMs: 0 },
  );
  beforeAll(() => prisma.$connect());
  afterAll(async () => {
    try {
      await prisma.roomBooking.deleteMany({ where: { roomId } });
    } finally {
      await prisma.$disconnect();
    }
  });

  it("expires only due pending bookings once, even across concurrent scans", async () => {
    const base = {
      roomId,
      applicantId: "expiry-test",
      purpose: "test",
      attendees: 1,
      from: new Date("2026-12-20T01:00:00Z"),
      to: new Date("2026-12-20T02:00:00Z"),
    };
    const rows = await Promise.all([
      prisma.roomBooking.create({ data: { ...base, expiresAt: now } }),
      prisma.roomBooking.create({ data: { ...base, expiresAt: new Date(now.getTime() - 1) } }),
      prisma.roomBooking.create({ data: { ...base, expiresAt: new Date(now.getTime() + 1) } }),
      prisma.roomBooking.create({ data: { ...base, expiresAt: now, status: "APPROVED" } }),
      prisma.roomBooking.create({ data: { ...base, expiresAt: now, status: "REJECTED" } }),
      prisma.roomBooking.create({ data: { ...base, expiresAt: now, status: "CANCELLED" } }),
    ]);
    const counts = await Promise.all([scanner.scan(), scanner.scan()]);
    expect(counts.reduce((total, count) => total + count, 0)).toBe(2);
    expect(await scanner.scan()).toBe(0);
    const saved = await prisma.roomBooking.findMany({
      where: { id: { in: rows.map((row) => row.id) } },
    });
    const statuses = new Map(saved.map((row) => [row.id, row.status]));
    expect(rows.map((row) => statuses.get(row.id))).toEqual([
      "EXPIRED",
      "EXPIRED",
      "PENDING",
      "APPROVED",
      "REJECTED",
      "CANCELLED",
    ]);
  });
  it("does not overwrite a concurrent final approval", async () => {
    const booking = await prisma.roomBooking.create({
      data: {
        roomId,
        applicantId: "expiry-race",
        purpose: "test",
        attendees: 1,
        from: new Date("2026-12-20T01:00:00Z"),
        to: new Date("2026-12-20T02:00:00Z"),
        expiresAt: now,
        requiredLevels: 1,
      },
    });
    const repository = new BookingsRepository(prisma);
    const [decision, scan] = await Promise.allSettled([
      repository.recordDecision(booking.id, 1, "reviewer", "APPROVED"),
      scanner.scan(),
    ]);
    expect(scan.status).toBe("fulfilled");
    const saved = await prisma.roomBooking.findUniqueOrThrow({
      where: { id: booking.id },
      include: { approvals: true },
    });
    if (decision.status === "fulfilled") {
      expect(saved.status).toBe("APPROVED");
      expect(saved.approvals).toHaveLength(1);
    } else {
      expect(saved.status).toBe("EXPIRED");
      expect(saved.approvals).toHaveLength(0);
    }
  });
});
