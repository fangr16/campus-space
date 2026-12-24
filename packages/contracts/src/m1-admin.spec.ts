import { describe, expect, it } from "vitest";
import {
  AdminRule,
  findLayoutProblems,
  RoomInputSchema,
  RoomLayoutRequestSchema,
  UpdateRoomRequestSchema,
} from "./m1-admin";

const room = {
  code: "LIB-301",
  name: "图书馆三楼自习室",
  building: "图书馆",
  floor: 3,
  openFrom: "07:00",
  openTo: "22:30",
  departmentId: null,
  width: 18,
  height: 12,
};

describe("RoomInputSchema", () => {
  it("accepts a room and trims what a manager typed", () => {
    const parsed = RoomInputSchema.parse({ ...room, name: "  图书馆三楼  ", code: " LIB-301 " });
    expect(parsed.name).toBe("图书馆三楼");
    expect(parsed.code).toBe("LIB-301");
  });

  it("refuses closing before opening, odd codes and plans out of range", () => {
    expect(RoomInputSchema.safeParse({ ...room, openTo: "07:00" }).success).toBe(false);
    expect(RoomInputSchema.safeParse({ ...room, code: "LIB 301" }).success).toBe(false);
    expect(RoomInputSchema.safeParse({ ...room, code: "-LIB" }).success).toBe(false);
    expect(RoomInputSchema.safeParse({ ...room, departmentId: "" }).success).toBe(false);
    expect(RoomInputSchema.safeParse({ ...room, width: 3 }).success).toBe(false);
    expect(RoomInputSchema.safeParse({ ...room, height: 61 }).success).toBe(false);
  });

  it("asks updates for the version they were based on, and still checks the hours", () => {
    expect(UpdateRoomRequestSchema.safeParse(room).success).toBe(false);
    expect(UpdateRoomRequestSchema.safeParse({ ...room, version: 2 }).success).toBe(true);
    expect(
      UpdateRoomRequestSchema.safeParse({ ...room, version: 2, openFrom: "23:00" }).success,
    ).toBe(false);
  });
});

describe("RoomLayoutRequestSchema", () => {
  it("accepts new seats without ids and refuses outlets without reach", () => {
    const seats = [{ code: "01", x: 2, y: 2, isActive: true }];
    const outlet = { code: "W1", kind: "FIXED", x: 0, y: 2, range: 1 };
    expect(
      RoomLayoutRequestSchema.safeParse({ version: 1, seats, outlets: [outlet] }).success,
    ).toBe(true);
    expect(
      RoomLayoutRequestSchema.safeParse({ version: 1, seats, outlets: [{ ...outlet, range: 0 }] })
        .success,
    ).toBe(false);
  });
});

describe("findLayoutProblems", () => {
  const size = { width: 10, height: 8 };
  const seat = (code: string, x: number, y: number, isActive = true) => ({ code, x, y, isActive });

  it("passes a plan with seats two units apart and outlets on the walls", () => {
    const seats = [seat("01", 1, 1), seat("02", 3, 1), seat("03", 9, 7)];
    const outlets = [
      { code: "W1", x: 0, y: 0 },
      { code: "W2", x: 10, y: 8 },
    ];
    expect(findLayoutProblems(size, seats, outlets)).toEqual([]);
  });

  it("names seats on or beyond a wall and outlets outside the room", () => {
    const seats = [seat("01", 0, 2), seat("02", 2, 8), seat("03", 10, 3), seat("04", 9, 7)];
    expect(findLayoutProblems(size, seats, [{ code: "W1", x: 11, y: 0 }])).toEqual([
      { rule: AdminRule.OUT_OF_BOUNDS, codes: ["01", "02", "03", "W1"] },
    ]);
  });

  it("names repeated seat codes and repeated outlet codes once each", () => {
    const seats = [seat("01", 2, 2), seat("01", 4, 2), seat("01", 6, 2)];
    const outlets = [
      { code: "W1", x: 0, y: 0 },
      { code: "W1", x: 0, y: 4 },
    ];
    expect(findLayoutProblems(size, seats, outlets)).toEqual([
      { rule: AdminRule.DUPLICATE_CODE, codes: ["01", "W1"] },
    ]);
  });

  it("names active seats closer than two units, diagonals included, and ignores retired ones", () => {
    const seats = [seat("01", 2, 2), seat("02", 3, 3), seat("03", 6, 2), seat("04", 6, 3, false)];
    expect(findLayoutProblems(size, seats, [])).toEqual([
      { rule: AdminRule.SEATS_TOO_CLOSE, codes: ["01", "02"] },
    ]);
  });
});
