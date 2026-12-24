import { CurrentUser } from "@campus/auth";
import type { JwtPayload, ViolationSummary } from "@campus/contracts";
import { Controller, Get } from "@nestjs/common";
import { RemindersService } from "./reminders.service";

/** A signed-in student reads only their own violation count (REQ-M1-06). */
@Controller("violations")
export class ViolationsController {
  constructor(private readonly reminders: RemindersService) {}

  /** GET /api/m1/violations/me */
  @Get("me")
  mine(@CurrentUser() user: JwtPayload): Promise<ViolationSummary> {
    return this.reminders.violationSummary(user.sub);
  }
}
