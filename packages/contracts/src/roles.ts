import { z } from "zod";
import { Role, RoleCodeSchema } from "./auth";

/*
 * Roles and permissions (REQ-M1-01, REQ-M1-03, REQ-D1-04; TASK-040). Platform stores them and
 * answers who may do what; M1 asks on every management call, so a change applies at once.
 * Only system administrators manage roles, and that right is never granted to another role.
 */

export const Permission = {
  /** Rooms, seats, outlets, classroom screens, retiring and restoring rooms. */
  M1_ROOM_MANAGE: "m1.room.manage",
  M1_VIOLATION_VOID: "m1.violation.void",
  M1_RULES_MANAGE: "m1.rules.manage",
  M1_STATS_READ: "m1.stats.read",
  /** Creating roles, choosing their permissions, giving roles to users: administrators only. */
  ROLE_MANAGE: "platform.role.manage",
} as const;
export type Permission = (typeof Permission)[keyof typeof Permission];

/** What a role may be given (组长 2026-12-24: four M1 permissions). */
export const GRANTABLE_PERMISSIONS = [
  Permission.M1_ROOM_MANAGE,
  Permission.M1_VIOLATION_VOID,
  Permission.M1_RULES_MANAGE,
  Permission.M1_STATS_READ,
] as const;
export type GrantablePermission = (typeof GRANTABLE_PERMISSIONS)[number];
export const GrantablePermissionSchema = z.enum(GRANTABLE_PERMISSIONS);

/** How each permission reads on the roles page and in seeds. */
export const PERMISSION_LABELS: Readonly<Record<Permission, string>> = {
  [Permission.M1_ROOM_MANAGE]: "管理自习室（座位、插座、签到屏幕、注销恢复）",
  [Permission.M1_VIOLATION_VOID]: "作废违约",
  [Permission.M1_RULES_MANAGE]: "改预约规则",
  [Permission.M1_STATS_READ]: "看运营统计",
  [Permission.ROLE_MANAGE]: "管理角色和权限",
};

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
  permissions: z.array(z.string()),
  /** Users holding the role, active or not; deleting the role takes it from them. */
  userCount: z.number().int().nonnegative(),
});
export type RoleDto = z.infer<typeof RoleDtoSchema>;

const roleFields = {
  name: z.string().trim().min(1).max(20),
  description: z.string().trim().max(100).nullable(),
  permissions: uniqueList(GrantablePermissionSchema, GRANTABLE_PERMISSIONS.length),
};

/** POST /api/platform/roles */
export const CreateRoleRequestSchema = z.object({ code: RoleCodeSchema, ...roleFields });
export type CreateRoleRequest = z.infer<typeof CreateRoleRequestSchema>;

/** PUT /api/platform/roles/:code; a built-in role keeps its name and description. */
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
} as const;
export type RoleRule = (typeof RoleRule)[keyof typeof RoleRule];
