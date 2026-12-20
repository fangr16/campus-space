import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { BookingDecisionConflict } from "./bookings.repository";
import { BookingsService } from "./bookings.service";

function makeService(repo: Record<string, unknown>) {
  const rooms = { findRoom: vi.fn() };
  return new BookingsService(repo as never, rooms as never);
}

describe("BookingsService.decide", () => {
  const booking = { id: "b1", applicantId: "user-1", currentLevel: 1, status: "PENDING" };

  it("rejects an invalid decision value (400)", async () => {
    const service = makeService({});
    await expect(service.decide("b1", { decision: "MAYBE" }, "user-2")).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it("requires a comment when rejecting (400)", async () => {
    const service = makeService({});
    await expect(service.decide("b1", { decision: "REJECTED" }, "user-2")).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it("maps a missing booking to 404", async () => {
    const repo = { findById: vi.fn().mockResolvedValue(null) };
    await expect(
      makeService(repo).decide("b1", { decision: "APPROVED" }, "user-2"),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("forbids deciding one's own booking (409)", async () => {
    const repo = { findById: vi.fn().mockResolvedValue(booking) };
    await expect(
      makeService(repo).decide("b1", { decision: "APPROVED" }, "user-1"),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("records the decision at the booking's current level", async () => {
    const recordDecision = vi.fn().mockResolvedValue({ ...booking, status: "APPROVED" });
    const repo = { findById: vi.fn().mockResolvedValue(booking), recordDecision };
    await makeService(repo).decide("b1", { decision: "APPROVED", comment: "ok" }, "user-2");
    expect(recordDecision).toHaveBeenCalledWith("b1", 1, "user-2", "APPROVED", "ok");
  });

  it("maps a concurrent level change to 409", async () => {
    const repo = {
      findById: vi.fn().mockResolvedValue(booking),
      recordDecision: vi.fn().mockRejectedValue(new BookingDecisionConflict()),
    };
    await expect(
      makeService(repo).decide("b1", { decision: "APPROVED" }, "user-2"),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

describe("BookingsService queries (REQ-M2-05)", () => {
  it("listMine filters by the caller", async () => {
    const findMine = vi.fn().mockResolvedValue([]);
    await makeService({ findMine }).listMine("user-1");
    expect(findMine).toHaveBeenCalledWith("user-1");
  });

  it("listPending excludes the approver's own bookings", async () => {
    const findPendingApprovals = vi.fn().mockResolvedValue([]);
    await makeService({ findPendingApprovals }).listPending("user-2");
    expect(findPendingApprovals).toHaveBeenCalledWith("user-2");
  });
});
