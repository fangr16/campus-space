import { describe, expect, it } from "vitest";
import { Role } from "./auth";
import {
  ADMIN_ROLE,
  BUILT_IN_ROLES,
  CreateRoleRequestSchema,
  DEFAULT_GRANTS,
  DeleteRoleResultSchema,
  defaultPermissionsOf,
  GRANTABLE_PERMISSIONS,
  PERMISSION_GROUPS,
  PERMISSION_LABELS,
  Permission,
  PermissionAuditEntrySchema,
  PermissionAuditQuerySchema,
  RoleRule,
  SetUserRolesRequestSchema,
  UpdateRoleRequestSchema,
  UserSearchQuerySchema,
} from "./roles";

const role = {
  code: "librarian",
  name: " 图书馆管理员 ",
  description: null,
  permissions: [Permission.M1_ROOM_MANAGE],
};

describe("permission catalogue (REQ-X-07, TASK-087)", () => {
  const all = Object.values(Permission);

  it("names every permission module.resource.operation and labels each one", () => {
    for (const permission of all) {
      expect(permission).toMatch(/^(m1|m2|m3|platform)\.[a-z_]+\.[a-z_]+$/);
      expect(PERMISSION_LABELS[permission]).toBeTruthy();
    }
    expect(all).toHaveLength(17);
  });

  it("puts each permission in exactly one module group, groups in module order", () => {
    expect(PERMISSION_GROUPS.map((g) => g.module)).toEqual(["m1", "m2", "m3", "platform"]);
    const grouped = PERMISSION_GROUPS.flatMap((g) => g.permissions);
    expect([...grouped].sort()).toEqual([...all].sort());
    for (const group of PERMISSION_GROUPS) {
      expect(group.permissions.every((p) => p.startsWith(`${group.module}.`))).toBe(true);
    }
  });

  it("lets every permission be granted except managing roles, which stays with administrators", () => {
    expect(GRANTABLE_PERMISSIONS).not.toContain(Permission.ROLE_MANAGE);
    expect([...GRANTABLE_PERMISSIONS, Permission.ROLE_MANAGE].sort()).toEqual([...all].sort());
  });

  it("gives the built-in roles what they could do before, and nothing to administrators by list", () => {
    expect(DEFAULT_GRANTS[Permission.M1_RESERVATION_CREATE]).toEqual([Role.STUDENT]);
    expect(DEFAULT_GRANTS[Permission.M2_BOOKING_APPROVE]).toEqual([Role.APPROVER]);
    expect(DEFAULT_GRANTS[Permission.M2_BOOKING_APPLY]).toEqual([Role.APPROVER, Role.ROOM_MANAGER]);
    expect(DEFAULT_GRANTS[Permission.M3_TICKET_DISPATCH]).toEqual([Role.MAINTAINER]);
    expect(DEFAULT_GRANTS[Permission.M3_TICKET_REPORT]).toEqual(
      Object.values(Role).filter((r) => r !== Role.ADMIN),
    );
    expect(DEFAULT_GRANTS[Permission.ROLE_MANAGE]).toEqual([]);
    // Administrators hold everything without being listed (see ADMIN_ROLE).
    for (const permission of all) expect(DEFAULT_GRANTS[permission]).not.toContain(Role.ADMIN);
  });

  it("lists what each built-in role holds by default, everything for administrators", () => {
    expect(defaultPermissionsOf(Role.STUDENT)).toEqual([
      Permission.M1_RESERVATION_CREATE,
      Permission.M3_TICKET_REPORT,
    ]);
    expect(defaultPermissionsOf(Role.OPS_MANAGER)).toEqual([
      Permission.M1_ROOM_READ_ALL,
      Permission.M1_STATS_READ,
      Permission.M3_TICKET_REPORT,
    ]);
    expect(defaultPermissionsOf(Role.ADMIN)).toEqual(Object.values(Permission));
  });

  it("knows the six built-in roles and that admin is one of them", () => {
    expect([...BUILT_IN_ROLES].sort()).toEqual(Object.values(Role).sort());
    expect(BUILT_IN_ROLES.has(ADMIN_ROLE)).toBe(true);
    expect(BUILT_IN_ROLES.has("librarian")).toBe(false);
  });
});

