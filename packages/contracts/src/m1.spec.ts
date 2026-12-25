import { describe, expect, it } from "vitest";
import {
  CheckInRequestSchema,
  ClockTimeSchema,
  isCoveredBy,
  MY_RESERVATIONS_FIRST,
  MyReservationsQuerySchema,
  OccupancyQuerySchema,
  ROOMS_PAGE_SIZE,
  RoomLookupSchema,
  RoomLookupV2Schema,
  RoomOccupancySchema,
  RoomQuerySchema,
  RoomScreenSchema,
  SeatQuerySchema,
  squaredDistance,
} from "./m1";

describe("room lookup contracts", () => {
  const room = {
    id: "room-1",
    seatIds: ["seat-1", "seat-2"],
    isActive: true,
    seatCount: 2,
    openFrom: "08:00",
    openTo: "22:00",
  };

  it("accepts complete versioned room details for booking validation", () => {
    expect(RoomLookupV2Schema.parse(room)).toEqual(room);
  });

  it("rejects an incomplete or invalid versioned lookup", () => {
    const missingOpenFrom = {
      id: room.id,
      seatIds: room.seatIds,
      isActive: room.isActive,
      seatCount: room.seatCount,
      openTo: room.openTo,
    };
    expect(RoomLookupV2Schema.safeParse(missingOpenFrom).success).toBe(false);
    expect(
      RoomLookupV2Schema.safeParse({ ...room, seatCount: room.seatIds.length + 1 }).success,
    ).toBe(false);
    expect(RoomLookupV2Schema.safeParse({ ...room, seatCount: -1 }).success).toBe(false);
    expect(RoomLookupV2Schema.safeParse({ ...room, openFrom: "8:00" }).success).toBe(false);
  });

  it("lets original consumers parse versioned responses and ignore extra fields", () => {
    expect(RoomLookupSchema.parse(room)).toEqual({ id: room.id, seatIds: room.seatIds });
  });
});

describe("SeatQuerySchema", () => {
  it.each([
    ["true", true],
    ["1", true],
    ["false", false],
    ["0", false],
    [true, true],
  ])("coerces hasPower=%s to %s", (input, expected) => {
    expect(SeatQuerySchema.parse({ hasPower: input })).toEqual({ hasPower: expected });
  });

  it("leaves hasPower undefined when absent", () => {
    expect(SeatQuerySchema.parse({})).toEqual({});
  });

  it("rejects values that are not booleans", () => {
    expect(SeatQuerySchema.safeParse({ hasPower: "yes" }).success).toBe(false);
  });
});

describe("window query (REQ-M1-11)", () => {
  const from = "2026-11-10T02:00:00.000Z";
  const to = "2026-11-10T04:00:00.000Z";

  it("accepts a complete window on both list endpoints", () => {
    expect(SeatQuerySchema.parse({ from, to })).toEqual({ from, to });
    expect(RoomQuerySchema.parse({ from, to, keyword: "lib" })).toEqual({
      from,
      to,
      keyword: "lib",
      page: 1,
      pageSize: 20,
    });
  });

  it("rejects a window with only one bound", () => {
    expect(SeatQuerySchema.safeParse({ from }).success).toBe(false);
    expect(RoomQuerySchema.safeParse({ to }).success).toBe(false);
  });

  it("rejects an empty or inverted window, comparing instants not strings", () => {
    expect(SeatQuerySchema.safeParse({ from, to: from }).success).toBe(false);
    // 10:00+08:00 is 02:00Z: an earlier instant although the string sorts later.
    expect(SeatQuerySchema.safeParse({ from: to, to: "2026-11-10T10:00:00+08:00" }).success).toBe(
      false,
    );
    expect(SeatQuerySchema.safeParse({ from: "2026-11-10T09:00:00+08:00", to }).success).toBe(true);
  });

  it("rejects a window wider than a day", () => {
    expect(SeatQuerySchema.safeParse({ from, to: "2026-11-11T02:00:00.000Z" }).success).toBe(true);
    expect(SeatQuerySchema.safeParse({ from, to: "2026-11-11T02:00:01.000Z" }).success).toBe(false);
  });

  it("rejects malformed instants", () => {
    expect(SeatQuerySchema.safeParse({ from: "2026-11-10", to }).success).toBe(false);
  });
});

describe("RoomQuerySchema", () => {
  it("trims keyword and drops empty strings", () => {
    expect(RoomQuerySchema.parse({ keyword: "  图书馆 " })).toEqual({
      keyword: "图书馆",
      page: 1,
      pageSize: 20,
    });
    expect(RoomQuerySchema.safeParse({ keyword: "   " }).success).toBe(false);
  });

  it("reads the page from the query string, 20 rooms by default, at most 100 (TASK-016)", () => {
    expect(RoomQuerySchema.parse({ page: "3", pageSize: "50" })).toMatchObject({
      page: 3,
      pageSize: 50,
    });
    expect(RoomQuerySchema.parse({}).pageSize).toBe(ROOMS_PAGE_SIZE);
    expect(RoomQuerySchema.parse({ page: "10000" }).page).toBe(10_000);
    const bad = [
      { page: "0" },
      { page: "1.5" },
      { page: "10001" },
      { pageSize: "101" },
      { pageSize: "0" },
    ];
    for (const query of bad) {
      expect(RoomQuerySchema.safeParse(query).success).toBe(false);
    }
  });
});

