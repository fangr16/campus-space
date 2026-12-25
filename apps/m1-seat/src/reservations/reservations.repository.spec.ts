import { describe, expect, it, vi } from "vitest";
import type { PrismaService } from "../prisma/prisma.service";
import { isDeadlock, ReservationsRepository } from "./reservations.repository";

const deadlock = () => Object.assign(new Error("deadlock detected"), { meta: { code: "40P01" } });
const row = {
  id: "r1",
  seatId: "s1",
  roomId: "room-1",
  userId: "u1",
  from: new Date("2026-11-10T02:00:00.000Z"),
  to: new Date("2026-11-10T04:00:00.000Z"),
  status: "BOOKED" as const,
  cancelReason: null,
  checkedInAt: null,
  createdAt: new Date("2026-11-10T01:00:00.000Z"),
  seat: { code: "01", room: { code: "LIB-301", name: "图书馆" } },
  violation: null,
};
const input = {
  seatId: "s1",
  roomId: "room-1",
  userId: "u1",
  username: "student",
  userDisplayName: "张同学",
  from: row.from,
  to: row.to,
};
const limits = { maxUpcoming: 3, now: new Date("2026-11-10T01:00:00.000Z") };

describe("isDeadlock", () => {
  it("recognises Postgres' deadlock code and message, nothing else", () => {
    expect(isDeadlock(deadlock())).toBe(true);
    expect(isDeadlock(new Error("ERROR: deadlock detected"))).toBe(true);
    expect(isDeadlock(new Error("connection lost"))).toBe(false);
    expect(isDeadlock("40P01")).toBe(false);
  });
});

describe("ReservationsRepository.create", () => {
  it("retries a booking that Postgres aborted to break a deadlock", async () => {
    const $transaction = vi.fn().mockRejectedValueOnce(deadlock()).mockResolvedValueOnce(row);
    const repository = new ReservationsRepository({ $transaction } as unknown as PrismaService);

    await expect(repository.create(input, limits)).resolves.toMatchObject({
      id: "r1",
      seatCode: "01",
    });
    expect($transaction).toHaveBeenCalledTimes(2);
  });

  it("gives up after three deadlocks and does not retry other errors", async () => {
    const always = vi.fn().mockRejectedValue(deadlock());
    await expect(
      new ReservationsRepository({ $transaction: always } as unknown as PrismaService).create(
        input,
        limits,
      ),
    ).rejects.toThrow("deadlock detected");
    expect(always).toHaveBeenCalledTimes(3);

    const broken = vi.fn().mockRejectedValue(new Error("connection lost"));
    await expect(
      new ReservationsRepository({ $transaction: broken } as unknown as PrismaService).create(
        input,
        limits,
      ),
    ).rejects.toThrow("connection lost");
    expect(broken).toHaveBeenCalledTimes(1);
  });
});
