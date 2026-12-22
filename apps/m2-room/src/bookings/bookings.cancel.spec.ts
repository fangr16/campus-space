import { ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { BookingDecisionConflict } from "./bookings.repository";
import { BookingsService } from "./bookings.service";

function makeService(repo: Record<string, unknown>) {
  const rooms = { findRoom: vi.fn() };
  return new BookingsService(repo as never, rooms as never);
}

describe("BookingsService.cancel (REQ-M2-05)", () => {
  const booking = { id: "b1", applicantId: "user-1", status: "APPROVED" };

  it("maps a missing booking to 404", async () => {
    const repo = { findById: vi.fn().mockResolvedValue(null) };
    await expect(makeService(repo).cancel("b1", "user-1")).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it("forbids cancelling someone else's booking (403)", async () => {
    const repo = { findById: vi.fn().mockResolvedValue(booking) };
    await expect(makeService(repo).cancel("b1", "user-2")).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it("lets the applicant cancel and delegates to the repository", async () => {
    const cancel = vi.fn().mockResolvedValue({ ...booking, status: "CANCELLED" });
    const repo = { findById: vi.fn().mockResolvedValue(booking), cancel };
    await makeService(repo).cancel("b1", "user-1");
    expect(cancel).toHaveBeenCalledWith("b1");
  });

  it("maps an illegal state to 409", async () => {
    const repo = {
      findById: vi.fn().mockResolvedValue(booking),
      cancel: vi.fn().mockRejectedValue(new BookingDecisionConflict()),
    };
    await expect(makeService(repo).cancel("b1", "user-1")).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
});
