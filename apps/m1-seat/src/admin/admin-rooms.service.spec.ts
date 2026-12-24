import { type AdminRoomDetail, AdminRule } from "@campus/contracts";
import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import type { SettingsService } from "../settings/settings.service";
import type { AdminLayoutRepository } from "./admin-layout.repository";
import {
  type AdminRoomsRepository,
  type LockedRoom,
  RoomNotFoundError,
  StaleVersionError,
  type Tx,
} from "./admin-rooms.repository";
import { AdminRoomsService } from "./admin-rooms.service";

const NOW = new Date("2026-12-24T02:00:00.000Z"); // 10:00 Shanghai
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
// 08:00-10:00 and 20:00-22:00 local fall outside 09:00-21:00; 12:00-14:00 does not.
const booked = [
  { id: "early", from: new Date("2026-12-25T00:00:00Z"), to: new Date("2026-12-25T02:00:00Z") },
  { id: "noon", from: new Date("2026-12-25T04:00:00Z"), to: new Date("2026-12-25T06:00:00Z") },
  { id: "late", from: new Date("2026-12-25T12:00:00Z"), to: new Date("2026-12-25T14:00:00Z") },
];
const detail = { room: { id: "r1" } } as unknown as AdminRoomDetail;
const tx = {} as Tx;

function setup(locked: Partial<LockedRoom> = {}) {
  const repository = {
    listRooms: vi.fn(),
    findDetail: vi.fn().mockResolvedValue(detail),
    createRoom: vi.fn().mockResolvedValue("r1"),
    change: vi.fn((_id: string, _version: number, work: (t: Tx, r: LockedRoom) => unknown) =>
      Promise.resolve(
        work(tx, {
          id: "r1",
          version: 1,
          isActive: true,
          width: 10,
          height: 8,
          openFrom: "07:00",
          openTo: "22:30",
          ...locked,
        }),
      ),
    ),
    updateRoom: vi.fn(),
    setActive: vi.fn(),
    placements: vi.fn().mockResolvedValue({ seats: [], outlets: [] }),
    bookedAhead: vi.fn().mockResolvedValue([]),
    cancelBooked: vi.fn(async (_tx: Tx, ids: readonly string[]) => ids.length),
    issueScreen: vi.fn(),
    reader: {},
  };
  const layout = {
    stored: vi.fn().mockResolvedValue({ seats: [], outlets: [] }),
    apply: vi.fn(),
    holdNewSeats: vi.fn(),
  };
  const settings = {
    getReservationSettings: vi.fn().mockResolvedValue({ timezone: "Asia/Shanghai" }),
  };
  const service = new AdminRoomsService(
    repository as unknown as AdminRoomsRepository,
    layout as unknown as AdminLayoutRepository,
    settings as unknown as SettingsService,
    { now: () => NOW },
  );
  return { service, repository, layout };
}

