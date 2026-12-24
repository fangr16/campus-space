import { Permission, Role } from "@campus/contracts";
import { describe, expect, it } from "vitest";
import { m1NavGroups, seesBooking } from "./m1-nav.model";

const labels = (roles: string[], permissions: string[]) =>
  m1NavGroups(roles, permissions).map((g) => [g.label, g.items.map((i) => i.label)]);

describe("M1 sidebar (REQ-M1-14)", () => {
  it("gives a student booking only", () => {
    expect(labels([Role.STUDENT], [])).toEqual([["自习座位", ["找座位", "我的预约"]]]);
  });

  it("gives managers the pages their permissions open, and no booking", () => {
    expect(
      labels(
        [Role.ROOM_MANAGER, Role.APPROVER],
        [Permission.M1_ROOM_MANAGE, Permission.M1_VIOLATION_VOID],
      ),
    ).toEqual([["自习室管理", ["自习室", "违约记录"]]]);
    expect(labels([Role.OPS_MANAGER], [Permission.M1_STATS_READ])).toEqual([
      ["自习室管理", ["运营统计"]],
    ]);
  });

  it("gives an administrator every management page and system management", () => {
    expect(labels([Role.ADMIN], Object.values(Permission))).toEqual([
      ["自习室管理", ["自习室", "违约记录", "运营统计", "预约规则"]],
      ["系统管理", ["角色和权限", "用户"]],
    ]);
  });

  it("follows permissions for a created role, and booking only for the student role", () => {
    // A student who was also given 作废违约 through a created role.
    expect(labels([Role.STUDENT, "e2e_voider"], [Permission.M1_VIOLATION_VOID])).toEqual([
      ["自习座位", ["找座位", "我的预约"]],
      ["自习室管理", ["违约记录"]],
    ]);
    expect(seesBooking([Role.MAINTAINER])).toBe(false);
  });

  it("marks every page with its own icon, so pages read as clickable and headings do not", () => {
    // 组长 2026-12-24: 标题和内容没有区分度……用户会很疑惑他需要往哪里点击.
    const items = m1NavGroups([Role.STUDENT, Role.ADMIN], Object.values(Permission)).flatMap(
      (g) => g.items,
    );
    expect(items).toHaveLength(8);
    expect(new Set(items.map((i) => i.icon)).size).toBe(items.length);
  });

  it("has no way back to the workbench, the site title already goes there (组长 2026-12-24)", () => {
    const all = m1NavGroups([Role.STUDENT, Role.ADMIN], Object.values(Permission));
    expect(all.flatMap((g) => g.items).some((i) => i.to === "/")).toBe(false);
    // Nobody without a role sees booking (组长 2026-12-24: 只给有学生角色的人), so their
    // sidebar is empty and the layout leaves it out.
    expect(labels([], [])).toEqual([]);
  });
});
