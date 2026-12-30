import { CurrentUser, Internal, PermissionChecker, RequirePermission } from "@campus/auth";
import {
  type CreateRoleRequest,
  CreateRoleRequestSchema,
  type DeleteRoleResult,
  type JwtPayload,
  type MyPermissions,
  Permission,
  type PermissionAuditEntry,
  type PermissionAuditQuery,
  PermissionAuditQuerySchema,
  type RoleDto,
  type SetUserRolesRequest,
  SetUserRolesRequestSchema,
  type UpdateRoleRequest,
  UpdateRoleRequestSchema,
  type UserPermissions,
  type UserSearchQuery,
  UserSearchQuerySchema,
  type UserSummary,
} from "@campus/contracts";
import { ZodValidationPipe } from "@campus/nest-common";
import { Body, Controller, Delete, Get, Param, Post, Put, Query } from "@nestjs/common";
import type { Actor } from "./roles.repository";
import { RolesService } from "./roles.service";

/**
 * Roles and their permissions, for system administrators (REQ-M1-01, TASK-040). Allowed by the
 * permission to manage roles, which only administrators hold (REQ-X-07), read from the database
 * on every call, so someone whose administrator role was just taken away is refused at once.
 */
@Controller("roles")
@RequirePermission(Permission.ROLE_MANAGE)
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  /** GET /api/platform/roles */
  @Get()
  list(): Promise<RoleDto[]> {
    return this.roles.list();
  }

  /** POST /api/platform/roles  { code, name, description, permissions, inherits, conflictsWith } */
  @Post()
  create(
    @CurrentUser() user: JwtPayload,
    @Body(new ZodValidationPipe(CreateRoleRequestSchema)) body: CreateRoleRequest,
  ): Promise<RoleDto> {
    return this.roles.create(body, actorOf(user));
  }

  /** PUT /api/platform/roles/:code  { name, description, permissions, inherits, conflictsWith } */
  @Put(":code")
  update(
    @CurrentUser() user: JwtPayload,
    @Param("code") code: string,
    @Body(new ZodValidationPipe(UpdateRoleRequestSchema)) body: UpdateRoleRequest,
  ): Promise<RoleDto> {
    return this.roles.update(code, body, actorOf(user));
  }

  /** DELETE /api/platform/roles/:code: also takes the role from everyone who holds it. */
  @Delete(":code")
  remove(@CurrentUser() user: JwtPayload, @Param("code") code: string): Promise<DeleteRoleResult> {
    return this.roles.remove(code, actorOf(user));
  }
}

/** Finding users and giving them roles (REQ-M1-01), plus the permission lookup for services. */
@Controller("users")
export class UserRolesController {
  constructor(private readonly roles: RolesService) {}

  /** GET /api/platform/users?q= */
  @Get()
  @RequirePermission(Permission.ROLE_MANAGE)
  search(
    @Query(new ZodValidationPipe(UserSearchQuerySchema)) query: UserSearchQuery,
  ): Promise<UserSummary[]> {
    return this.roles.searchUsers(query.q);
  }

  /** PUT /api/platform/users/:id/roles  { roles } */
  @Put(":id/roles")
  @RequirePermission(Permission.ROLE_MANAGE)
  setRoles(
    @CurrentUser() user: JwtPayload,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(SetUserRolesRequestSchema)) body: SetUserRolesRequest,
  ): Promise<UserSummary> {
    return this.roles.setUserRoles(id, body.roles, actorOf(user));
  }

  /** GET /api/platform/users/internal/:id/permissions: asked by M1 on every management call. */
  @Internal()
  @Get("internal/:id/permissions")
  permissions(@Param("id") id: string): Promise<UserPermissions> {
    return this.roles.permissionsOf(id);
  }
}

/** Who changed which role, permission or assignment, and when (TASK-088). */
@Controller("permission-audit")
export class PermissionAuditController {
  constructor(private readonly roles: RolesService) {}

  /** GET /api/platform/permission-audit?limit= */
  @Get()
  @RequirePermission(Permission.AUDIT_READ)
  list(
    @Query(new ZodValidationPipe(PermissionAuditQuerySchema)) query: PermissionAuditQuery,
  ): Promise<PermissionAuditEntry[]> {
    return this.roles.audit(query.limit);
  }
}

/** The person making a change, as the change log names them. */
function actorOf(user: JwtPayload): Actor {
  return { id: user.sub, name: user.displayName };
}

/** What the signed-in person may do, so pages offer only the ways in that work (REQ-X-07). */
@Controller("me")
export class MyPermissionsController {
  constructor(private readonly permissions: PermissionChecker) {}

  /** GET /api/platform/me/permissions */
  @Get("permissions")
  async mine(@CurrentUser() user: JwtPayload): Promise<MyPermissions> {
    return { permissions: await this.permissions.of(user.sub) };
  }
}
