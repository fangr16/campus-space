import {
  ADMIN_ROLE,
  type CreateRoleRequest,
  GRANTABLE_PERMISSIONS,
  type GrantablePermission,
  PERMISSION_GROUPS,
  PERMISSION_LABELS,
  type Permission,
  type RoleDto,
  type UpdateRoleRequest,
} from "@campus/contracts";

/* Pure helpers of the roles and users pages (REQ-M1-01, TASK-040; REQ-X-07, TASK-088). */

export const ROLE_CODE_PATTERN = /^[a-z][a-z0-9_]{1,31}$/;

export interface RoleFormValues {
  code: string;
  name: string;
  description: string;
  permissions: GrantablePermission[];
  inherits: string[];
  conflictsWith: string[];
}

const isGrantable = (p: Permission): p is GrantablePermission =>
  (GRANTABLE_PERMISSIONS as readonly string[]).includes(p);

/** The role form's checkboxes, one group per module; role management is never offered. */
export const PERMISSION_GROUP_OPTIONS = PERMISSION_GROUPS.map((group) => ({
  title: group.title,
  options: group.permissions.filter(isGrantable).map((value) => ({
    value,
    label: PERMISSION_LABELS[value],
  })),
})).filter((group) => group.options.length > 0);

/** The rows of the role × permission matrix, one group per module. */
export const MATRIX_GROUPS = PERMISSION_GROUPS.map((group) => ({
  module: group.module,
  title: group.title,
  rows: group.permissions.map((permission) => ({
    permission,
    label: PERMISSION_LABELS[permission],
    grantable: isGrantable(permission),
  })),
}));

/** Whether a role holds a permission; the administrator holds every one. */
export function holds(role: RoleDto, permission: Permission): boolean {
  return role.code === ADMIN_ROLE || role.permissions.includes(permission);
}

const grantable = (codes: readonly string[]): GrantablePermission[] =>
  GRANTABLE_PERMISSIONS.filter((p) => codes.includes(p));

export function roleFormValues(role: RoleDto | null): RoleFormValues {
  return role
    ? {
        code: role.code,
        name: role.name,
        description: role.description ?? "",
        permissions: grantable(role.permissions),
        inherits: [...role.inherits],
        conflictsWith: [...role.conflictsWith],
      }
    : { code: "", name: "", description: "", permissions: [], inherits: [], conflictsWith: [] };
}

function fields(values: RoleFormValues): UpdateRoleRequest {
  const description = values.description.trim();
  return {
    name: values.name.trim(),
    description: description.length > 0 ? description : null,
    permissions: grantable(values.permissions),
    inherits: values.inherits,
    conflictsWith: values.conflictsWith,
  };
}

export function toCreateRole(values: RoleFormValues): CreateRoleRequest {
  return { code: values.code.trim(), ...fields(values) };
}

export function toUpdateRole(values: RoleFormValues): UpdateRoleRequest {
  return fields(values);
}

/** The administrator role is shown but never edited: it always holds everything. */
export function canEditRole(role: RoleDto): boolean {
  return role.code !== ADMIN_ROLE;
}

export function canDeleteRole(role: RoleDto): boolean {
  return !role.builtIn;
}

/** What deleting the role will do, for its confirmation. */
export function deletePrompt(role: RoleDto): string {
  return role.userCount > 0
    ? `删除后会从 ${role.userCount} 个人身上去掉这个角色，他们马上就不能再做这个角色能做的事。`
    : "现在没有人有这个角色。";
}

/** Role names by code, for showing what a user holds. */
export function roleNames(roles: readonly RoleDto[]): Map<string, string> {
  return new Map(roles.map((r) => [r.code, r.name]));
}

/** "图书馆管理员（librarian）", or the bare code of a role that no longer exists. */
export function roleLabel(code: string, names: ReadonlyMap<string, string>): string {
  const name = names.get(code);
  return name ? `${name}（${code}）` : code;
}

/** The roles `code` inherits, however far down, itself left out. */
function inheritedBy(code: string, byCode: ReadonlyMap<string, RoleDto>): Set<string> {
  const seen = new Set<string>();
  const queue = [...(byCode.get(code)?.inherits ?? [])];
  while (queue.length > 0) {
    const next = queue.pop() as string;
    if (seen.has(next) || next === code) continue;
    seen.add(next);
    queue.push(...(byCode.get(next)?.inherits ?? []));
  }
  return seen;
}

/** How a role holds a permission in the matrix: itself, or through the roles named in `from`. */
export interface Grant {
  on: boolean;
  /** The inherited roles that hold it themselves; empty when the role holds it itself. */
  from: string[];
}

export function grantOf(role: RoleDto, permission: Permission, roles: readonly RoleDto[]): Grant {
  if (holds(role, permission)) return { on: true, from: [] };
  const byCode = new Map(roles.map((r) => [r.code, r]));
  const from = [...inheritedBy(role.code, byCode)]
    .map((code) => byCode.get(code))
    .filter((r): r is RoleDto => r?.permissions.includes(permission) ?? false)
    .map((r) => r.name)
    .sort();
  return { on: from.length > 0, from };
}

interface RoleOption {
  value: string;
  label: string;
}

/**
 * What the form offers to inherit: never the administrator role (that would hand out role
 * management), never the role itself, and no role that already inherits it (a circle). The
 * server checks the same; this only keeps choices that would be refused out of the list.
 */
export function inheritOptions(role: RoleDto | null, roles: readonly RoleDto[]): RoleOption[] {
  const byCode = new Map(roles.map((r) => [r.code, r]));
  return roles
    .filter((r) => r.code !== ADMIN_ROLE && r.code !== role?.code)
    .filter((r) => !(role && inheritedBy(r.code, byCode).has(role.code)))
    .map((r) => ({ value: r.code, label: r.name }));
}

/** What the form offers as roles in conflict: every other role. */
export function conflictOptions(role: RoleDto | null, roles: readonly RoleDto[]): RoleOption[] {
  return roles.filter((r) => r.code !== role?.code).map((r) => ({ value: r.code, label: r.name }));
}

/** "继承：学生" and "互斥：审批人", shown under a role's name; nothing for a role with neither. */
export function roleLinks(role: RoleDto, names: ReadonlyMap<string, string>): string[] {
  const named = (codes: readonly string[]) => codes.map((c) => names.get(c) ?? c).join("、");
  return [
    role.inherits.length > 0 ? `继承：${named(role.inherits)}` : null,
    role.conflictsWith.length > 0 ? `互斥：${named(role.conflictsWith)}` : null,
  ].filter((line): line is string => line !== null);
}

const AUDIT_ACTIONS: Readonly<Record<string, string>> = {
  "role.create": "新建角色",
  "role.update": "修改角色",
  "role.delete": "删除角色",
  "user.roles": "换角色",
};

/** The change log's kind of change, in words. */
export function auditAction(action: string): string {
  return AUDIT_ACTIONS[action] ?? action;
}
