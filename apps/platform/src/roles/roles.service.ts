import {
  ADMIN_ROLE,
  BUILT_IN_ROLES,
  type CreateRoleRequest,
  type DeleteRoleResult,
  type RoleDto,
  RoleRule,
  type UpdateRoleRequest,
  type UserPermissions,
  type UserSummary,
} from "@campus/contracts";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  LastAdminError,
  RolesRepository,
  UnknownRolesError,
  UserNotFoundError,
} from "./roles.repository";

/**
 * Role and permission management for system administrators (REQ-M1-01, REQ-M1-03, TASK-040).
 * Built-in roles keep their names and may change permissions only; the administrator role is
 * fixed and always holds everything (组长 2026-12-24). Deleting a role takes it from its holders.
 */
@Injectable()
export class RolesService {
  constructor(private readonly roles: RolesRepository) {}

  list(): Promise<RoleDto[]> {
    return this.roles.listRoles();
  }

  async create(request: CreateRoleRequest): Promise<RoleDto> {
    if (BUILT_IN_ROLES.has(request.code)) throw codeTaken();
    const { permissions, ...role } = request;
    try {
      return await this.roles.createRole(role, permissions);
    } catch (error: unknown) {
      if ((error as { code?: unknown } | null)?.code === "P2002") throw codeTaken();
      throw error;
    }
  }

  async update(code: string, request: UpdateRoleRequest): Promise<RoleDto> {
    const role = await this.existing(code);
    if (code === ADMIN_ROLE) {
      throw new BadRequestException({
        message: "the administrator role always holds every permission",
        rule: RoleRule.ADMIN_FIXED,
      });
    }
    const renamed = role.name !== request.name || role.description !== request.description;
    if (role.builtIn && renamed) {
      throw new BadRequestException({
        message: "a built-in role keeps its name and description",
        rule: RoleRule.BUILT_IN,
      });
    }
    const { permissions, ...fields } = request;
    return this.roles.updateRole(code, fields, permissions);
  }

  async remove(code: string): Promise<DeleteRoleResult> {
    const role = await this.existing(code);
    if (role.builtIn) {
      throw new BadRequestException({
        message: "a built-in role cannot be deleted",
        rule: RoleRule.BUILT_IN,
      });
    }
    return { removedFrom: await this.roles.deleteRole(code) };
  }

  searchUsers(q: string): Promise<UserSummary[]> {
    return this.roles.searchUsers(q);
  }

  async setUserRoles(userId: string, codes: readonly string[]): Promise<UserSummary> {
    try {
      return await this.roles.setUserRoles(userId, codes);
    } catch (error: unknown) {
      if (error instanceof UserNotFoundError) throw new NotFoundException("user not found");
      // A role deleted between our read and our write: told like any role that is gone.
      if ((error as { code?: unknown } | null)?.code === "P2003") {
        throw new BadRequestException({
          message: "a role was deleted meanwhile",
          rule: RoleRule.UNKNOWN_ROLE,
          codes: [],
        });
      }
      if (error instanceof UnknownRolesError) {
        throw new BadRequestException({
          message: "unknown roles",
          rule: RoleRule.UNKNOWN_ROLE,
          codes: error.codes,
        });
      }
      if (error instanceof LastAdminError) {
        throw new ConflictException({
          message: "the system needs at least one active administrator",
          rule: RoleRule.LAST_ADMIN,
        });
      }
      throw error;
    }
  }

  async permissionsOf(userId: string): Promise<UserPermissions> {
    return { userId, permissions: await this.roles.permissionsOf(userId) };
  }

  private async existing(code: string): Promise<RoleDto> {
    const role = await this.roles.findRole(code);
    if (!role) throw new NotFoundException("role not found");
    return role;
  }
}

function codeTaken(): ConflictException {
  return new ConflictException({
    message: "another role already has this code",
    rule: RoleRule.CODE_TAKEN,
  });
}
