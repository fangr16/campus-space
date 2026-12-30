import type { RoleDto } from "@campus/contracts";
import { describe, expect, it } from "vitest";
import {
  canDeleteRole,
  canEditRole,
  deletePrompt,
  holds,
  MATRIX_GROUPS,
  PERMISSION_GROUP_OPTIONS,
  ROLE_CODE_PATTERN,
  roleFormValues,
  roleLabel,
  roleNames,
  toCreateRole,
  toUpdateRole,
} from "./roles-admin.model";

const role = (patch: Partial<RoleDto> = {}): RoleDto => ({
  code: "librarian",
  name: "图书馆管理员",
  description: null,
  builtIn: false,
  permissions: ["m1.room.manage", "platform.role.manage"],
  userCount: 3,
  ...patch,
});

describe("role × permission matrix (REQ-X-07)", () => {
  it("lists every permission under its module, role management marked as not grantable", () => {
    expect(MATRIX_GROUPS.map((g) => [g.title, g.rows.length])).toEqual([
      ["M1 自习座位", 9],
      ["M2 整教室预约", 2],
      ["M3 物业报修", 4],
      ["公共层", 1],
    ]);
    expect(MATRIX_GROUPS[3]?.rows[0]).toMatchObject({
      permission: "platform.role.manage",
      grantable: false,
    });
  });

  it("shows the administrator holding everything and other roles what they were given", () => {
    expect(holds(role({ code: "admin", permissions: [] }), "m2.booking.approve")).toBe(true);
    expect(holds(role(), "m1.room.manage")).toBe(true);
    expect(holds(role(), "m2.booking.approve")).toBe(false);
  });
});

describe("role form", () => {
  it("offers every grantable permission, grouped by module, never role management (REQ-X-07)", () => {
    expect(PERMISSION_GROUP_OPTIONS.map((g) => g.title)).toEqual([
      "M1 自习座位",
      "M2 整教室预约",
      "M3 物业报修",
    ]);
    const offered = PERMISSION_GROUP_OPTIONS.flatMap((g) => g.options.map((o) => o.value));
    expect(offered).toHaveLength(15);
    expect(offered).not.toContain("platform.role.manage");
    expect(PERMISSION_GROUP_OPTIONS[1]?.options.map((o) => o.label)).toEqual([
      "申请整教室（查看、撤销自己的申请）",
      "审批整教室申请",
    ]);
  });

  it("starts from a role keeping only what may be granted, and trims what was typed", () => {
    const values = roleFormValues(role());
    expect(values).toEqual({
      code: "librarian",
      name: "图书馆管理员",
      description: "",
      permissions: ["m1.room.manage"],
    });
    expect(
      toCreateRole({ ...values, code: " helper ", name: " 助理 ", description: "  " }),
    ).toEqual({
      code: "helper",
      name: "助理",
      description: null,
      permissions: ["m1.room.manage"],
    });
    expect(toUpdateRole({ ...values, description: " 管图书馆的老师 " }).description).toBe(
      "管图书馆的老师",
    );
    expect(roleFormValues(null)).toEqual({ code: "", name: "", description: "", permissions: [] });
  });

  it("accepts the codes the server accepts", () => {
    expect(ROLE_CODE_PATTERN.test("lib_admin2")).toBe(true);
    expect(ROLE_CODE_PATTERN.test("Lib")).toBe(false);
    expect(ROLE_CODE_PATTERN.test("x")).toBe(false);
  });
});

describe("role rules on the page", () => {
  it("never edits the administrator role and never deletes a built-in one", () => {
    expect(canEditRole(role({ code: "admin", builtIn: true }))).toBe(false);
    expect(canEditRole(role({ code: "room_manager", builtIn: true }))).toBe(true);
    expect(canDeleteRole(role({ code: "room_manager", builtIn: true }))).toBe(false);
    expect(canDeleteRole(role())).toBe(true);
  });

  it("says how many people a deletion takes the role from", () => {
    expect(deletePrompt(role())).toBe(
      "删除后会从 3 个人身上去掉这个角色，他们马上就不能再做这个角色能做的事。",
    );
    expect(deletePrompt(role({ userCount: 0 }))).toBe("现在没有人有这个角色。");
  });

  it("names roles by code and falls back to the code of one that is gone", () => {
    const names = roleNames([role()]);
    expect(roleLabel("librarian", names)).toBe("图书馆管理员（librarian）");
    expect(roleLabel("ghost", names)).toBe("ghost");
  });
});
