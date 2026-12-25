import {
  ADMIN_ROLE,
  type CreateRoleRequest,
  GRANTABLE_PERMISSIONS,
  type GrantablePermission,
  PERMISSION_LABELS,
  type RoleDto,
  type UpdateRoleRequest,
} from "@campus/contracts";

/* Pure helpers of the roles and users pages (REQ-M1-01, TASK-040). */

export const ROLE_CODE_PATTERN = /^[a-z][a-z0-9_]{1,31}$/;

export interface RoleFormValues {
  code: string;
  name: string;
  description: string;
  permissions: GrantablePermission[];
}

export const PERMISSION_OPTIONS = GRANTABLE_PERMISSIONS.map((value) => ({
  value,
  label: PERMISSION_LABELS[value],
}));

const grantable = (codes: readonly string[]): GrantablePermission[] =>
  GRANTABLE_PERMISSIONS.filter((p) => codes.includes(p));

export function roleFormValues(role: RoleDto | null): RoleFormValues {
  return role
    ? {
        code: role.code,
        name: role.name,
        description: role.description ?? "",
        permissions: grantable(role.permissions),
      }
    : { code: "", name: "", description: "", permissions: [] };
}

function fields(values: RoleFormValues): UpdateRoleRequest {
  const description = values.description.trim();
  return {
    name: values.name.trim(),
    description: description.length > 0 ? description : null,
    permissions: grantable(values.permissions),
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
