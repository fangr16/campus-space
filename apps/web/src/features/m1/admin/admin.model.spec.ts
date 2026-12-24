import { type AdminRoom, ErrorCode } from "@campus/contracts";
import { describe, expect, it } from "vitest";
import { ApiClientError } from "../../../lib/api-client";
import {
  canEditRules,
  canManageRooms,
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

describe("who may manage", () => {
  it("lets room managers and administrators manage rooms, and only administrators edit rules", () => {
    expect(canManageRooms(["room_manager"])).toBe(true);
    expect(canManageRooms(["admin"])).toBe(true);
    expect(canManageRooms(["student", "ops_manager"])).toBe(false);
    expect(canEditRules(["room_manager"])).toBe(false);
    expect(canEditRules(["admin"])).toBe(true);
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
