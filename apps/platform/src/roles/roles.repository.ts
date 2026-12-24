import {
  ADMIN_ROLE,
  BUILT_IN_ROLES,
  GRANTABLE_PERMISSIONS,
  MAX_USERS_FOUND,
  PERMISSION_LABELS,
  Permission,
  type RoleDto,
  type UserSummary,
} from "@campus/contracts";
import { Injectable } from "@nestjs/common";
import type { Prisma } from "../../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";

type Tx = Prisma.TransactionClient;

/** A role code that does not exist; `codes` names them. */
export class UnknownRolesError extends Error {
  constructor(readonly codes: string[]) {
    super(`unknown roles: ${codes.join(", ")}`);
  }
}

/** The change would leave no active administrator. */
export class LastAdminError extends Error {}

export class UserNotFoundError extends Error {}

const ROLE_INCLUDE = {
  permissions: { include: { permission: { select: { code: true } } } },
  _count: { select: { users: true } },
} as const;

const USER_INCLUDE = { roles: { include: { role: { select: { code: true } } } } } as const;

const ALL_PERMISSIONS: readonly string[] = Object.values(Permission);

/**
 * Roles, their permissions and who holds them (REQ-M1-01, REQ-M1-03, TASK-040). Changes to the
 * administrator role's members take that role's row lock, so two administrators removing each
 * other at once cannot leave the system without one.
 */
@Injectable()
export class RolesRepository {
  constructor(private readonly prisma: PrismaService) {}

  async listRoles(): Promise<RoleDto[]> {
    const rows = await this.prisma.role.findMany({
      orderBy: { code: "asc" },
      include: ROLE_INCLUDE,
    });
    return rows.map(toRoleDto);
  }

  async findRole(code: string): Promise<RoleDto | null> {
    const row = await this.prisma.role.findUnique({ where: { code }, include: ROLE_INCLUDE });
    return row ? toRoleDto(row) : null;
  }

  /** Creates the role; a taken code surfaces as Prisma's unique violation (P2002). */
  async createRole(
    role: { code: string; name: string; description: string | null },
    permissions: readonly string[],
  ): Promise<RoleDto> {
    await this.prisma.$transaction(async (tx) => {
      const created = await tx.role.create({ data: role, select: { id: true } });
      await this.grant(tx, created.id, permissions);
    });
    return (await this.findRole(role.code)) as RoleDto;
  }

  /** Replaces the role's grantable permissions; others it holds are left as they are. */
  async updateRole(
    code: string,
    fields: { name: string; description: string | null },
    permissions: readonly string[],
  ): Promise<RoleDto> {
    await this.prisma.$transaction(async (tx) => {
      const role = await tx.role.update({ where: { code }, data: fields, select: { id: true } });
      await tx.rolePermission.deleteMany({
        where: { roleId: role.id, permission: { code: { in: [...GRANTABLE_PERMISSIONS] } } },
      });
      await this.grant(tx, role.id, permissions);
    });
    return (await this.findRole(code)) as RoleDto;
  }

