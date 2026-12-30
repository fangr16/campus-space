import { z } from "zod";
import { Role, RoleCodeSchema } from "./auth";

/*
 * Roles and permissions, designed after the RBAC standard (NIST RBAC; REQ-X-07, TASK-087).
 * A permission is one operation on one resource, written module.resource.operation. Every
 * service lets a call through by permission only, never by role name; platform stores which
 * roles hold which permissions and is asked on every call, so a change applies at once.
 * Managing roles is never granted: it stays with system administrators (REQ-M1-01).
 */

export const Permission = {
  /** Book seats; cancelling and checking in to one's own reservations come with it. */
  M1_RESERVATION_CREATE: "m1.reservation.create",
  /** See the rooms of every department, not only campus-wide ones and one's own. */
  M1_ROOM_READ_ALL: "m1.room.read_all",
  /** Create, edit, retire and restore rooms. */
  M1_ROOM_MANAGE: "m1.room.manage",
  /** Place seats and outlets on a room's floor plan. */
  M1_LAYOUT_MANAGE: "m1.layout.manage",
  /** Issue the classroom screen link of a room. */
  M1_SCREEN_MANAGE: "m1.screen.manage",
  M1_VIOLATION_READ: "m1.violation.read",
  M1_VIOLATION_VOID: "m1.violation.void",
  M1_RULES_MANAGE: "m1.rules.manage",
  /** Operations statistics, CSV export included. */
  M1_STATS_READ: "m1.stats.read",
  /** Apply for a whole room; listing and cancelling one's own applications come with it. */
  M2_BOOKING_APPLY: "m2.booking.apply",
  M2_BOOKING_APPROVE: "m2.booking.approve",
  /** Report a fault; following and accepting one's own tickets come with it. */
  M3_TICKET_REPORT: "m3.ticket.report",
  M3_TICKET_DISPATCH: "m3.ticket.dispatch",
  /** Start and complete the repairs assigned to oneself. */
  M3_TICKET_WORK: "m3.ticket.work",
  M3_TICKET_READ_ALL: "m3.ticket.read_all",
  /** Read who changed which role, permission or assignment, and when (TASK-088). */
  AUDIT_READ: "platform.audit.read",
  /** Create roles, choose their permissions, give roles to users: administrators only. */
  ROLE_MANAGE: "platform.role.manage",
} as const;
export type Permission = (typeof Permission)[keyof typeof Permission];

/** How each permission reads on the roles page and in seeds. */
export const PERMISSION_LABELS: Readonly<Record<Permission, string>> = {
  [Permission.M1_RESERVATION_CREATE]: "预约座位（含取消、签到自己的预约）",
  [Permission.M1_ROOM_READ_ALL]: "查看所有院系的自习室",
  [Permission.M1_ROOM_MANAGE]: "管理自习室（新建、修改、注销、恢复）",
  [Permission.M1_LAYOUT_MANAGE]: "编辑平面图（座位、插座）",
  [Permission.M1_SCREEN_MANAGE]: "管理签到屏幕链接",
  [Permission.M1_VIOLATION_READ]: "查看违约记录",
  [Permission.M1_VIOLATION_VOID]: "作废违约",
  [Permission.M1_RULES_MANAGE]: "修改预约规则",
  [Permission.M1_STATS_READ]: "查看运营统计（含导出）",
  [Permission.M2_BOOKING_APPLY]: "申请整教室（查看、撤销自己的申请）",
  [Permission.M2_BOOKING_APPROVE]: "审批整教室申请",
  [Permission.M3_TICKET_REPORT]: "报修（查看、验收自己的工单）",
  [Permission.M3_TICKET_DISPATCH]: "派单",
  [Permission.M3_TICKET_WORK]: "维修处理（开始、完成）",
  [Permission.M3_TICKET_READ_ALL]: "查看全部工单",
  [Permission.AUDIT_READ]: "查看权限变更记录",
  [Permission.ROLE_MANAGE]: "管理角色和权限（只属于系统管理员）",
};

export interface PermissionGroup {
  module: "m1" | "m2" | "m3" | "platform";
  title: string;
  permissions: readonly Permission[];
}

/** The rows of the role × permission matrix, one group per module. */
export const PERMISSION_GROUPS: readonly PermissionGroup[] = [
  {
    module: "m1",
    title: "M1 自习座位",
    permissions: [
      Permission.M1_RESERVATION_CREATE,
      Permission.M1_ROOM_READ_ALL,
      Permission.M1_ROOM_MANAGE,
      Permission.M1_LAYOUT_MANAGE,
      Permission.M1_SCREEN_MANAGE,
      Permission.M1_VIOLATION_READ,
      Permission.M1_VIOLATION_VOID,
      Permission.M1_RULES_MANAGE,
      Permission.M1_STATS_READ,
    ],
  },
  {
    module: "m2",
    title: "M2 整教室预约",
    permissions: [Permission.M2_BOOKING_APPLY, Permission.M2_BOOKING_APPROVE],
  },
  {
    module: "m3",
    title: "M3 物业报修",
    permissions: [
      Permission.M3_TICKET_REPORT,
      Permission.M3_TICKET_DISPATCH,
      Permission.M3_TICKET_WORK,
      Permission.M3_TICKET_READ_ALL,
    ],
  },
  {
    module: "platform",
    title: "公共层",
    permissions: [Permission.AUDIT_READ, Permission.ROLE_MANAGE],
  },
];

