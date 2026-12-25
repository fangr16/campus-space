import type { RoleDto } from "@campus/contracts";
import { describe, expect, it } from "vitest";
import {
  canDeleteRole,
  canEditRole,
  deletePrompt,
  PERMISSION_OPTIONS,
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

describe("role form", () => {
  it("offers the four M1 permissions in a fixed order", () => {
    expect(PERMISSION_OPTIONS.map((o) => o.label)).toEqual([
      "管理自习室（座位、插座、签到屏幕、注销恢复）",
      "作废违约",
      "改预约规则",
      "看运营统计",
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