describe("MyReservationsQuerySchema (TASK-016)", () => {
  it("gives 100 by default and takes a cursor only as a pair", () => {
    expect(MyReservationsQuerySchema.parse({})).toEqual({ limit: MY_RESERVATIONS_FIRST });
    expect(
      MyReservationsQuerySchema.parse({
        limit: "50",
        before: "2026-12-01T02:00:00.000Z",
        beforeId: "r1",
      }),
    ).toEqual({ limit: 50, before: "2026-12-01T02:00:00.000Z", beforeId: "r1" });
    expect(
      MyReservationsQuerySchema.safeParse({ before: "2026-12-01T02:00:00.000Z" }).success,
    ).toBe(false);
    expect(MyReservationsQuerySchema.safeParse({ beforeId: "r1" }).success).toBe(false);
    expect(MyReservationsQuerySchema.safeParse({ limit: "101" }).success).toBe(false);
    expect(
      MyReservationsQuerySchema.safeParse({ before: "yesterday", beforeId: "r1" }).success,
    ).toBe(false);
  });
});

describe("ClockTimeSchema", () => {
  it.each(["00:00", "08:30", "23:59"])("accepts %s", (v) => {
    expect(ClockTimeSchema.safeParse(v).success).toBe(true);
  });

  it.each(["24:00", "8:30", "12:60", "noon"])("rejects %s", (v) => {
    expect(ClockTimeSchema.safeParse(v).success).toBe(false);
  });
});

describe("RoomQuerySchema limits", () => {
  it("rejects keywords and buildings longer than 50 characters", () => {
    expect(RoomQuerySchema.safeParse({ keyword: "x".repeat(51) }).success).toBe(false);
    expect(RoomQuerySchema.safeParse({ building: "x".repeat(50) }).success).toBe(true);
  });
});

describe("occupancy contracts (REQ-M1-13)", () => {
  const day = { from: "2026-12-22T23:00:00.000Z", to: "2026-12-23T14:00:00.000Z" };

  it("requires both bounds of the day being asked about", () => {
    expect(OccupancyQuerySchema.safeParse(day).success).toBe(true);
    expect(OccupancyQuerySchema.safeParse({ from: day.from }).success).toBe(false);
    expect(OccupancyQuerySchema.safeParse({}).success).toBe(false);
  });

  it("rejects an inverted window or one wider than a day", () => {
    expect(OccupancyQuerySchema.safeParse({ from: day.to, to: day.from }).success).toBe(false);
    const tooWide = { from: day.from, to: "2026-12-24T00:00:00.000Z" };
    expect(OccupancyQuerySchema.safeParse(tooWide).success).toBe(false);
  });

  it("parses a response and refuses negative free counts", () => {
    const slot = { from: day.from, to: "2026-12-23T00:00:00.000Z", free: 12 };
    const response = { roomId: "room-1", seatCount: 40, slots: [slot] };
    expect(RoomOccupancySchema.parse(response)).toEqual(response);
    expect(
      RoomOccupancySchema.safeParse({ ...response, slots: [{ ...slot, free: -1 }] }).success,
    ).toBe(false);
  });
});

describe("check-in contracts (REQ-M1-05)", () => {
  it("accepts exactly six digits as a check-in code, trimming spaces", () => {
    expect(CheckInRequestSchema.parse({ code: " 042917 " })).toEqual({ code: "042917" });
    for (const code of ["42917", "0429170", "04a917", ""]) {
      expect(CheckInRequestSchema.safeParse({ code }).success).toBe(false);
    }
  });

  it("parses what the classroom screen shows", () => {
    const screen = {
      roomId: "room-1",
      roomCode: "LIB-301",
      roomName: "图书馆三楼自习室",
      code: "042917",
      validUntil: "2026-12-23T02:05:00.000Z",
      seatCount: 40,
      freeNow: 31,
    };
    expect(RoomScreenSchema.parse(screen)).toEqual(screen);
    expect(RoomScreenSchema.safeParse({ ...screen, code: "4291" }).success).toBe(false);
  });
});

describe("seat power (REQ-M1-10)", () => {
  it("measures squared grid distance without rounding", () => {
    expect(squaredDistance({ x: 1, y: 2 }, { x: 4, y: 6 })).toBe(25);
    expect(squaredDistance({ x: 4, y: 6 }, { x: 1, y: 2 })).toBe(25);
    expect(squaredDistance({ x: 3, y: 3 }, { x: 3, y: 3 })).toBe(0);
  });

  it("covers a seat inside the outlet's reach, its boundary included", () => {
    const outlet = { x: 0, y: 0, range: 5 };
    expect(isCoveredBy({ x: 3, y: 4 }, outlet)).toBe(true);
    expect(isCoveredBy({ x: 2, y: 2 }, outlet)).toBe(true);
    expect(isCoveredBy({ x: 4, y: 4 }, outlet)).toBe(false);
    expect(isCoveredBy({ x: 0, y: 0 }, { x: 0, y: 0, range: 0 })).toBe(true);
  });
});
