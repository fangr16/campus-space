import { CurrentUser, Roles } from "@campus/auth";
import {
  type AdminViolation,
  type AdminViolationQuery,
  AdminViolationQuerySchema,
  type JwtPayload,
  Role,
  type VoidViolationsRequest,
  VoidViolationsRequestSchema,
  type VoidViolationsResult,
} from "@campus/contracts";
import { ZodValidationPipe } from "@campus/nest-common";
import { Body, Controller, Get, HttpCode, Post, Query } from "@nestjs/common";
import { AdminViolationsService } from "./admin-violations.service";

/** No-shows for room managers and administrators (REQ-M1-06 item 11). */
@Controller("admin/violations")
@Roles(Role.ROOM_MANAGER, Role.ADMIN)
export class AdminViolationsController {
  constructor(private readonly violations: AdminViolationsService) {}

  /** GET /api/m1/admin/violations?roomId=&day=&student= */
  @Get()
  list(
    @Query(new ZodValidationPipe(AdminViolationQuerySchema)) query: AdminViolationQuery,
  ): Promise<AdminViolation[]> {
    return this.violations.list(query);
  }

  /** POST /api/m1/admin/violations/void  { ids, reason } */
  @Post("void")
  @HttpCode(200)
  void(
    @CurrentUser() user: JwtPayload,
    @Body(new ZodValidationPipe(VoidViolationsRequestSchema)) body: VoidViolationsRequest,
  ): Promise<VoidViolationsResult> {
    return this.violations.void(user, body);
  }
}
