import { describe, expect, it } from "vitest";
import { Role } from "./auth";
import {
  ADMIN_ROLE,
  BUILT_IN_ROLES,
  CreateRoleRequestSchema,
  DeleteRoleResultSchema,
  GRANTABLE_PERMISSIONS,
  PERMISSION_LABELS,
  Permission,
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

describe("permissions (TASK-040)", () => {
  it("grants the four M1 permissions and never role management", () => {
    expect([...GRANTABLE_PERMISSIONS]).toEqual([
      Permission.M1_ROOM_MANAGE,
      Permission.M1_VIOLATION_VOID,
      Permission.M1_RULES_MANAGE,
      Permission.M1_STATS_READ,
    ]);
    expect(GRANTABLE_PERMISSIONS).not.toContain(Permission.ROLE_MANAGE);
    for (const permission of Object.values(Permission)) {
      expect(PERMISSION_LABELS[permission]).toBeTruthy();
    }
  });

  it("knows the six built-in roles and that admin is one of them", () => {
    expect([...BUILT_IN_ROLES].sort()).toEqual(Object.values(Role).sort());
    expect(BUILT_IN_ROLES.has(ADMIN_ROLE)).toBe(true);
    expect(BUILT_IN_ROLES.has("librarian")).toBe(false);
  });
});

describe("CreateRoleRequestSchema", () => {
  it("takes a role code, a trimmed name and grantable permissions", () => {
    expect(CreateRoleRequestSchema.parse(role)).toEqual({ ...role, name: "图书馆管理员" });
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
    expect(UpdateRoleRequestSchema.parse({ ...fields, permissions: [] })).toMatchObject({
      permissions: [],
    });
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
