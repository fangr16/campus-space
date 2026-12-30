import { type JwtPayload, Permission } from "@campus/contracts";
import { ServiceUnavailableException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { canSeeRoom, clockToMinutes, isWithinOpeningHours, visibilityOf } from "./room-visibility";

const user = (departmentId: string | null): JwtPayload => ({
  sub: "u",
  username: "u",
  displayName: "U",
  // Roles in the token decide nothing any more (REQ-X-07); only the permission counts.
  roles: ["admin"],
  departmentId,
});
const holding = (...held: string[]) => ({
  has: async (_id: string, permission: Permission) => held.includes(permission),
});

describe("visibilityOf (REQ-X-07)", () => {
  it("lets a holder of m1.room.read_all see every room", async () => {
    await expect(visibilityOf(holding(Permission.M1_ROOM_READ_ALL), user(null))).resolves.toEqual({
      all: true,
    });
  });

  it("limits everyone else to campus rooms plus their own department, whatever their roles", async () => {
    await expect(visibilityOf(holding(), user("CS"))).resolves.toEqual({
      all: false,
      departmentIds: ["CS"],
    });
    await expect(visibilityOf(holding(), user(null))).resolves.toEqual({
      all: false,
      departmentIds: [],
    });
  });

  it("falls back to what everyone sees when platform cannot answer, and lets real bugs through", async () => {
    const down = {
      has: async () => {
        throw new ServiceUnavailableException();
      },
    };
    await expect(visibilityOf(down, user("CS"))).resolves.toEqual({
      all: false,
      departmentIds: ["CS"],
    });
    const bug = new TypeError("bug");
    const broken = {
      has: async () => {
        throw bug;
      },
    };
    await expect(visibilityOf(broken, user("CS"))).rejects.toBe(bug);
  });
});

describe("canSeeRoom", () => {
  const cs = { all: false as const, departmentIds: ["CS"] };

  it("allows campus-wide rooms for everyone", () => {
    expect(canSeeRoom(cs, null)).toBe(true);
  });

  it("allows the caller's own department room and denies another department's", () => {
    expect(canSeeRoom(cs, "CS")).toBe(true);
    expect(canSeeRoom(cs, "EE")).toBe(false);
  });

  it("allows everything for staff", () => {
    expect(canSeeRoom({ all: true }, "EE")).toBe(true);
  });
});

describe("clockToMinutes", () => {
  it.each([
    ["00:00", 0],
    ["08:30", 510],
    ["22:30", 1350],
  ])("converts %s to %i", (clock, minutes) => {
    expect(clockToMinutes(clock)).toBe(minutes);
  });
});

describe("isWithinOpeningHours", () => {
  const room = { openFrom: "08:00", openTo: "22:00" };

  it("accepts a window fully inside opening hours, including the edges", () => {
    expect(isWithinOpeningHours(room, "08:00", "12:00")).toBe(true);
    expect(isWithinOpeningHours(room, "18:00", "22:00")).toBe(true);
  });

  it("rejects windows that start before opening or end after closing", () => {
    expect(isWithinOpeningHours(room, "07:00", "09:00")).toBe(false);
    expect(isWithinOpeningHours(room, "20:00", "23:00")).toBe(false);
  });

  it("rejects empty or inverted windows", () => {
    expect(isWithinOpeningHours(room, "10:00", "10:00")).toBe(false);
    expect(isWithinOpeningHours(room, "12:00", "10:00")).toBe(false);
  });
});
