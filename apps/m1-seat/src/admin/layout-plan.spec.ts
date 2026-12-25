import { AdminRule } from "@campus/contracts";
import { describe, expect, it } from "vitest";
import { type LayoutPlan, planLayout, type StoredOutlet, type StoredSeat } from "./layout-plan";

const size = { width: 12, height: 8 };
const stored: { seats: StoredSeat[]; outlets: StoredOutlet[] } = {
  seats: [
    { id: "s1", code: "01", x: 2, y: 2, isActive: true, hasHistory: true },
    { id: "s2", code: "02", x: 4, y: 2, isActive: true, hasHistory: false },
    { id: "s3", code: "03", x: 6, y: 2, isActive: false, hasHistory: true },
  ],
  outlets: [{ id: "o1", code: "W1", kind: "FIXED", x: 0, y: 2, range: 1 }],
};
const keep = {
  seats: stored.seats.map(({ hasHistory: _, ...seat }) => seat),
  outlets: stored.outlets,
};

function plan(wanted: Parameters<typeof planLayout>[2]): LayoutPlan {
  const outcome = planLayout(size, stored, wanted);
  if (!outcome.ok) throw new Error(`refused: ${outcome.problem.rule}`);
  return outcome.plan;
}

describe("planLayout", () => {
  it("writes nothing when nothing changed", () => {
    expect(plan(keep)).toEqual({
      createSeats: [],
      updateSeats: [],
      deleteSeatIds: [],
      retireSeatIds: [],
      createOutlets: [],
      updateOutlets: [],
      deleteOutletIds: [],
    });
  });

  it("moves, renames, adds and removes, and flags the codes that change", () => {
    const result = plan({
      seats: [
        { id: "s1", code: "02", x: 2, y: 2, isActive: true },
        { id: "s3", code: "03", x: 6, y: 4, isActive: false },
        { code: "05", x: 10, y: 6, isActive: true },
      ],
      outlets: [{ code: "R1", kind: "RAIL", x: 6, y: 4, range: 3 }],
    });
    expect(result.updateSeats).toEqual([
      { id: "s1", code: "02", x: 2, y: 2, isActive: true, renamed: true },
      { id: "s3", code: "03", x: 6, y: 4, isActive: false, renamed: false },
    ]);
    expect(result.createSeats).toEqual([{ code: "05", x: 10, y: 6, isActive: true }]);
    // 02 was never reserved, so it may leave the plan; the outlet is replaced.
    expect(result.deleteSeatIds).toEqual(["s2"]);
    expect(result.createOutlets).toEqual([{ code: "R1", kind: "RAIL", x: 6, y: 4, range: 3 }]);
    expect(result.deleteOutletIds).toEqual(["o1"]);
    expect(result.retireSeatIds).toEqual([]);
  });

  it("lists only seats that were active and are now switched off as retired", () => {
    const result = plan({
      ...keep,
      seats: keep.seats.map((s) => ({ ...s, isActive: s.id !== "s1" })),
    });
    expect(result.retireSeatIds).toEqual(["s1"]);
    // Bringing 03 back is an update, not a retirement.
    expect(result.updateSeats.map((s) => s.id)).toEqual(["s1", "s3"]);
  });

  it("refuses to drop a seat that was ever reserved", () => {
    expect(planLayout(size, stored, { ...keep, seats: keep.seats.slice(1) })).toEqual({
      ok: false,
      problem: { rule: AdminRule.SEAT_HAS_HISTORY, codes: ["01"] },
    });
  });

  it("refuses ids of another room and ids sent twice", () => {
    const outcome = planLayout(size, stored, {
      seats: [...keep.seats, { id: "elsewhere", code: "09", x: 10, y: 2, isActive: true }],
      outlets: [...keep.outlets, { ...keep.outlets[0], code: "W2" } as StoredOutlet],
    });
    expect(outcome).toEqual({
      ok: false,
      problem: { rule: AdminRule.UNKNOWN_ITEM, codes: ["09", "W2"] },
    });
  });

  it("passes on the first rule the plan breaks", () => {
    const outcome = planLayout(size, stored, {
      ...keep,
      seats: [...keep.seats, { code: "07", x: 12, y: 2, isActive: true }],
    });
    expect(outcome).toEqual({
      ok: false,
      problem: { rule: AdminRule.OUT_OF_BOUNDS, codes: ["07"] },
    });
  });
});
