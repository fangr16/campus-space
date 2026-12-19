import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaService } from "../prisma/prisma.service";
import { BookingConflict, BookingsRepository } from "./bookings.repository";

describe("booking persistence", () => {
  const prisma = new PrismaService();
  const repository = new BookingsRepository(prisma);
  const roomId = randomUUID();
  const adjacentRoomId = randomUUID();
  const input = {
    roomId,
    purpose: "seminar",
    attendees: 10,
    from: new Date("2026-12-20T01:00:00Z"),
    to: new Date("2026-12-20T02:00:00Z"),
  };
  const expiresAt = new Date("2026-12-19T00:00:00Z");

  beforeAll(() => prisma.$connect());
  afterAll(async () => {
    try {
      await prisma.roomBooking.deleteMany({ where: { roomId: { in: [roomId, adjacentRoomId] } } });
    } finally {
      await prisma.$disconnect();
    }
  });

  it("allows only one concurrent overlapping booking", async () => {
    const results = await Promise.allSettled([
      repository.create(input, "applicant-1", 1, expiresAt),
      repository.create(input, "applicant-2", 1, expiresAt),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((result) => result.status === "rejected");
    expect(rejected?.reason).toBeInstanceOf(BookingConflict);
    expect(await prisma.roomBooking.count({ where: { roomId } })).toBe(1);
  });

  it("allows an adjacent booking", async () => {
    await repository.create({ ...input, roomId: adjacentRoomId }, "applicant-2", 1, expiresAt);
    await repository.create(
      { ...input, roomId: adjacentRoomId, from: input.to, to: new Date("2026-12-20T03:00:00Z") },
      "applicant-3",
      1,
      expiresAt,
    );
    expect(await prisma.roomBooking.count({ where: { roomId: adjacentRoomId } })).toBe(2);
  });
});