describe("CreateRoleRequestSchema", () => {
  it("takes a role code, a trimmed name and grantable permissions", () => {
    expect(CreateRoleRequestSchema.parse(role)).toEqual({
      ...role,
      name: "图书馆管理员",
      inherits: [],
      conflictsWith: [],
    });
  });

  it("refuses odd codes, empty or long names, role management and repeated permissions", () => {
    const bad = [
      { ...role, code: "Librarian" },
      { ...role, code: "l" },
      { ...role, name: "  " },
      { ...role, name: "名".repeat(21) },
      { ...role, description: "说".repeat(101) },
      { ...role, permissions: [Permission.ROLE_MANAGE] },
      { ...role, permissions: [Permission.M1_ROOM_MANAGE, Permission.M1_ROOM_MANAGE] },
    ];
    for (const request of bad)
      expect(CreateRoleRequestSchema.safeParse(request).success).toBe(false);
  });

  it("lets an update leave out the code and give no permission at all", () => {
    const { code: _code, ...fields } = role;
    const update = { ...fields, permissions: [], inherits: [], conflictsWith: [] };
    expect(UpdateRoleRequestSchema.parse(update)).toMatchObject({ permissions: [] });
  });

  it("refuses an update that leaves out inheritance or conflicts instead of dropping them", () => {
    const { code: _code, ...fields } = role;
    expect(UpdateRoleRequestSchema.safeParse({ ...fields, inherits: [] }).success).toBe(false);
    expect(UpdateRoleRequestSchema.safeParse({ ...fields, conflictsWith: [] }).success).toBe(false);
  });
});

describe("role inheritance, conflicts and the change log (REQ-X-07, TASK-088)", () => {
  it("takes the roles a role inherits and the roles it may not be held with", () => {
    expect(
      CreateRoleRequestSchema.parse({
        ...role,
        inherits: ["student"],
        conflictsWith: ["maintainer"],
      }),
    ).toMatchObject({ inherits: ["student"], conflictsWith: ["maintainer"] });
    for (const bad of [
      { ...role, inherits: ["student", "student"] },
      { ...role, conflictsWith: ["Maintainer"] },
      { ...role, inherits: Array.from({ length: 21 }, (_, i) => `r_${i}`) },
    ]) {
      expect(CreateRoleRequestSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("names the new refusals in details.rule", () => {
    expect(RoleRule.INHERIT_CYCLE).toBe("role-inherit-cycle");
    expect(RoleRule.INHERIT_ADMIN).toBe("role-inherit-admin");
    expect(RoleRule.ROLES_CONFLICT).toBe("roles-conflict");
    expect(RoleRule.CONFLICT_HELD).toBe("roles-held-together");
  });

  it("reads a change log entry and asks for at most 200 at a time", () => {
    const entry = {
      id: "a1",
      at: "2026-12-30T08:00:00.000Z",
      actorName: "系统管理员",
      action: "role.update",
      target: "librarian",
      summary: "权限：+作废违约",
    };
    expect(PermissionAuditEntrySchema.parse(entry)).toEqual(entry);
    expect(PermissionAuditQuerySchema.parse({})).toEqual({ limit: 100 });
    expect(PermissionAuditQuerySchema.safeParse({ limit: "201" }).success).toBe(false);
  });

  it("lets the change log be read by a granted role, never role management itself", () => {
    expect(GRANTABLE_PERMISSIONS).toContain(Permission.AUDIT_READ);
    expect(DEFAULT_GRANTS[Permission.AUDIT_READ]).toEqual([]);
  });
});

describe("users and their roles", () => {
  it("searches by a trimmed part of 1 to 40 characters", () => {
    expect(UserSearchQuerySchema.parse({ q: " 2023 " })).toEqual({ q: "2023" });
    expect(UserSearchQuerySchema.safeParse({ q: "  " }).success).toBe(false);
    expect(UserSearchQuerySchema.safeParse({ q: "x".repeat(41) }).success).toBe(false);
  });

  it("sets a complete list of distinct role codes, none at all included", () => {
    expect(SetUserRolesRequestSchema.parse({ roles: [] })).toEqual({ roles: [] });
    expect(SetUserRolesRequestSchema.safeParse({ roles: ["student", "student"] }).success).toBe(
      false,
    );
    expect(SetUserRolesRequestSchema.safeParse({ roles: ["Student"] }).success).toBe(false);
  });

  it("reports how many people a deleted role was taken from", () => {
    expect(DeleteRoleResultSchema.safeParse({ removedFrom: 2 }).success).toBe(true);
    expect(DeleteRoleResultSchema.safeParse({ removedFrom: -1 }).success).toBe(false);
  });
});
