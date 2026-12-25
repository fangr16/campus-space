import { Internal } from "@campus/auth";
import {
  type CreateRoleRequest,
  CreateRoleRequestSchema,
  type DeleteRoleResult,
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
import { Body, Controller, Delete, Get, Param, Post, Put, Query, UseGuards } from "@nestjs/common";
import { RoleManagerGuard } from "./role-manager.guard";
import { RolesService } from "./roles.service";

/** Roles and their permissions, for system administrators (REQ-M1-01, TASK-040). */
@Controller("roles")
@UseGuards(RoleManagerGuard)
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  /** GET /api/platform/roles */
  @Get()
  list(): Promise<RoleDto[]> {
    return this.roles.list();
  }

  /** POST /api/platform/roles  { code, name, description, permissions } */
  @Post()
  create(
    @Body(new ZodValidationPipe(CreateRoleRequestSchema)) body: CreateRoleRequest,
  ): Promise<RoleDto> {
    return this.roles.create(body);
  }

  /** PUT /api/platform/roles/:code  { name, description, permissions } */
  @Put(":code")
  update(
    @Param("code") code: string,
    @Body(new ZodValidationPipe(UpdateRoleRequestSchema)) body: UpdateRoleRequest,
  ): Promise<RoleDto> {
    return this.roles.update(code, body);
  }

  /** DELETE /api/platform/roles/:code: also takes the role from everyone who holds it. */
  @Delete(":code")
  remove(@Param("code") code: string): Promise<DeleteRoleResult> {
    return this.roles.remove(code);
  }
}

/** Finding users and giving them roles (REQ-M1-01), plus the permission lookup for services. */
@Controller("users")
export class UserRolesController {
  constructor(private readonly roles: RolesService) {}

  /** GET /api/platform/users?q= */
  @Get()
  @UseGuards(RoleManagerGuard)
  search(
    @Query(new ZodValidationPipe(UserSearchQuerySchema)) query: UserSearchQuery,
  ): Promise<UserSummary[]> {
    return this.roles.searchUsers(query.q);
  }

  /** PUT /api/platform/users/:id/roles  { roles } */
  @Put(":id/roles")
  @UseGuards(RoleManagerGuard)
  setRoles(
    @Param("id") id: string,
    @Body(new ZodValidationPipe(SetUserRolesRequestSchema)) body: SetUserRolesRequest,
  ): Promise<UserSummary> {
    return this.roles.setUserRoles(id, body.roles);
  }

  /** GET /api/platform/users/internal/:id/permissions: asked by M1 on every management call. */
  @Internal()
  @Get("internal/:id/permissions")
  permissions(@Param("id") id: string): Promise<UserPermissions> {
    return this.roles.permissionsOf(id);
  }
}
