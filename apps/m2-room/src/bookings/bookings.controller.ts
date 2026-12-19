import { CurrentUser, Roles } from "@campus/auth";
import { type JwtPayload, Role } from "@campus/contracts";
import { Body, Controller, Post } from "@nestjs/common";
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
}
