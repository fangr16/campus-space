import { describe, expect, it, vi } from "vitest";
import { BookingsRepository } from "./bookings.repository";

function makeRepo(prisma: unknown) {
  return new BookingsRepository(prisma as never);
}

describe("BookingsRepository queries", () => {
  it("findById loads one booking", async () => {
    const findUnique = vi.fn().mockResolvedValue({ id: "b1" });
    await makeRepo({ roomBooking: { findUnique } }).findById("b1");
    expect(findUnique).toHaveBeenCalledWith({ where: { id: "b1" } });
  });

  it("findMine filters by applicant, newest first", async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    await makeRepo({ roomBooking: { findMany } }).findMine("user-1");
    expect(findMany).toHaveBeenCalledWith({
      where: { applicantId: "user-1" },
      orderBy: { createdAt: "desc" },
    });
  });

  it("findPendingApprovals returns PENDING bookings excluding the approver's own", async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    await makeRepo({ roomBooking: { findMany } }).findPendingApprovals("user-2");
    expect(findMany).toHaveBeenCalledWith({
      where: { status: "PENDING", NOT: { applicantId: "user-2" } },
      orderBy: { createdAt: "asc" },
    });
  });
});