/** Everything a role may be given; managing roles is left out on purpose (least privilege). */
export const GRANTABLE_PERMISSIONS = Object.values(Permission).filter(
  (p) => p !== Permission.ROLE_MANAGE,
) as Exclude<Permission, typeof Permission.ROLE_MANAGE>[];
export type GrantablePermission = (typeof GRANTABLE_PERMISSIONS)[number];
export const GrantablePermissionSchema = z.enum(
  GRANTABLE_PERMISSIONS as [GrantablePermission, ...GrantablePermission[]],
);

const ALL_STAFF_AND_STUDENTS = [
  Role.STUDENT,
  Role.ROOM_MANAGER,
  Role.OPS_MANAGER,
  Role.APPROVER,
  Role.MAINTAINER,
];

/**
 * Which built-in roles get a permission when it first appears; administrators then decide (a
 * later seed never gives back what they took away). Each role keeps what the pages offered it
 * before permissions covered every module. Two calls the pages never offered are now refused:
 * booking a seat without the student role (组长 2026-12-24: 约座只给有学生角色的人) and, for
 * someone holding no role at all, reporting a fault. Administrators are not listed: they hold
 * every permission (组长 2026-12-30).
 */
export const DEFAULT_GRANTS: Readonly<Record<Permission, readonly Role[]>> = {
  [Permission.M1_RESERVATION_CREATE]: [Role.STUDENT],
  [Permission.M1_ROOM_READ_ALL]: [Role.ROOM_MANAGER, Role.OPS_MANAGER],
  [Permission.M1_ROOM_MANAGE]: [Role.ROOM_MANAGER],
  [Permission.M1_LAYOUT_MANAGE]: [Role.ROOM_MANAGER],
  [Permission.M1_SCREEN_MANAGE]: [Role.ROOM_MANAGER],
  [Permission.M1_VIOLATION_READ]: [Role.ROOM_MANAGER],
  [Permission.M1_VIOLATION_VOID]: [Role.ROOM_MANAGER],
  [Permission.M1_RULES_MANAGE]: [],
  [Permission.M1_STATS_READ]: [Role.OPS_MANAGER],
  [Permission.M2_BOOKING_APPLY]: [Role.APPROVER, Role.ROOM_MANAGER],
  [Permission.M2_BOOKING_APPROVE]: [Role.APPROVER],
  [Permission.M3_TICKET_REPORT]: ALL_STAFF_AND_STUDENTS,
  [Permission.M3_TICKET_DISPATCH]: [Role.MAINTAINER],
  [Permission.M3_TICKET_WORK]: [Role.MAINTAINER],
  [Permission.M3_TICKET_READ_ALL]: [],
  [Permission.AUDIT_READ]: [],
  [Permission.ROLE_MANAGE]: [],
};

/** What a built-in role holds by default; administrators hold everything. */
export function defaultPermissionsOf(role: Role): Permission[] {
  const all = Object.values(Permission);
  return role === Role.ADMIN ? all : all.filter((p) => DEFAULT_GRANTS[p].includes(role));
}

/** Built-in roles may change their permissions but are never renamed or deleted. */
export const BUILT_IN_ROLES: ReadonlySet<string> = new Set(Object.values(Role));

/** The administrator role always holds every permission and cannot be edited. */
export const ADMIN_ROLE = Role.ADMIN;

const uniqueList = <T extends z.ZodTypeAny>(item: T, max: number) =>
  z
    .array(item)
    .max(max)
    .refine((list) => new Set(list).size === list.length, "entries must be unique");

export const RoleDtoSchema = z.object({
  code: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  builtIn: z.boolean(),
  /** What the role was given itself; inherited permissions come through `inherits`. */
  permissions: z.array(z.string()),
  /** Roles whose permissions this one also holds, directly. */
  inherits: z.array(z.string()),
  /** Roles that may never be held by the same person as this one. */
  conflictsWith: z.array(z.string()),
  /** Users holding the role, active or not; deleting the role takes it from them. */
  userCount: z.number().int().nonnegative(),
});
export type RoleDto = z.infer<typeof RoleDtoSchema>;

/** At most this many roles a role may inherit or be in conflict with. */
export const MAX_ROLE_LINKS = 20;

const roleFields = {
  name: z.string().trim().min(1).max(20),
  description: z.string().trim().max(100).nullable(),
  permissions: uniqueList(GrantablePermissionSchema, GRANTABLE_PERMISSIONS.length),
  /** Roles whose permissions this one also holds (RBAC1 hierarchy, TASK-088). */
  inherits: uniqueList(RoleCodeSchema, MAX_ROLE_LINKS),
  /** Roles that may never be held by the same person (static separation of duty, TASK-088). */
  conflictsWith: uniqueList(RoleCodeSchema, MAX_ROLE_LINKS),
};

