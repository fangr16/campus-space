import { CurrentUser, Roles } from "@campus/auth";
import { type JwtPayload, Role } from "@campus/contracts";
import { Body, Controller, Get, Param, Post } from "@nestjs/common";
import { BookingsService } from "./bookings.service";

/** Whole-room booking applications (REQ-M2-01 role gate, REQ-M2-02 submission). */
@Controller("bookings")
export class BookingsController {
  constructor(private readonly bookings: BookingsService) {}

  /** Only approver / room_manager / admin may submit (REQ-M2-01); students get 403. */
  @Roles(Role.APPROVER, Role.ROOM_MANAGER, Role.ADMIN)
  @Post()
  submit(@CurrentUser() user: JwtPayload, @Body() body: unknown) {
    return this.bookings.submit(body, user.sub);
  }

  /** REQ-M2-05: the applicant lists only their own bookings. */
  @Roles(Role.APPROVER, Role.ROOM_MANAGER, Role.ADMIN)
  @Get("mine")
  mine(@CurrentUser() user: JwtPayload) {
    return this.bookings.listMine(user.sub);
  }

  /** Approvers list pending bookings they may decide. */
  @Roles(Role.APPROVER, Role.ADMIN)
  @Get("pending-approvals")
  pendingApprovals(@CurrentUser() user: JwtPayload) {
    return this.bookings.listPending(user.sub);
  }

  /** REQ-M2-03: record one approver's decision at the current level. */
  @Roles(Role.APPROVER, Role.ADMIN)
  @Post(":id/decisions")
  decide(@CurrentUser() user: JwtPayload, @Param("id") id: string, @Body() body: unknown) {
    return this.bookings.decide(id, body, user.sub);
  }

  /** REQ-M2-05: the applicant cancels their own booking; APPROVED releases the seats. */
  @Roles(Role.APPROVER, Role.ROOM_MANAGER, Role.ADMIN)
  @Post(":id/cancel")
  cancel(@CurrentUser() user: JwtPayload, @Param("id") id: string) {
    return this.bookings.cancel(id, user.sub);
  }
}
