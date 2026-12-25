import { describe, expect, it } from "vitest";
import { alignToSlot, slotOccupancy } from "./slot-occupancy";

const at = (hour: number) => new Date(Date.UTC(2026, 11, 23, hour));
const range = { from: at(0), to: at(4) };
const SEATS = ["s1", "s2", "s3"];

describe("slotOccupancy", () => {
  it("counts every seat as free in every slot when nothing is booked", () => {
    expect(slotOccupancy(SEATS, [], range, 60)).toEqual([
      { from: at(0), to: at(1), free: 3 },
      { from: at(1), to: at(2), free: 3 },
      { from: at(2), to: at(3), free: 3 },
      { from: at(3), to: at(4), free: 3 },
    ]);
  });

  it("takes a seat out of every slot its status touches, and only those", () => {
    const statuses = [{ seatId: "s1", from: at(1), to: at(3) }];

    expect(slotOccupancy(SEATS, statuses, range, 60).map((s) => s.free)).toEqual([3, 2, 2, 3]);
  });

  it("counts a seat once even when several statuses cover the same slot", () => {
    const statuses = [
      { seatId: "s2", from: at(0), to: at(2) },
      { seatId: "s2", from: at(1), to: at(4) },
    ];

    expect(slotOccupancy(SEATS, statuses, range, 60).map((s) => s.free)).toEqual([2, 2, 2, 2]);
  });

  it("treats a status that only touches a slot's edge as outside it", () => {
    const statuses = [{ seatId: "s3", from: at(2), to: at(3) }];

    expect(slotOccupancy(SEATS, statuses, range, 60).map((s) => s.free)).toEqual([3, 3, 2, 3]);
  });

  it("ignores statuses of seats that are not listed, such as retired ones", () => {
    const statuses = [{ seatId: "retired", from: at(0), to: at(4) }];

    expect(slotOccupancy(SEATS, statuses, range, 60).map((s) => s.free)).toEqual([3, 3, 3, 3]);
  });

  it("uses the configured slot length and drops a partial slot at the end", () => {
    const slots = slotOccupancy(
      SEATS,
      [],
      { from: at(0), to: new Date(at(1).getTime() + 30 * 60_000) },
      30,
    );

    expect(slots).toHaveLength(3);
    expect(
      slotOccupancy(SEATS, [], { from: at(0), to: new Date(at(1).getTime() + 30 * 60_000) }, 60),
    ).toHaveLength(1);
  });
});

describe("alignToSlot", () => {
  const shanghai = (hour: number, minute = 0) => new Date(Date.UTC(2026, 11, 22, hour - 8, minute));

  it("moves an opening time between slots up to the next slot a reservation can start on", () => {
    // 07:30 Shanghai with hour slots: reservations start on the hour, so slots start at 08:00.
    expect(alignToSlot(shanghai(7, 30), 60, "Asia/Shanghai")).toEqual(shanghai(8));
  });

  it("keeps a time that is already on the slot grid", () => {
    expect(alignToSlot(shanghai(7), 60, "Asia/Shanghai")).toEqual(shanghai(7));
  });

  it("moves a time a few seconds past a slot start on to the next slot", () => {
    const justAfter = new Date(shanghai(8).getTime() + 30_000);

    expect(alignToSlot(justAfter, 60, "Asia/Shanghai")).toEqual(shanghai(9));
  });

  it("counts the grid from local midnight, not from the opening time, for odd slot lengths", () => {
    // 45-minute slots fall at 07:30, 08:15, ...; 07:00 is 420 minutes, the next multiple is 450.
    expect(alignToSlot(shanghai(7), 45, "Asia/Shanghai")).toEqual(shanghai(7, 30));
  });
});