/** POST /api/platform/roles; a new role inherits nothing and conflicts with nothing unless told. */
export const CreateRoleRequestSchema = z.object({
  code: RoleCodeSchema,
  ...roleFields,
  inherits: roleFields.inherits.default([]),
  conflictsWith: roleFields.conflictsWith.default([]),
});
export type CreateRoleRequest = z.infer<typeof CreateRoleRequestSchema>;

/**
 * PUT /api/platform/roles/:code replaces the whole role, so every field is required: a body
 * without `inherits` or `conflictsWith` is refused rather than read as "none", which would drop
 * the role's separation of duty unnoticed. A built-in role keeps its name and description.
 */
export const UpdateRoleRequestSchema = z.object(roleFields);
export type UpdateRoleRequest = z.infer<typeof UpdateRoleRequestSchema>;

/** DELETE /api/platform/roles/:code */
export const DeleteRoleResultSchema = z.object({
  /** Users the role was taken from. */
  removedFrom: z.number().int().nonnegative(),
});
export type DeleteRoleResult = z.infer<typeof DeleteRoleResultSchema>;

export const UserSummarySchema = z.object({
  id: z.string(),
  username: z.string(),
  displayName: z.string(),
  departmentId: z.string().nullable(),
  isActive: z.boolean(),
  roles: z.array(z.string()),
});
export type UserSummary = z.infer<typeof UserSummarySchema>;

/** GET /api/platform/users?q=: part of a username or a name; at most 50 answers. */
export const UserSearchQuerySchema = z.object({ q: z.string().trim().min(1).max(40) });
export type UserSearchQuery = z.infer<typeof UserSearchQuerySchema>;
export const MAX_USERS_FOUND = 50;

/** PUT /api/platform/users/:id/roles: the complete set of roles the user should hold. */
export const SetUserRolesRequestSchema = z.object({ roles: uniqueList(RoleCodeSchema, 20) });
export type SetUserRolesRequest = z.infer<typeof SetUserRolesRequestSchema>;

/**
 * GET /api/platform/users/internal/:id/permissions, for services only: what the user may do
 * right now. Empty for an unknown or disabled user.
 */
export const UserPermissionsSchema = z.object({
  userId: z.string(),
  permissions: z.array(z.string()),
});
export type UserPermissions = z.infer<typeof UserPermissionsSchema>;

/** GET /api/m1/me/permissions: what the caller may do in M1 right now, for showing the way in. */
export const MyPermissionsSchema = z.object({ permissions: z.array(z.string()) });
export type MyPermissions = z.infer<typeof MyPermissionsSchema>;

/** 503 from a service that could not ask platform; management waits rather than guess. */
export const PERMISSIONS_UNAVAILABLE = "permissions-unavailable";

/** Why a role change was refused, in the error's `details.rule`. */
export const RoleRule = {
  /** 409: another role already has this code. */
  CODE_TAKEN: "role-code-taken",
  /** 400: built-in roles are never renamed or deleted. */
  BUILT_IN: "built-in-role",
  /** 400: the administrator role always holds everything. */
  ADMIN_FIXED: "admin-role-fixed",
  /** 409: the change would leave no active administrator. */
  LAST_ADMIN: "last-admin",
  /** 400: a role code that does not exist. */
  UNKNOWN_ROLE: "unknown-role",
  /** 409: the inheritance would go round in a circle. */
  INHERIT_CYCLE: "role-inherit-cycle",
  /** 400: no role may inherit the administrator role; that would hand out role management. */
  INHERIT_ADMIN: "role-inherit-admin",
  /** 409: one person would hold two roles in conflict, directly or by inheritance. */
  ROLES_CONFLICT: "roles-conflict",
  /** 409: a conflict cannot be set while someone already holds both roles; `users` names them. */
  CONFLICT_HELD: "roles-held-together",
} as const;
export type RoleRule = (typeof RoleRule)[keyof typeof RoleRule];

/** One change to roles, permissions or assignments (TASK-088), newest first in the list. */
export const PermissionAuditEntrySchema = z.object({
  id: z.string(),
  at: z.iso.datetime(),
  actorName: z.string(),
  /** role.create, role.update, role.delete or user.roles. */
  action: z.string(),
  /** The role code or the username changed. */
  target: z.string(),
  /** What changed, in words: "权限：+作废违约；继承：+学生". */
  summary: z.string(),
});
export type PermissionAuditEntry = z.infer<typeof PermissionAuditEntrySchema>;

export const MAX_AUDIT_ENTRIES = 200;

/** GET /api/platform/permission-audit?limit= */
export const PermissionAuditQuerySchema = z.object({
  limit: z.coerce.number().int().positive().max(MAX_AUDIT_ENTRIES).default(100),
});
export type PermissionAuditQuery = z.infer<typeof PermissionAuditQuerySchema>;
