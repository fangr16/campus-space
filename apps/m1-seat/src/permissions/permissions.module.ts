import { CurrentUser } from "@campus/auth";
import { type JwtPayload, type MyPermissions } from "@campus/contracts";
import { Controller, Get, Global, Inject, Module } from "@nestjs/common";
import { holdings, PermissionGuard } from "./permission.guard";
import { HttpPermissionClient, PERMISSIONS, type PermissionClient } from "./permission-client";

/** Tells the page what the caller may manage, so it shows only the ways in that work. */
@Controller("me")
export class MyPermissionsController {
  constructor(@Inject(PERMISSIONS) private readonly permissions: PermissionClient) {}

  /** GET /api/m1/me/permissions */
  @Get("permissions")
  async mine(@CurrentUser() user: JwtPayload): Promise<MyPermissions> {
    return { permissions: await holdings(this.permissions, user.sub) };
  }
}

/** Platform's permissions for M1's management calls (TASK-040). */
@Global()
@Module({
  controllers: [MyPermissionsController],
  providers: [{ provide: PERMISSIONS, useClass: HttpPermissionClient }, PermissionGuard],
  exports: [PERMISSIONS, PermissionGuard],
})
export class PermissionsModule {}