  /** Deletes the role and takes it from everyone who held it; returns how many did. */
  deleteRole(code: string): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      const holders = await tx.userRole.count({ where: { role: { code } } });
      await tx.role.delete({ where: { code } });
      return holders;
    });
  }

  async searchUsers(q: string): Promise<UserSummary[]> {
    const contains = { contains: q, mode: "insensitive" as const };
    const rows = await this.prisma.user.findMany({
      where: { OR: [{ username: contains }, { displayName: contains }] },
      orderBy: { username: "asc" },
      take: MAX_USERS_FOUND,
      include: USER_INCLUDE,
    });
    return rows.map(toUserSummary);
  }

  async findUser(id: string): Promise<UserSummary | null> {
    const row = await this.prisma.user.findUnique({ where: { id }, include: USER_INCLUDE });
    return row ? toUserSummary(row) : null;
  }

  /**
   * Gives the user exactly `codes`. Throws UnknownRolesError for codes that do not exist and
   * LastAdminError when it would take the role from the last active administrator.
   */
  async setUserRoles(userId: string, codes: readonly string[]): Promise<UserSummary> {
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM "roles" WHERE "code" = ${ADMIN_ROLE} FOR UPDATE`;
      const user = await tx.user.findUnique({ where: { id: userId }, include: USER_INCLUDE });
      if (!user) throw new UserNotFoundError();
      const roles = await tx.role.findMany({
        where: { code: { in: [...codes] } },
        select: { id: true, code: true },
      });
      const missing = codes.filter((code) => !roles.some((r) => r.code === code));
      if (missing.length > 0) throw new UnknownRolesError(missing);
      const wasAdmin = user.roles.some((r) => r.role.code === ADMIN_ROLE);
      if (wasAdmin && user.isActive && !codes.includes(ADMIN_ROLE)) {
        const others = await tx.user.count({
          where: {
            id: { not: userId },
            isActive: true,
            roles: { some: { role: { code: ADMIN_ROLE } } },
          },
        });
        if (others === 0) throw new LastAdminError();
      }
      await tx.userRole.deleteMany({ where: { userId } });
      await tx.userRole.createMany({ data: roles.map((r) => ({ userId, roleId: r.id })) });
    });
    return (await this.findUser(userId)) as UserSummary;
  }

  /**
   * What the user may do right now: nothing when unknown or disabled, everything for an
   * administrator, otherwise the permissions of the roles they hold.
   */
  async permissionsOf(userId: string): Promise<string[]> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        isActive: true,
        roles: {
          select: {
            role: {
              select: {
                code: true,
                permissions: { select: { permission: { select: { code: true } } } },
              },
            },
          },
        },
      },
    });
    if (!user?.isActive) return [];
    if (user.roles.some((r) => r.role.code === ADMIN_ROLE)) return [...ALL_PERMISSIONS];
    const codes = user.roles.flatMap((r) => r.role.permissions.map((p) => p.permission.code));
    return [...new Set(codes)].sort();
  }

  /** Only active administrators manage roles; checked against the database on every call. */
  async isRoleManager(userId: string): Promise<boolean> {
    const count = await this.prisma.user.count({
      where: { id: userId, isActive: true, roles: { some: { role: { code: ADMIN_ROLE } } } },
    });
    return count > 0;
  }

  /** Links the permissions to the role, creating permission rows that do not exist yet. */
  private async grant(tx: Tx, roleId: string, codes: readonly string[]): Promise<void> {
    for (const code of codes) {
      const permission = await tx.permission.upsert({
        where: { code },
        update: {},
        create: { code, description: PERMISSION_LABELS[code as Permission] ?? code },
        select: { id: true },
      });
      await tx.rolePermission.create({ data: { roleId, permissionId: permission.id } });
    }
  }
}

interface RoleRow {
  code: string;
  name: string;
  description: string | null;
  permissions: { permission: { code: string } }[];
  _count: { users: number };
}

function toRoleDto(row: RoleRow): RoleDto {
  return {
    code: row.code,
    name: row.name,
    description: row.description,
    builtIn: BUILT_IN_ROLES.has(row.code),
    permissions:
      row.code === ADMIN_ROLE
        ? [...ALL_PERMISSIONS]
        : row.permissions.map((p) => p.permission.code).sort(),
    userCount: row._count.users,
  };
}

interface UserRow {
  id: string;
  username: string;
  displayName: string;
  departmentId: string | null;
  isActive: boolean;
  roles: { role: { code: string } }[];
}

function toUserSummary(row: UserRow): UserSummary {
  return {
    id: row.id,
    username: row.username,
    displayName: row.displayName,
    departmentId: row.departmentId,
    isActive: row.isActive,
    roles: row.roles.map((r) => r.role.code).sort(),
  };
}
