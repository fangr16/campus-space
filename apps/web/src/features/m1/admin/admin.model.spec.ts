import { type AdminRoom, ErrorCode, Permission } from "@campus/contracts";
import { describe, expect, it } from "vitest";
import { ApiClientError } from "../../../lib/api-client";
import {
  adminHome,
  clockOptions,
  describeAdminError,
  describeChange,
  formatMoment,
  hoursChanged,
  isStale,
  listCodes,
  matchRoom,
  NEW_ROOM,
  refusedProblem,
  sectionsFor,
  suggestions,
  toFormValues,
  toRoomInput,
} from "./admin.model";

const refused = (status: number, details?: unknown) =>
  new ApiClientError(ErrorCode.CONFLICT, "english", status, details);

const room: AdminRoom = {
  id: "r1",
  code: "CS-304",
  name: "计算机学院 304",
  building: "逸夫楼",
  floor: 3,
  openFrom: "08:00",
  openTo: "21:30",
  departmentId: "CS",
  width: 12,
  height: 10,
  isActive: true,
  seatCount: 20,
  outletCount: 2,
  screenIssuedAt: null,
  version: 4,
};

describe("who may manage what", () => {
  it("shows each section to whoever holds its permission, and leads in to the first", () => {
    const voider = [Permission.M1_VIOLATION_VOID];
    expect(sectionsFor(voider).map((s) => s.label)).toEqual(["违约记录"]);
    expect(adminHome(voider)).toBe("/m1/admin/violations");
    const admin = Object.values(Permission);
    expect(sectionsFor(admin).map((s) => s.label)).toEqual([
      "自习室",
      "违约记录",
      "运营统计",
      "预约规则",
      "角色和权限",
      "用户",
      "权限变更记录",
    ]);
    expect(adminHome([])).toBeNull();
    // Whoever may read the change log alone lands on it (TASK-088).
    expect(adminHome([Permission.AUDIT_READ])).toBe("/m1/admin/audit");
    // Holders of 看运营统计 alone land on the statistics (REQ-M1-08).
    expect(adminHome([Permission.M1_STATS_READ])).toBe("/m1/admin/stats");
  });
});

describe("describeAdminError", () => {
  it("names the seats at fault in plain Chinese", () => {
    expect(describeAdminError(refused(400, { rule: "seats-too-close", codes: ["01", "02"] }))).toBe(
      "座位 01、02 挨得太近，两个座位至少隔 2 格",
    );
    expect(describeAdminError(refused(400, { rule: "seat-has-history", codes: ["07"] }))).toBe(
      "座位 07 被约过，不能删除，只能停用",
    );
    expect(describeAdminError(refused(409, { rule: "room-code-taken" }))).toBe(
      "已经有自习室用了这个编号，换一个吧",
    );
  });

  it("explains role refusals and a permission check that could not be made", () => {
    expect(describeAdminError(refused(409, { rule: "last-admin" }))).toBe(
      "这是最后一个系统管理员，不能去掉他的管理员角色",
    );
    expect(describeAdminError(refused(400, { rule: "unknown-role", codes: ["librarian"] }))).toBe(
      "角色 librarian 已经不存在了，请刷新后再试",
    );
    expect(describeAdminError(refused(503, { rule: "permissions-unavailable" }))).toBe(
      "暂时无法确认权限，请稍后再试",
    );
  });

  it("explains the RBAC rules a role change broke, naming what broke them (TASK-088)", () => {
    expect(describeAdminError(refused(409, { rule: "role-inherit-cycle", through: "head" }))).toBe(
      "经过 head 会绕回这个角色自己，不能这样继承",
    );
    expect(describeAdminError(refused(400, { rule: "role-inherit-admin" }))).toBe(
      "不能继承系统管理员，那样会把管理角色的权力也交出去",
    );
    expect(
      describeAdminError(refused(409, { rule: "roles-conflict", pairs: [["approver", "maker"]] })),
    ).toBe("approver 和 maker 是互斥角色，同一个人不能同时有，一个角色也不能同时继承两边");
    expect(
      describeAdminError(
        refused(409, { rule: "roles-held-together", pairs: [["a", "b"]], users: ["2023001"] }),
      ),
    ).toBe("2023001 已经同时有这两个角色，先到用户页去掉其中一个，再设互斥");
    expect(describeAdminError(refused(409, { rule: "roles-conflict" }))).toBe(
      " 是互斥角色，同一个人不能同时有，一个角色也不能同时继承两边",
    );
  });

  it("says a form was refused without leaking the server's message, and falls back by status", () => {
    expect(describeAdminError(refused(400))).toBe("填写的内容不符合要求，请检查后再保存");
    expect(describeAdminError(refused(403))).toBe("你没有权限做这件事");
    expect(describeAdminError(new Error("boom"), "保存失败")).toBe("保存失败");
  });

  it("tells a stale save apart and reads the codes it names", () => {
    expect(isStale(refused(409, { rule: "stale-version" }))).toBe(true);
    expect(isStale(refused(409, { rule: "room-code-taken" }))).toBe(false);
    expect(refusedProblem(refused(400, { rule: "out-of-bounds", codes: ["01", 3, "W1"] }))).toEqual(
      {
        rule: "out-of-bounds",
        codes: ["01", "W1"],
      },
    );
    expect(refusedProblem(refused(400, { rule: "whole-hour" }))).toBeNull();
  });

  it("shortens long lists of codes", () => {
    expect(listCodes(["1", "2", "3", "4", "5", "6", "7"])).toBe("1、2、3、4、5 等 7 个");
  });
});

