import {
  ADMIN_ROLE,
  BUILT_IN_ROLES,
  GRANTABLE_PERMISSIONS,
  MAX_USERS_FOUND,
  PERMISSION_LABELS,
  Permission,
  type PermissionAuditEntry,
  type RoleDto,
  type UserSummary,
} from "@campus/contracts";
import { Injectable } from "@nestjs/common";
import type { Prisma } from "../../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import { describeAssignment, describeCreate, describeDelete, describeUpdate } from "./role-changes";
import {
  type Conflict,
  closureOf,
  conflictsHeld,
  cycleThrough,
  type Inherits,
  pairOf,
  rolesReaching,
} from "./role-rules";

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

/** The administrator role may not be inherited: that would hand out role management. */
export class InheritAdminError extends Error {}

/** Inheriting `through` would bring the role back to itself. */
export class InheritCycleError extends Error {
  constructor(readonly through: string) {
    super(`inheritance would come back through ${through}`);
  }
}

/** One person, or one role by itself, would hold two roles in conflict. */
export class RolesConflictError extends Error {
  constructor(readonly pairs: Conflict[]) {
    super(`roles in conflict: ${pairs.map((p) => p.join("/")).join(", ")}`);
  }
}

/** A conflict cannot be set while these people hold both roles. */
export class ConflictHeldError extends Error {
  constructor(
    readonly pairs: Conflict[],
    readonly users: string[],
  ) {
    super(`held together by ${users.join(", ")}`);
  }
}

/** The role was deleted meanwhile, between the caller's read and the locked change. */
export class RoleGoneError extends Error {}

/** Who made a change, for the change log. */
export interface Actor {
  id: string;
  name: string;
}

/** What a role should be: its fields, permissions, inherited roles and roles in conflict. */
export interface RoleDraft {
  name: string;
  description: string | null;
  permissions: readonly string[];
  inherits: readonly string[];
  conflictsWith: readonly string[];
}

const ROLE_INCLUDE = {
  permissions: { include: { permission: { select: { code: true } } } },
  inherits: { include: { junior: { select: { code: true } } } },
  conflictsA: { include: { roleB: { select: { code: true } } } },
  conflictsB: { include: { roleA: { select: { code: true } } } },
  _count: { select: { users: true } },
} as const;

const USER_INCLUDE = { roles: { include: { role: { select: { code: true } } } } } as const;

const ALL_PERMISSIONS: readonly string[] = Object.values(Permission);

