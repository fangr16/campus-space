import {
  ADMIN_ROLE,
  BUILT_IN_ROLES,
  type CreateRoleRequest,
  type DeleteRoleResult,
  type PermissionAuditEntry,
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
  type Actor,
  ConflictHeldError,
  InheritAdminError,
  InheritCycleError,
  LastAdminError,
  RoleGoneError,
  RolesConflictError,
  RolesRepository,
  UnknownRolesError,
  UserNotFoundError,
} from "./roles.repository";

/**
 * Role and permission management for system administrators (REQ-M1-01, REQ-M1-03, TASK-040).
 * Built-in roles keep their names and may change permissions only; the administrator role is
 * fixed and always holds everything (组长 2026-12-24). Deleting a role takes it from its holders.
 * Inheritance and conflicts follow the RBAC rules (REQ-X-07, TASK-088); every change is logged.
 */
@Injectable()
export class RolesService {
  constructor(private readonly roles: RolesRepository) {}

  list(): Promise<RoleDto[]> {
    return this.roles.listRoles();
  }

  async create(request: CreateRoleRequest, actor: Actor): Promise<RoleDto> {
    if (BUILT_IN_ROLES.has(request.code)) throw codeTaken();
    const { code, ...draft } = request;
    try {
      return await this.roles.createRole(code, draft, actor);
    } catch (error: unknown) {
      if ((error as { code?: unknown } | null)?.code === "P2002") throw codeTaken();
      throw ruleError(error);
    }
  }

  async update(code: string, request: UpdateRoleRequest, actor: Actor): Promise<RoleDto> {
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
    try {
      return await this.roles.updateRole(code, request, actor);
    } catch (error: unknown) {
      throw ruleError(error);
    }
  }

  async remove(code: string, actor: Actor): Promise<DeleteRoleResult> {
    const role = await this.existing(code);
    if (role.builtIn) {
      throw new BadRequestException({
        message: "a built-in role cannot be deleted",
        rule: RoleRule.BUILT_IN,
      });
    }
    try {
      return { removedFrom: await this.roles.deleteRole(code, actor) };
    } catch (error: unknown) {
      throw ruleError(error);
    }
  }

  searchUsers(q: string): Promise<UserSummary[]> {
    return this.roles.searchUsers(q);
  }

  async setUserRoles(userId: string, codes: readonly string[], actor: Actor): Promise<UserSummary> {
    try {
      return await this.roles.setUserRoles(userId, codes, actor);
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
      throw ruleError(error);
    }
  }

  /** The change log of roles, permissions and assignments, newest first. */
  audit(limit: number): Promise<PermissionAuditEntry[]> {
    return this.roles.listAudit(limit);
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

/** The RBAC rule a change broke, as the answer the page explains; anything else unchanged. */
function ruleError(error: unknown): unknown {
  if (error instanceof RoleGoneError) return new NotFoundException("role not found");
  if (error instanceof UnknownRolesError) {
    return new BadRequestException({
      message: "unknown roles",
      rule: RoleRule.UNKNOWN_ROLE,
      codes: error.codes,
    });
  }
  if (error instanceof InheritAdminError) {
    return new BadRequestException({
      message: "no role may inherit the administrator role",
      rule: RoleRule.INHERIT_ADMIN,
    });
  }
  if (error instanceof InheritCycleError) {
    return new ConflictException({
      message: "the inheritance would go round in a circle",
      rule: RoleRule.INHERIT_CYCLE,
      through: error.through,
    });
  }
  if (error instanceof RolesConflictError) {
    return new ConflictException({
      message: "two roles in conflict would be held together",
      rule: RoleRule.ROLES_CONFLICT,
      pairs: error.pairs,
    });
  }
  if (error instanceof ConflictHeldError) {
    return new ConflictException({
      message: "someone already holds both roles",
      rule: RoleRule.CONFLICT_HELD,
      pairs: error.pairs,
      users: error.users,
    });
  }
  return error;
}

function codeTaken(): ConflictException {
  return new ConflictException({
    message: "another role already has this code",
    rule: RoleRule.CODE_TAKEN,
  });
}
