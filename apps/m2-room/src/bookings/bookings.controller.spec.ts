import { PERMISSION_KEY } from "@campus/auth";
import { type JwtPayload, Permission, Role } from "@campus/contracts";
import { Reflector } from "@nestjs/core";
import { describe, expect, it, vi } from "vitest";
import { BookingsController } from "./bookings.controller";
import type { BookingsService } from "./bookings.service";

describe("BookingsController", () => {
  it("delegates to the service with the JWT subject as applicantId", async () => {
    const submit = vi.fn().mockResolvedValue({ id: "b1" });
    const controller = new BookingsController({ submit } as unknown as BookingsService);
    const user = { sub: "user-1", roles: [Role.APPROVER] } as JwtPayload;
    const body = {
      roomId: "room-1",
      from: "2026-12-20T01:00:00Z",
      to: "2026-12-20T02:00:00Z",
      purpose: "seminar",
      attendees: 10,
    };

    await controller.submit(user, body);

    expect(submit).toHaveBeenCalledWith(body, "user-1");
  });

  it("requires m2.booking.apply to submit, not a role name (REQ-M2-01, REQ-X-07)", () => {
    const needed = new Reflector().get(PERMISSION_KEY, BookingsController.prototype.submit);
    expect(needed).toEqual([Permission.M2_BOOKING_APPLY]);
  });
});

describe("BookingsController approval routes", () => {
  const reflector = new Reflector();

  it("requires m2.booking.approve to decide (REQ-M2-03)", () => {
    expect(reflector.get(PERMISSION_KEY, BookingsController.prototype.decide)).toEqual([
      Permission.M2_BOOKING_APPROVE,
    ]);
  });

  it("requires m2.booking.approve to list pending approvals", () => {
    expect(reflector.get(PERMISSION_KEY, BookingsController.prototype.pendingApprovals)).toEqual([
      Permission.M2_BOOKING_APPROVE,
    ]);
  });

  it("requires m2.booking.apply to cancel one's own booking (REQ-M2-05)", () => {
    expect(reflector.get(PERMISSION_KEY, BookingsController.prototype.cancel)).toEqual([
      Permission.M2_BOOKING_APPLY,
    ]);
  });

  it("requires m2.booking.apply to list one's own bookings (REQ-M2-05)", () => {
    expect(reflector.get(PERMISSION_KEY, BookingsController.prototype.mine)).toEqual([
      Permission.M2_BOOKING_APPLY,
    ]);
  });
});
