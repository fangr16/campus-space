import { defaultPermissionsOf, Permission, Role } from "@campus/contracts";
import { describe, expect, it } from "vitest";
import { m1NavGroups, seesBooking } from "./m1-nav.model";

const labels = (permissions: string[]) =>
  m1NavGroups(permissions).map((g) => [g.label, g.items.map((i) => i.label)]);
const of = (...roles: Role[]) => [...new Set(roles.flatMap((r) => defaultPermissionsOf(r)))];

describe("M1 sidebar (REQ-M1-14, REQ-X-07)", () => {
  it("gives a student booking only", () => {
    expect(labels(of(Role.STUDENT))).toEqual([["自习座位", ["找座位", "我的预约"]]]);
  });

  it("gives managers the pages their permissions open, and no booking", () => {
    expect(labels(of(Role.ROOM_MANAGER, Role.APPROVER))).toEqual([
      ["自习室管理", ["自习室", "违约记录"]],
    ]);
    expect(labels(of(Role.OPS_MANAGER))).toEqual([["自习室管理", ["运营统计"]]]);
  });

  it("gives an administrator every management page and system management", () => {
    expect(labels(of(Role.ADMIN))).toEqual([
      ["自习座位", ["找座位", "我的预约"]],
      ["自习室管理", ["自习室", "违约记录", "运营统计", "预约规则"]],
      ["系统管理", ["角色和权限", "用户", "权限变更记录"]],
    ]);
    expect(labels([Permission.AUDIT_READ])).toEqual([["系统管理", ["权限变更记录"]]]);
  });

  it("follows single permissions of a created role, whatever roles the person has", () => {
    // Editing floor plans alone opens the rooms; reading violations alone opens them too.
    expect(labels([Permission.M1_LAYOUT_MANAGE])).toEqual([["自习室管理", ["自习室"]]]);
    expect(labels([Permission.M1_VIOLATION_READ])).toEqual([["自习室管理", ["违约记录"]]]);
    expect(labels([Permission.M1_RESERVATION_CREATE, Permission.M1_VIOLATION_VOID])).toEqual([
      ["自习座位", ["找座位", "我的预约"]],
      ["自习室管理", ["违约记录"]],
    ]);
    expect(seesBooking(of(Role.MAINTAINER))).toBe(false);
  });

  it("marks every page with its own icon, so pages read as clickable and headings do not", () => {
    // 组长 2026-12-24: 标题和内容没有区分度……用户会很疑惑他需要往哪里点击.
    const items = m1NavGroups(of(Role.ADMIN)).flatMap((g) => g.items);
    expect(items).toHaveLength(9);
    expect(new Set(items.map((i) => i.icon)).size).toBe(items.length);
  });

  it("has no way back to the workbench, the site title already goes there (组长 2026-12-24)", () => {
    const all = m1NavGroups(of(Role.ADMIN));
    expect(all.flatMap((g) => g.items).some((i) => i.to === "/")).toBe(false);
    // Someone holding nothing sees no sidebar at all; the layout leaves it out.
    expect(labels([])).toEqual([]);
  });
});
