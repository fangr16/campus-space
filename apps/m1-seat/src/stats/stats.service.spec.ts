import { NO_OUTCOMES } from "@campus/contracts";
import { NotFoundException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import type { SettingsService } from "../settings/settings.service";
import type { StatsRepository, StatsRoomRecord } from "./stats.repository";
import { StatsService } from "./stats.service";

const NOW = new Date("2026-12-10T04:30:00.000Z"); // 12:30 Shanghai
const record = (patch: Partial<StatsRoomRecord>): StatsRoomRecord => ({
  id: "a",
  code: "LIB-301",
  name: "三楼",
  building: "图书馆",
  isActive: true,
  openFrom: "08:00",
  openTo: "22:00",
  seats: 2,
  ...patch,
});
const plan = {
  width: 12,
  height: 8,
  seats: [
    { id: "s1", code: "01", x: 2, y: 2, isActive: true },
    { id: "s2", code: "02", x: 5, y: 2, isActive: false },
  ],
  outlets: [
    { id: "o1", roomId: "a", code: "P1", kind: "FIXED", x: 0, y: 2, range: 3, createdAt: NOW },
  ],
};

function setup() {
  const repository = {
    rooms: vi
      .fn()
      .mockResolvedValue([
        record({}),
        record({ id: "old", code: "OLD", isActive: false }),
        record({ id: "gone", code: "GONE", isActive: false }),
      ]),
    buildings: vi.fn().mockResolvedValue(["图书馆"]),
    roomPlan: vi.fn().mockResolvedValue(plan),
    outcomes: vi.fn().mockResolvedValue([
      { key: "a", outcome: "checkedIn", n: 2, plannedHours: 4, usedHours: 3 },
      { key: "old", outcome: "cancelledBySystem", n: 1, plannedHours: 1, usedHours: 0 },
    ]),
    daily: vi.fn().mockResolvedValue([]),
    hourly: vi.fn().mockResolvedValue([]),
  };
  const settings = {
    getReservationSettings: vi.fn().mockResolvedValue({ timezone: "Asia/Shanghai" }),
  };
  const service = new StatsService(
    repository as unknown as StatsRepository,
    settings as unknown as SettingsService,
    { now: () => NOW },
  );
  return { service, repository };
}

describe("StatsService.overview", () => {
  it("judges the range's Shanghai days as of now, in the building asked for", async () => {
    const { service, repository } = setup();
    const overview = await service.overview({
      from: "2026-12-09",
      to: "2026-12-10",
      building: "图书馆",
    });
    expect(repository.outcomes).toHaveBeenCalledWith(
      {
        from: new Date("2026-12-08T16:00:00.000Z"),
        to: new Date("2026-12-10T16:00:00.000Z"),
        now: NOW,
        timeZone: "Asia/Shanghai",
      },
      { building: "图书馆" },
      "roomId",
    );
    expect(repository.rooms).toHaveBeenCalledWith({ building: "图书馆" });
    expect(overview).toMatchObject({ from: "2026-12-09", to: "2026-12-10", days: 2 });
    expect(overview.daily.map((d) => d.day)).toEqual(["2026-12-09", "2026-12-10"]);
    expect(overview.hourly).toHaveLength(24);
  });

  it("lists retired rooms only when they were booked, and gives them no seats", async () => {
    const { service } = setup();
    const { rooms } = await service.overview({ from: "2026-12-09", to: "2026-12-10" });
    expect(rooms.map((r) => r.id)).toEqual(["a", "old"]);
    expect(rooms[0]).toMatchObject({
      seats: 2,
      counts: { ...NO_OUTCOMES, checkedIn: 2 },
      usedSeatHours: 3,
      // 14 hours on the 9th, 08:00 to 12:30 on the 10th, two seats.
      openSeatHours: 37,
    });
    expect(rooms[1]).toMatchObject({ seats: 0, openSeatHours: 0, usedSeatHours: 0 });
  });
});

describe("StatsService.room", () => {
  it("answers 404 for a room that does not exist", async () => {
    const { service, repository } = setup();
    repository.rooms.mockResolvedValueOnce([]);
    await expect(
      service.room("nope", { from: "2026-12-09", to: "2026-12-10" }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("gives every seat its totals, zeros for seats nobody booked", async () => {
    const { service, repository } = setup();
    repository.rooms.mockResolvedValueOnce([record({})]);
    repository.outcomes.mockResolvedValueOnce([
      { key: "s1", outcome: "checkedIn", n: 1, plannedHours: 2, usedHours: 1.5 },
      { key: "s1", outcome: "noShow", n: 1, plannedHours: 1, usedHours: 0 },
    ]);
    const stats = await service.room("a", { from: "2026-12-09", to: "2026-12-09" });
    expect(repository.rooms).toHaveBeenCalledWith({ roomId: "a" });
    expect(repository.roomPlan).toHaveBeenCalledWith("a");
    expect(repository.outcomes).toHaveBeenCalledWith(
      expect.objectContaining({ to: new Date("2026-12-09T16:00:00.000Z") }),
      { roomId: "a" },
      "seatId",
    );
    expect(stats.room).toMatchObject({
      width: 12,
      height: 8,
      openFrom: "08:00",
      counts: { ...NO_OUTCOMES, checkedIn: 1, noShow: 1 },
      usedSeatHours: 1.5,
      openSeatHours: 28,
    });
    expect(stats.seats).toEqual([
      {
        id: "s1",
        code: "01",
        x: 2,
        y: 2,
        isActive: true,
        counts: { ...NO_OUTCOMES, checkedIn: 1, noShow: 1 },
        bookedHours: 3,
        usedHours: 1.5,
      },
      {
        id: "s2",
        code: "02",
        x: 5,
        y: 2,
        isActive: false,
        counts: NO_OUTCOMES,
        bookedHours: 0,
        usedHours: 0,
      },
    ]);
    expect(stats.outlets).toEqual([
      { id: "o1", roomId: "a", code: "P1", kind: "FIXED", x: 0, y: 2, range: 3 },
    ]);
  });
});
