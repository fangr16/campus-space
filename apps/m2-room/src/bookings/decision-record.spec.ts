import { describe, expect, it, vi } from "vitest";
import type { PrismaService } from "../prisma/prisma.service";
import { BookingDecisionConflict, BookingsRepository } from "./bookings.repository";

function setup() {
  const tx = {
    roomBooking: {
      findUnique: vi
        .fn()
        .mockResolvedValue({ id: "b1", status: "PENDING", currentLevel: 1, requiredLevels: 2 }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    approvalRecord: { create: vi.fn().mockResolvedValue({ id: "a1" }) },
  };
  const transaction = vi.fn((callback: (client: typeof tx) => unknown) => callback(tx));
  return {
    tx,
    repository: new BookingsRepository({ $transaction: transaction } as unknown as PrismaService),
  };
}

describe("recording an approval decision", () => {
  it("advances the level and records the decision", async () => {
    const { tx, repository } = setup();
    const result = await repository.recordDecision("b1", 1, "reviewer", "APPROVED");
    expect(result).toMatchObject({ status: "PENDING", currentLevel: 2 });
    expect(tx.roomBooking.updateMany).toHaveBeenCalledWith({
      where: { id: "b1", status: "PENDING", currentLevel: 1 },
      data: { status: "PENDING", currentLevel: 2 },
    });
    expect(tx.approvalRecord.create).toHaveBeenCalledOnce();
  });

  it("does not record a decision when the level has changed", async () => {
    const { tx, repository } = setup();
    tx.roomBooking.updateMany.mockResolvedValue({ count: 0 });
    await expect(repository.recordDecision("b1", 1, "reviewer", "APPROVED")).rejects.toBeInstanceOf(
      BookingDecisionConflict,
    );
    expect(tx.approvalRecord.create).not.toHaveBeenCalled();
  });
});
