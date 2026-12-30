import { CurrentUser, RequirePermission } from "@campus/auth";
import {
  type AdminViolation,
  type AdminViolationQuery,
  AdminViolationQuerySchema,
  type JwtPayload,
  Permission,
  type VoidViolationsRequest,
  VoidViolationsRequestSchema,
  type VoidViolationsResult,
} from "@campus/contracts";
import { ZodValidationPipe } from "@campus/nest-common";
import { Body, Controller, Get, HttpCode, Post, Query } from "@nestjs/common";
import { AdminViolationsService } from "./admin-violations.service";

/** No-shows, for whoever holds "作废违约" right now (REQ-M1-06 item 11, TASK-040). */
@Controller("admin/violations")
@RequirePermission(Permission.M1_VIOLATION_READ, Permission.M1_VIOLATION_VOID)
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
  @RequirePermission(Permission.M1_VIOLATION_VOID)
  @Post("void")
  @HttpCode(200)
  void(
    @CurrentUser() user: JwtPayload,
    @Body(new ZodValidationPipe(VoidViolationsRequestSchema)) body: VoidViolationsRequest,
  ): Promise<VoidViolationsResult> {
    return this.violations.void(user, body);
  }
}