/**
 * Roles, their permissions and who holds them (REQ-M1-01, REQ-M1-03, TASK-040), with the RBAC
 * hierarchy and separation of duty (REQ-X-07, TASK-088). Every change takes the administrator
 * role's row lock, so changes to roles and assignments never interleave: two administrators
 * removing each other cannot leave nobody in charge, and no conflict slips in between checks.
 * Each change writes one entry to the change log in the same transaction.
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

  /**
   * Creates the role; a taken code surfaces as Prisma's unique violation (P2002). Throws the
   * rule errors above when its inheritance or conflicts break the RBAC rules.
   */
  async createRole(code: string, draft: RoleDraft, actor: Actor): Promise<RoleDto> {
    await this.prisma.$transaction(async (tx) => {
      await lockRoles(tx);
      const created = await tx.role.create({
        data: { code, name: draft.name, description: draft.description },
        select: { id: true },
      });
      await this.grant(tx, created.id, draft.permissions);
      await this.link(tx, created.id, code, draft);
      await audit(tx, actor, "role.create", code, describeCreate(draft, await nameMap(tx)), {
        ...draft,
      });
    });
    return (await this.findRole(code)) as RoleDto;
  }

  /** Replaces the role's grantable permissions, inheritance and conflicts. */
  async updateRole(code: string, draft: RoleDraft, actor: Actor): Promise<RoleDto> {
    await this.prisma.$transaction(async (tx) => {
      await lockRoles(tx);
      const before = (await this.findRoleIn(tx, code)) ?? throwGone();
      const role = await tx.role.update({
        where: { code },
        data: { name: draft.name, description: draft.description },
        select: { id: true },
      });
      await tx.rolePermission.deleteMany({
        where: { roleId: role.id, permission: { code: { in: [...GRANTABLE_PERMISSIONS] } } },
      });
      await this.grant(tx, role.id, draft.permissions);
      await this.link(tx, role.id, code, draft);
      const summary = describeUpdate(before, draft, await nameMap(tx));
      await audit(tx, actor, "role.update", code, summary, { before, after: draft });
    });
    return (await this.findRole(code)) as RoleDto;
  }

  /** Deletes the role and takes it from everyone who held it; returns how many did. */
  deleteRole(code: string, actor: Actor): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      await lockRoles(tx);
      const role = (await this.findRoleIn(tx, code)) ?? throwGone();
      const heirs = (
        await tx.roleInherit.findMany({
          where: { junior: { code } },
          select: { role: { select: { code: true } } },
        })
      ).map((link) => link.role.code);
      await tx.role.delete({ where: { code } });
      const summary = describeDelete(role, heirs, await nameMap(tx));
      await audit(tx, actor, "role.delete", code, summary, { role, heirs });
      return role.userCount;
    });
  }

  /** The change log, newest first. */
  async listAudit(limit: number): Promise<PermissionAuditEntry[]> {
    const rows = await this.prisma.permissionAudit.findMany({
      orderBy: { at: "desc" },
      take: limit,
    });
    return rows.map((row) => ({
      id: row.id,
      at: row.at.toISOString(),
      actorName: row.actorName,
      action: row.action,
      target: row.target,
      summary: row.summary,
    }));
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
  async setUserRoles(userId: string, codes: readonly string[], actor: Actor): Promise<UserSummary> {
    await this.prisma.$transaction(async (tx) => {
      await lockRoles(tx);
      const user = await tx.user.findUnique({ where: { id: userId }, include: USER_INCLUDE });
      if (!user) throw new UserNotFoundError();
      const roles = await tx.role.findMany({
        where: { code: { in: [...codes] } },
        select: { id: true, code: true },
      });
      const missing = codes.filter((code) => !roles.some((r) => r.code === code));
      if (missing.length > 0) throw new UnknownRolesError(missing);
      const graph = await loadGraph(tx);
      const clash = conflictsHeld(codes, graph.inherits, graph.conflicts);
      if (clash.length > 0) throw new RolesConflictError(clash);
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
      const before = user.roles.map((r) => r.role.code);
      const summary = describeAssignment(before, codes, await nameMap(tx));
      await audit(tx, actor, "user.roles", user.username, summary, { before, after: codes });
    });
    return (await this.findUser(userId)) as UserSummary;
  }

  /**
   * What the user may do right now: nothing when unknown or disabled, everything for an
   * administrator, otherwise the permissions of the roles they hold and of every role those
   * inherit, however far down (RBAC1).
   */
  async permissionsOf(userId: string): Promise<string[]> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { isActive: true, roles: { select: { role: { select: { code: true } } } } },
    });
    if (!user?.isActive) return [];
    const held = user.roles.map((r) => r.role.code);
    if (held.includes(ADMIN_ROLE)) return [...ALL_PERMISSIONS];
    const inherits = await loadInherits(this.prisma);
    const rows = await this.prisma.rolePermission.findMany({
      where: { role: { code: { in: [...closureOf(held, inherits)] } } },
      select: { permission: { select: { code: true } } },
    });
    return [...new Set(rows.map((r) => r.permission.code))].sort();
  }

  private async findRoleIn(tx: Tx, code: string): Promise<RoleDto | null> {
    const row = await tx.role.findUnique({ where: { code }, include: ROLE_INCLUDE });
    return row ? toRoleDto(row) : null;
  }

  /**
   * Sets which roles `code` inherits and is in conflict with, then checks the whole picture:
   * no circle, the administrator role never inherited, no role in conflict with what it
   * inherits, and nobody holding two roles in conflict.
   */
  private async link(tx: Tx, roleId: string, code: string, draft: RoleDraft): Promise<void> {
    if (draft.inherits.includes(ADMIN_ROLE)) throw new InheritAdminError();
    if (draft.conflictsWith.includes(code)) throw new RolesConflictError([[code, code]]);
    const wanted = [...new Set([...draft.inherits, ...draft.conflictsWith])];
    const found = await tx.role.findMany({
      where: { code: { in: wanted } },
      select: { id: true, code: true },
    });
    const missing = wanted.filter((c) => !found.some((r) => r.code === c));
    if (missing.length > 0) throw new UnknownRolesError(missing);
    const idOf = new Map(found.map((r) => [r.code, r.id]));

    const before = await loadGraph(tx);
    const through = cycleThrough(code, draft.inherits, before.inherits);
    if (through) throw new InheritCycleError(through);

    await tx.roleInherit.deleteMany({ where: { roleId } });
    await tx.roleInherit.createMany({
      data: draft.inherits.map((c) => ({ roleId, juniorId: idOf.get(c) as string })),
    });
    await tx.roleConflict.deleteMany({ where: { OR: [{ roleAId: roleId }, { roleBId: roleId }] } });
    await tx.roleConflict.createMany({
      data: draft.conflictsWith.map((c) => {
        const other = idOf.get(c) as string;
        return roleId < other
          ? { roleAId: roleId, roleBId: other }
          : { roleAId: other, roleBId: roleId };
      }),
    });

    const graph = await loadGraph(tx);
    const selfClash = [...graph.codes].flatMap((r) =>
      conflictsHeld([r], graph.inherits, graph.conflicts),
    );
    if (selfClash.length > 0) throw new RolesConflictError(dedupe(selfClash));
    // Someone holds both sides of a pair when they hold a role reaching each side; the
    // database answers that per pair, naming at most five people.
    const clashes: { pair: Conflict; users: string[] }[] = [];
    for (const pair of graph.conflicts) {
      const [a, b] = pair.map((side) => rolesReaching(side, graph.codes, graph.inherits));
      const held = await tx.user.findMany({
        where: {
          AND: [
            { roles: { some: { role: { code: { in: a } } } } },
            { roles: { some: { role: { code: { in: b } } } } },
          ],
        },
        select: { username: true },
        orderBy: { username: "asc" },
        take: MAX_NAMED,
      });
      if (held.length > 0) clashes.push({ pair, users: held.map((u) => u.username) });
    }
    if (clashes.length > 0) {
      const users = [...new Set(clashes.flatMap((c) => c.users))].slice(0, MAX_NAMED);
      throw new ConflictHeldError(
        clashes.map((c) => c.pair),
        users,
      );
    }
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

/** At most this many people are named when a conflict is already held. */
const MAX_NAMED = 5;

function throwGone(): never {
  throw new RoleGoneError();
}

/** Serializes every change to roles and assignments (see the class comment). */
async function lockRoles(tx: Tx): Promise<void> {
  await tx.$executeRaw`SELECT 1 FROM "roles" WHERE "code" = ${ADMIN_ROLE} FOR UPDATE`;
}

/** Who inherits what, by role code. */
async function loadInherits(db: Pick<Tx, "roleInherit">): Promise<Inherits> {
  const links = await db.roleInherit.findMany({
    select: { role: { select: { code: true } }, junior: { select: { code: true } } },
  });
  const inherits = new Map<string, string[]>();
  for (const link of links) {
    inherits.set(link.role.code, [...(inherits.get(link.role.code) ?? []), link.junior.code]);
  }
  return inherits;
}

/** Every role code, who inherits what and which pairs are in conflict. */
async function loadGraph(
  db: Pick<Tx, "role" | "roleInherit" | "roleConflict">,
): Promise<{ codes: Set<string>; inherits: Inherits; conflicts: Conflict[] }> {
  const [roles, inherits, conflicts] = await Promise.all([
    db.role.findMany({ select: { code: true } }),
    loadInherits(db),
    db.roleConflict.findMany({
      select: { roleA: { select: { code: true } }, roleB: { select: { code: true } } },
    }),
  ]);
  return {
    codes: new Set(roles.map((r) => r.code)),
    inherits,
    conflicts: conflicts.map((c) => pairOf(c.roleA.code, c.roleB.code)),
  };
}

function dedupe(pairs: readonly Conflict[]): Conflict[] {
  const seen = new Map(pairs.map((p) => [p.join("/"), p]));
  return [...seen.values()];
}

async function nameMap(tx: Tx): Promise<Map<string, string>> {
  const roles = await tx.role.findMany({ select: { code: true, name: true } });
  return new Map(roles.map((r) => [r.code, r.name]));
}

async function audit(
  tx: Tx,
  actor: Actor,
  action: string,
  target: string,
  summary: string,
  detail: object,
): Promise<void> {
  await tx.permissionAudit.create({
    data: { actorId: actor.id, actorName: actor.name, action, target, summary, detail },
  });
}

interface RoleRow {
  code: string;
  name: string;
  description: string | null;
  permissions: { permission: { code: string } }[];
  inherits: { junior: { code: string } }[];
  conflictsA: { roleB: { code: string } }[];
  conflictsB: { roleA: { code: string } }[];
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
    inherits: row.inherits.map((i) => i.junior.code).sort(),
    conflictsWith: [
      ...row.conflictsA.map((c) => c.roleB.code),
      ...row.conflictsB.map((c) => c.roleA.code),
    ].sort(),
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