describe("describeChange", () => {
  it("says what a save did to bookings, or nothing", () => {
    expect(describeChange({ cancelled: 0 })).toBeNull();
    expect(describeChange({ cancelled: 3 })).toBe(
      "已保存，取消了 3 条预约，学生会收到站内消息，不记违约。",
    );
  });

  it("notices when a save would move the opening hours", () => {
    expect(hoursChanged(room, { openFrom: "08:00", openTo: "21:30" })).toBe(false);
    expect(hoursChanged(room, { openFrom: "08:00", openTo: "21:00" })).toBe(true);
    expect(hoursChanged(room, { openFrom: "09:00", openTo: "21:30" })).toBe(true);
  });
});

describe("room form", () => {
  it("turns a department room into form values and back", () => {
    const values = toFormValues(room);
    expect(values).toMatchObject({ scope: "department", departmentId: "CS" });
    const { id, isActive, seatCount, outletCount, screenIssuedAt, version, ...input } = room;
    expect(toRoomInput(values)).toEqual(input);
  });

  it("drops the department of a campus-wide room and trims what was typed", () => {
    const input = toRoomInput({
      ...NEW_ROOM,
      code: " LIB-1 ",
      name: " 新自习室 ",
      building: " 图书馆 ",
      departmentId: "CS",
    });
    expect(input).toMatchObject({
      code: "LIB-1",
      name: "新自习室",
      building: "图书馆",
      departmentId: null,
    });
  });

  it("offers half-hour times and keeps an odd current value", () => {
    expect(clockOptions()).toHaveLength(48);
    expect(clockOptions().slice(0, 3)).toEqual(["00:00", "00:30", "01:00"]);
    expect(clockOptions("21:45")).toContain("21:45");
  });

  it("suggests distinct buildings and finds rooms by code, name or building", () => {
    expect(suggestions(["逸夫楼", null, "图书馆", "逸夫楼"])).toEqual(
      ["逸夫楼", "图书馆"].sort((a, b) => a.localeCompare(b, "zh-CN")),
    );
    expect(matchRoom(room, "cs-3")).toBe(true);
    expect(matchRoom(room, "逸夫")).toBe(true);
    expect(matchRoom(room, "图书馆")).toBe(false);
    expect(matchRoom(room, "  ")).toBe(true);
  });
});

describe("formatMoment", () => {
  it("reads an instant in the room zone", () => {
    expect(formatMoment("2026-12-24T01:05:00.000Z", "Asia/Shanghai")).toBe("12月24日 09:05");
  });
});
