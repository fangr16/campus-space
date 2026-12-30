import { CurrentUser, RequirePermission } from "@campus/auth";
import { type JwtPayload, Permission } from "@campus/contracts";
import { Body, Controller, Get, Param, Post } from "@nestjs/common";
import { BookingsService } from "./bookings.service";

/**
 * Whole-room booking applications (REQ-M2-01 gate, REQ-M2-02 submission). Who may apply or
 * approve is a permission platform reports on every call, never a role name (REQ-X-07).
 */
@Controller("bookings")
export class BookingsController {
  constructor(private readonly bookings: BookingsService) {}

  /** Only holders of m2.booking.apply may submit (REQ-M2-01); by default students get 403. */
  @RequirePermission(Permission.M2_BOOKING_APPLY)
  @Post()
  submit(@CurrentUser() user: JwtPayload, @Body() body: unknown) {
    return this.bookings.submit(body, user.sub);
  }

  /** REQ-M2-05: the applicant lists only their own bookings. */
  @RequirePermission(Permission.M2_BOOKING_APPLY)
  @Get("mine")
  mine(@CurrentUser() user: JwtPayload) {
    return this.bookings.listMine(user.sub);
  }

  /** Approvers list pending bookings they may decide. */
  @RequirePermission(Permission.M2_BOOKING_APPROVE)
  @Get("pending-approvals")
  pendingApprovals(@CurrentUser() user: JwtPayload) {
    return this.bookings.listPending(user.sub);
  }

  /** REQ-M2-03: record one approver's decision at the current level. */
  @RequirePermission(Permission.M2_BOOKING_APPROVE)
  @Post(":id/decisions")
  decide(@CurrentUser() user: JwtPayload, @Param("id") id: string, @Body() body: unknown) {
    return this.bookings.decide(id, body, user.sub);
  }

  /** REQ-M2-05: the applicant cancels their own booking; APPROVED releases the seats. */
  @RequirePermission(Permission.M2_BOOKING_APPLY)
  @Post(":id/cancel")
  cancel(@CurrentUser() user: JwtPayload, @Param("id") id: string) {
    return this.bookings.cancel(id, user.sub);
  }
}
