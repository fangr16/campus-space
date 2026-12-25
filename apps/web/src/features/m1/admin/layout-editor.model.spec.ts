import type { AdminRoomDetail } from "@campus/contracts";
import { describe, expect, it } from "vitest";
import {
  addOutlet,
  addSeat,
  addSeats,
  clampPoint,
  type Draft,
  faultyCodes,
  freeSpot,
  fromDetail,
  layoutProblems,
  moveBy,
  moveTo,
  poweredSeats,
  removeItem,
  retirements,
  sameLayout,
  tally,
  toLayoutRequest,
  updateSeat,
} from "./layout-editor.model";

const size = { width: 10, height: 8 };
const detail = {
  room: { version: 3 },
  seats: [
    { id: "s1", code: "01", x: 2, y: 2, isActive: true, hasHistory: true, booked: 2 },
    { id: "s2", code: "02", x: 4, y: 2, isActive: true, hasHistory: false, booked: 0 },
    { id: "s3", code: "03", x: 6, y: 2, isActive: false, hasHistory: true, booked: 0 },
  ],
  outlets: [{ id: "o1", roomId: "r1", code: "W1", kind: "FIXED", x: 0, y: 2, range: 2 }],
  booked: 2,
} as unknown as AdminRoomDetail;
const stored = fromDetail(detail);
const seat = (key: string) => ({ kind: "seat" as const, key });

describe("drafts and save requests", () => {
  it("round-trips the stored plan into a request without editor-only fields", () => {
    expect(toLayoutRequest(stored, 3)).toEqual({
      version: 3,
      seats: [
        { id: "s1", code: "01", x: 2, y: 2, isActive: true },
        { id: "s2", code: "02", x: 4, y: 2, isActive: true },
        { id: "s3", code: "03", x: 6, y: 2, isActive: false },
      ],
      outlets: [{ id: "o1", code: "W1", kind: "FIXED", x: 0, y: 2, range: 2 }],
    });
    expect(sameLayout(stored, fromDetail(detail))).toBe(true);
    expect(sameLayout(stored, moveBy(stored, seat("s2"), 0, 1, size))).toBe(false);
  });
});

describe("moving", () => {
  it("snaps to the grid and keeps seats a unit inside the walls, outlets on them", () => {
    expect(clampPoint("seat", -3, 7.6, size)).toEqual({ x: 1, y: 7 });
    expect(clampPoint("outlet", -3, 7.6, size)).toEqual({ x: 0, y: 8 });
    const moved = moveTo(stored, seat("s2"), 4.4, 5.5, size);
    expect(moved.seats[1]).toMatchObject({ x: 4, y: 6 });
    expect(stored.seats[1]).toMatchObject({ x: 4, y: 2 });
    expect(moveBy(stored, { kind: "outlet", key: "o1" }, -1, 0, size).outlets[0]?.x).toBe(0);
    expect(moveBy(stored, null, 1, 1, size)).toBe(stored);
  });
});

describe("checks and power", () => {
  it("flags what the server would refuse and previews which seats get power", () => {
    const crowded = moveTo(stored, seat("s2"), 3, 3, size);
    const problems = layoutProblems(crowded, size);
    expect(problems).toEqual([{ rule: "seats-too-close", codes: ["01", "02"] }]);
    expect([...faultyCodes(problems)]).toEqual(["01", "02"]);
    // W1 at (0,2) with range 2 reaches 01 at (2,2) only; retired 03 never counts.
    expect([...poweredSeats(stored)]).toEqual(["s1"]);
    expect(tally(stored)).toEqual({ active: 2, retired: 1, outlets: 1, powered: 1 });
  });
});

describe("adding", () => {
  it("puts a new seat on the first free place and numbers it after the others", () => {
    expect(freeSpot(stored, size)).toEqual({ x: 8, y: 2 });
    const added = addSeat(stored, size);
    expect(added?.draft.seats.at(-1)).toMatchObject({ code: "04", x: 8, y: 2, isActive: true });
    expect(added?.selection).toEqual({ kind: "seat", key: added?.draft.seats.at(-1)?.key });
  });

  it("adds a block, skipping places off the plan or next to a seat", () => {
    const empty: Draft = { seats: [], outlets: [] };
    const block = addSeats(empty, size, { rows: 2, columns: 5, x: 2, y: 2, gap: 2 });
    // x = 2..10 by 2: the seat at x = 10 would sit on the wall.
    expect(block.draft.seats.map((s) => `${s.code}@${s.x},${s.y}`)).toEqual([
      "01@2,2",
      "02@4,2",
      "03@6,2",
      "04@8,2",
      "05@2,4",
      "06@4,4",
      "07@6,4",
      "08@8,4",
    ]);
    expect(block.skipped).toBe(2);
    const again = addSeats(block.draft, size, { rows: 1, columns: 2, x: 3, y: 6, gap: 2 });
    expect(again.draft.seats.at(-1)).toMatchObject({ code: "10", x: 5, y: 6 });
    expect(again.skipped).toBe(0);
  });

  it("returns nothing when no seat fits", () => {
    const tiny = { width: 4, height: 4 };
    const full = addSeats({ seats: [], outlets: [] }, tiny, {
      rows: 1,
      columns: 1,
      x: 2,
      y: 2,
      gap: 2,
    });
    expect(addSeat(full.draft, tiny)).toBeNull();
  });

  it("puts wall sockets on the left wall and rails in the middle, with fresh codes", () => {
    const wall = addOutlet(stored, size, "FIXED");
    expect(wall?.draft.outlets.at(-1)).toMatchObject({ code: "W2", x: 0, y: 4, range: 1 });
    const rail = addOutlet(stored, size, "RAIL");
    expect(rail?.draft.outlets.at(-1)).toMatchObject({ code: "R1", x: 5, y: 4, range: 3 });
  });
});

describe("removing and retiring", () => {
  it("removes outlets and unused seats but never a seat that was reserved", () => {
    expect(removeItem(stored, seat("s2")).seats.map((s) => s.key)).toEqual(["s1", "s3"]);
    expect(removeItem(stored, seat("s1")).seats).toHaveLength(3);
    expect(removeItem(stored, { kind: "outlet", key: "o1" }).outlets).toEqual([]);
  });

  it("counts the seats switched off and the bookings that cancels", () => {
    const off = updateSeat(updateSeat(stored, "s1", { isActive: false }), "s3", { isActive: true });
    expect(retirements(stored, off)).toEqual({ seats: 1, bookings: 2 });
    expect(retirements(stored, stored)).toEqual({ seats: 0, bookings: 0 });
  });
});
