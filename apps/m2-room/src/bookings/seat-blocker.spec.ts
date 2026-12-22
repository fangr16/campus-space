import { describe, expect, it, vi } from "vitest";
import { writeBookingTransition } from "./seat-blocker";

const booking = {
  id: "b1",
  roomId: "r1",
  from: new Date("2026-12-20T01:00:00Z"),
  to: new Date("2026-12-20T02:00:00Z"),
};
function recorder() {
  return {
    block: vi.fn().mockResolvedValue(undefined),
    release: vi.fn().mockResolvedValue(undefined),
  };
}

describe("booking writeback", () => {
  it("blocks the actual booking window on final approval", async () => {
    const blocker = recorder();
    await writeBookingTransition(blocker, booking, "PENDING", "APPROVED");
    expect(blocker.block).toHaveBeenCalledExactlyOnceWith({
      roomId: "r1",
      source: "M2_ROOM_BOOKING",
      refId: "b1",
      from: booking.from.toISOString(),
      to: booking.to.toISOString(),
    });
    expect(blocker.release).not.toHaveBeenCalled();
  });
  it("releases an approved booking on cancellation", async () => {
    const blocker = recorder();
    await writeBookingTransition(blocker, booking, "APPROVED", "CANCELLED");
    expect(blocker.release).toHaveBeenCalledExactlyOnceWith({
      roomId: "r1",
      source: "M2_ROOM_BOOKING",
      refId: "b1",
    });
    expect(blocker.block).not.toHaveBeenCalled();
  });
  it("does not write back intermediate, rejected, expired or pending cancellations", async () => {
    const blocker = recorder();
    for (const status of ["PENDING", "REJECTED", "EXPIRED", "CANCELLED"] as const) {
      await writeBookingTransition(blocker, booking, "PENDING", status);
    }
    expect(blocker.block).not.toHaveBeenCalled();
    expect(blocker.release).not.toHaveBeenCalled();
  });
  it("propagates writeback failure", async () => {
    const blocker = recorder();
    blocker.block.mockRejectedValue(new Error("unavailable"));
    await expect(writeBookingTransition(blocker, booking, "PENDING", "APPROVED")).rejects.toThrow(
      "unavailable",
    );
  });
});