describe("AdminRoomsService.update", () => {
  it("saves the room and cancels the bookings the new hours no longer cover", async () => {
    const { service, repository } = setup();
    repository.bookedAhead.mockResolvedValue(booked);
    const input = { ...room, openFrom: "09:00", openTo: "21:00" };
    const change = await service.update("r1", { ...input, version: 1 });
    expect(repository.change).toHaveBeenCalledWith("r1", 1, expect.any(Function));
    expect(repository.updateRoom).toHaveBeenCalledWith(tx, "r1", input);
    expect(repository.bookedAhead).toHaveBeenCalledWith(tx, { roomId: "r1" }, NOW);
    expect(repository.cancelBooked).toHaveBeenCalledWith(
      tx,
      ["early", "late"],
      { reason: "hours-changed", notice: "seat.cancelled_hours_changed" },
      NOW,
    );
    expect(change).toEqual({ detail, cancelled: 2 });
  });

  it("cancels nothing when the opening hours stay as they were", async () => {
    const { service, repository } = setup();
    repository.bookedAhead.mockResolvedValue(booked);
    await expect(service.update("r1", { ...room, name: "改名", version: 1 })).resolves.toEqual({
      detail,
      cancelled: 0,
    });
    expect(repository.cancelBooked).not.toHaveBeenCalled();
  });

  it("tells beforehand how many bookings new hours would cancel", async () => {
    const { service, repository } = setup();
    repository.bookedAhead.mockResolvedValue(booked);
    await expect(
      service.hoursImpact("r1", { openFrom: "09:00", openTo: "21:00" }),
    ).resolves.toEqual({ cancels: 2 });
    expect(repository.bookedAhead).toHaveBeenCalledWith(repository.reader, { roomId: "r1" }, NOW);
    repository.findDetail.mockResolvedValue(null);
    await expect(
      service.hoursImpact("nope", { openFrom: "09:00", openTo: "21:00" }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("refuses to shrink the plan under a seat or an outlet and names them", async () => {
    const { service, repository } = setup();
    repository.placements.mockResolvedValue({
      seats: [
        { code: "01", x: 2, y: 2, isActive: true },
        { code: "09", x: 16, y: 2, isActive: false },
      ],
      outlets: [{ code: "W2", x: 1, y: 11 }],
    });
    const shrink = service.update("r1", { ...room, width: 10, height: 10, version: 1 });
    await expect(shrink).rejects.toBeInstanceOf(BadRequestException);
    await expect(shrink).rejects.toMatchObject({
      response: { rule: AdminRule.OUT_OF_BOUNDS, codes: ["09", "W2"] },
    });
    expect(repository.updateRoom).not.toHaveBeenCalled();
  });

  it("turns a stale version, a missing room and a taken code into the refusals managers see", async () => {
    const { service, repository } = setup();
    repository.change.mockRejectedValueOnce(new StaleVersionError());
    await expect(service.update("r1", { ...room, version: 1 })).rejects.toMatchObject({
      status: 409,
      response: { rule: AdminRule.STALE },
    });
    repository.change.mockRejectedValueOnce(new RoomNotFoundError());
    await expect(service.update("r1", { ...room, version: 1 })).rejects.toBeInstanceOf(
      NotFoundException,
    );
    repository.change.mockRejectedValueOnce(Object.assign(new Error("unique"), { code: "P2002" }));
    await expect(service.update("r1", { ...room, version: 1 })).rejects.toMatchObject({
      response: { rule: AdminRule.ROOM_CODE_TAKEN },
    });
  });
});

describe("AdminRoomsService.create", () => {
  it("creates the room and refuses a code another room has", async () => {
    const { service, repository } = setup();
    await expect(service.create(room)).resolves.toEqual({ detail, cancelled: 0 });
    expect(repository.findDetail).toHaveBeenCalledWith("r1", NOW);
    repository.createRoom.mockRejectedValueOnce(Object.assign(new Error("dup"), { code: "P2002" }));
    await expect(service.create(room)).rejects.toBeInstanceOf(ConflictException);
  });
});

describe("AdminRoomsService.retire and restore", () => {
  it("cancels the bookings that have not ended, under way included, then hides the room", async () => {
    const { service, repository } = setup();
    repository.bookedAhead.mockResolvedValue(booked);
    await expect(service.retire("r1", 4)).resolves.toEqual({ detail, cancelled: 3 });
    expect(repository.bookedAhead).toHaveBeenCalledWith(tx, { roomId: "r1" }, NOW);
    expect(repository.cancelBooked).toHaveBeenCalledWith(
      tx,
      ["early", "noon", "late"],
      { reason: "retired", notice: "seat.cancelled_retired" },
      NOW,
    );
    expect(repository.setActive).toHaveBeenCalledWith(tx, "r1", false);
  });

  it("leaves a room that is already retired alone", async () => {
    const { service, repository } = setup({ isActive: false });
    await expect(service.retire("r1", 4)).resolves.toMatchObject({ cancelled: 0 });
    expect(repository.cancelBooked).not.toHaveBeenCalled();
    expect(repository.setActive).not.toHaveBeenCalled();
  });

  it("brings a retired room back", async () => {
    const { service, repository } = setup({ isActive: false });
    await service.restore("r1", 4);
    expect(repository.setActive).toHaveBeenCalledWith(tx, "r1", true);
  });

  it("answers 404 for an unknown room", async () => {
    const { service, repository } = setup();
    repository.findDetail.mockResolvedValue(null);
    await expect(service.detail("nope")).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe("AdminRoomsService.saveLayout", () => {
  const seat = { id: "s1", code: "01", x: 2, y: 2, isActive: true, hasHistory: true };

  it("refuses a plan that breaks a rule, naming the seats, and writes nothing", async () => {
    const { service, layout } = setup();
    const save = service.saveLayout("r1", {
      version: 1,
      seats: [
        { code: "01", x: 2, y: 2, isActive: true },
        { code: "02", x: 3, y: 2, isActive: true },
      ],
      outlets: [],
    });
    await expect(save).rejects.toBeInstanceOf(BadRequestException);
    await expect(save).rejects.toMatchObject({
      response: { rule: AdminRule.SEATS_TOO_CLOSE, codes: ["01", "02"] },
    });
    expect(layout.apply).not.toHaveBeenCalled();
  });

  it("cancels the bookings of a seat switched off before writing the plan", async () => {
    const { service, repository, layout } = setup();
    layout.stored.mockResolvedValue({ seats: [seat], outlets: [] });
    repository.bookedAhead.mockResolvedValue(booked.slice(0, 2));
    const change = await service.saveLayout("r1", {
      version: 1,
      seats: [{ ...seat, isActive: false }],
      outlets: [],
    });
    expect(repository.bookedAhead).toHaveBeenCalledWith(tx, { roomId: "r1", seatIds: ["s1"] }, NOW);
    expect(repository.cancelBooked).toHaveBeenCalledWith(
      tx,
      ["early", "noon"],
      { reason: "retired", notice: "seat.cancelled_retired" },
      NOW,
    );
    expect(layout.apply).toHaveBeenCalledOnce();
    expect(layout.holdNewSeats).not.toHaveBeenCalled();
    expect(change.cancelled).toBe(2);
  });

  it("holds new seats like the others when the plan adds some", async () => {
    const { service, repository, layout } = setup();
    await service.saveLayout("r1", {
      version: 1,
      seats: [{ code: "01", x: 2, y: 2, isActive: true }],
      outlets: [],
    });
    expect(repository.bookedAhead).not.toHaveBeenCalled();
    expect(layout.holdNewSeats).toHaveBeenCalledWith(tx, "r1", NOW);
  });
});

describe("AdminRoomsService.issueScreen", () => {
  it("returns the new link with its key and answers 404 for an unknown room", async () => {
    const { service, repository } = setup();
    repository.issueScreen.mockResolvedValueOnce(NOW);
    const link = await service.issueScreen("r1");
    const key = repository.issueScreen.mock.calls[0]?.[1];
    expect(key).toMatch(/^[\w-]{32}$/);
    expect(link).toEqual({ path: `/m1/screen/r1#key=${key}`, issuedAt: NOW.toISOString() });
    repository.issueScreen.mockResolvedValueOnce(null);
    await expect(service.issueScreen("nope")).rejects.toBeInstanceOf(NotFoundException);
  });
});
