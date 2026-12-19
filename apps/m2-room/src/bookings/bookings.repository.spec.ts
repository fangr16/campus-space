import { describe, expect, it, vi } from "vitest";
import type { PrismaService } from "../prisma/prisma.service";
import { BookingsRepository, BookingWriteUnavailable } from "./bookings.repository";

const input = {
  roomId: "r1",
  purpose: "seminar",
  attendees: 1,
  from: new Date("2026-12-20T01:00:00Z"),
  to: new Date("2026-12-20T02:00:00Z"),
};

describe("booking transaction retries", () => {
  it("reports temporary unavailability after repeated serialization failures", async () => {
    const transaction = vi.fn().mockRejectedValue({ code: "P2034" });
    const repository = new BookingsRepository({
      $transaction: transaction,
    } as unknown as PrismaService);
    await expect(repository.create(input, "u1", 1, input.to)).rejects.toBeInstanceOf(
      BookingWriteUnavailable,
    );
    expect(transaction).toHaveBeenCalledTimes(3);
  });

  it("does not retry unrelated database failures", async () => {
    const failure = new Error("database unavailable");
    const transaction = vi.fn().mockRejectedValue(failure);
    const repository = new BookingsRepository({
      $transaction: transaction,
    } as unknown as PrismaService);
    await expect(repository.create(input, "u1", 1, input.to)).rejects.toBe(failure);
    expect(transaction).toHaveBeenCalledOnce();
  });
});
