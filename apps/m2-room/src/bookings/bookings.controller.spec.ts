import { ROLES_KEY } from "@campus/auth";
import { type JwtPayload, Role } from "@campus/contracts";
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

  it("requires approver, room_manager or admin (REQ-M2-01)", () => {
    const roles = new Reflector().get(ROLES_KEY, BookingsController.prototype.submit);
    expect(roles).toEqual([Role.APPROVER, Role.ROOM_MANAGER, Role.ADMIN]);
  });
});

describe("BookingsController approval routes", () => {
  const reflector = new Reflector();

  it("restricts decisions to approver and admin (REQ-M2-03)", () => {
    expect(reflector.get(ROLES_KEY, BookingsController.prototype.decide)).toEqual([
      Role.APPROVER,
      Role.ADMIN,
    ]);
  });

  it("restricts pending-approvals to approver and admin", () => {
    expect(reflector.get(ROLES_KEY, BookingsController.prototype.pendingApprovals)).toEqual([
      Role.APPROVER,
      Role.ADMIN,
    ]);
  });

  it("restricts cancel to booking creators (REQ-M2-05)", () => {
    expect(reflector.get(ROLES_KEY, BookingsController.prototype.cancel)).toEqual([
      Role.APPROVER,
      Role.ROOM_MANAGER,
      Role.ADMIN,
    ]);
  });

  it("restricts mine to booking creators (REQ-M2-05)", () => {
    expect(reflector.get(ROLES_KEY, BookingsController.prototype.mine)).toEqual([
      Role.APPROVER,
      Role.ROOM_MANAGER,
      Role.ADMIN,
    ]);
  });
});
