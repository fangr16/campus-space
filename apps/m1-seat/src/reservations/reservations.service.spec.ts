import type { PermissionChecker } from "@campus/auth";
import { type JwtPayload, Role } from "@campus/contracts";
import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import type { SettingsService } from "../settings/settings.service";
import {
  CheckedInError,
  NotBookedError,
  type ReservationsRepository,
  SeatBlockedError,
  SeatTakenError,
  UpcomingLimitError,
  UserOverlapError,
} from "./reservations.repository";
import { ReservationsService } from "./reservations.service";

const student: JwtPayload = {
  sub: "u1",
  username: "s",
  displayName: "S",
  roles: [Role.STUDENT],
  departmentId: "CS",
};
const now = new Date("2026-11-10T01:30:00.000Z"); // 09:30 Shanghai
const seat = {
  id: "seat-1",
  roomId: "room-1",
  isActive: true,
  room: { id: "room-1", isActive: true, departmentId: null, openFrom: "07:00", openTo: "22:30" },
};
const dto = {
  id: "r1",
  seatId: "seat-1",
  seatCode: "01",
  roomId: "room-1",
  roomCode: "LIB-301",
  roomName: "图书馆",
  userId: "u1",
  from: "2026-11-10T02:00:00.000Z",
  to: "2026-11-10T04:00:00.000Z",
  status: "BOOKED" as const,
  cancelReason: null,
  checkedInAt: null as string | null,
  createdAt: "2026-11-10T01:00:00.000Z",
};

function build(overrides: Partial<Record<keyof ReservationsRepository, unknown>> = {}) {
  const repo = {
    findSeat: vi.fn(async () => seat),
    create: vi.fn(async () => dto),
    findById: vi.fn(async () => dto),
    cancel: vi.fn(async () => ({ ...dto, status: "CANCELLED" as const, cancelReason: "user" })),
    listByUser: vi.fn(async () => [dto]),
    busyFor: vi.fn(async () => [] as { from: Date; to: Date }[]),
    ...overrides,
  };
  const settings = {
    getReservationSettings: vi.fn(async () => ({
      maxHours: 4,
      slotMinutes: 60,
      timezone: "Asia/Shanghai",
      bookAheadDays: 3,
      maxUpcoming: 3,
    })),
  } as unknown as SettingsService;
  const permissions = { has: async () => false } as unknown as PermissionChecker;
  const service = new ReservationsService(
    repo as unknown as ReservationsRepository,
    settings,
    permissions,
    { now: () => now },
  );
  return { service, repo };
}

const request = {
  seatId: "seat-1",
  from: "2026-11-10T02:00:00.000Z",
  to: "2026-11-10T04:00:00.000Z",
};

describe("ReservationsService.create", () => {
  it("creates a reservation for a valid window", async () => {
    const { service, repo } = build();
    await expect(service.create(student, request)).resolves.toEqual(dto);
    expect(repo.create).toHaveBeenCalledWith(
      {
        seatId: "seat-1",
        roomId: "room-1",
        userId: "u1",
        username: "s",
        userDisplayName: "S",
        from: new Date(request.from),
        to: new Date(request.to),
      },
      { maxUpcoming: 3, now },
    );
  });

  it("reports an unknown, inactive or invisible seat as not found", async () => {
    await expect(
      build({ findSeat: vi.fn(async () => null) }).service.create(student, request),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      build({ findSeat: vi.fn(async () => ({ ...seat, isActive: false })) }).service.create(
        student,
        request,
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    const eeRoom = { ...seat, room: { ...seat.room, departmentId: "EE" } };
    await expect(
      build({ findSeat: vi.fn(async () => eeRoom) }).service.create(student, request),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("names the broken rule in a 400", async () => {
    const { service, repo } = build();
    const error = await service
      .create(student, { ...request, to: "2026-11-10T03:30:00.000Z" })
      .catch((e) => e);
    expect(error).toBeInstanceOf(BadRequestException);
    expect(error.getResponse()).toMatchObject({ rule: "whole-hour" });
    expect(repo.create).not.toHaveBeenCalled();
  });

  it("passes the upcoming limit and the clock to the repository", async () => {
    const { service, repo } = build();
    await service.create(student, request);
    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({ seatId: "seat-1", userId: "u1" }),
      { maxUpcoming: 3, now },
    );
  });

  it("names each refusal from the repository in a 409", async () => {
    const cases: [Error, Record<string, unknown>][] = [
      [new UserOverlapError(), { rule: "user-overlap" }],
      [new UpcomingLimitError(), { rule: "too-many-upcoming", maxUpcoming: 3 }],
      [new SeatBlockedError("M3_REPAIR"), { rule: "seat-blocked", blockedBy: "M3_REPAIR" }],
    ];
    for (const [thrown, details] of cases) {
      const { service } = build({
        create: vi.fn(async () => {
          throw thrown;
        }),
      });
      const error = await service.create(student, request).catch((e) => e);
      expect(error).toBeInstanceOf(ConflictException);
      expect(error.getResponse()).toMatchObject(details);
    }
  });

  it("maps the database exclusion violation to a seat-overlap conflict", async () => {
    const { service } = build({
      create: vi.fn(async () => {
        throw new SeatTakenError();
      }),
    });
    const error = await service.create(student, request).catch((e) => e);
    expect(error).toBeInstanceOf(ConflictException);
    expect(error.getResponse()).toMatchObject({ rule: "seat-overlap" });
  });

  it("lets other repository errors propagate", async () => {
    const { service } = build({
      create: vi.fn(async () => {
        throw new Error("connection lost");
      }),
    });
    await expect(service.create(student, request)).rejects.toThrow("connection lost");
  });
});

describe("ReservationsService.cancel", () => {
  it("cancels the caller's own future reservation", async () => {
    const { service, repo } = build();
    const result = await service.cancel(student, "r1");
    expect(result.status).toBe("CANCELLED");
    expect(repo.cancel).toHaveBeenCalledWith("r1", "user", now);
  });

  it("reports someone else's reservation as not found, so ids cannot be probed", async () => {
    const { service } = build();
    await expect(service.cancel({ ...student, sub: "u2" }, "r1")).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it("reports a reservation cancelled meanwhile by a repair or a no-show as not booked", async () => {
    const { service } = build({
      cancel: vi.fn(async () => {
        throw new NotBookedError();
      }),
    });
    const error = await service.cancel(student, "r1").catch((e) => e);
    expect(error).toBeInstanceOf(ConflictException);
    expect(error.getResponse()).toMatchObject({ rule: "not-booked" });
  });

  it("lets other cancellation errors propagate", async () => {
    const { service } = build({
      cancel: vi.fn(async () => {
        throw new Error("connection lost");
      }),
    });
    await expect(service.cancel(student, "r1")).rejects.toThrow("connection lost");
  });

  it("refuses to cancel an already cancelled or started reservation", async () => {
    const cancelled = build({
      findById: vi.fn(async () => ({ ...dto, status: "CANCELLED" as const })),
    });
    const e1 = await cancelled.service.cancel(student, "r1").catch((e) => e);
    expect(e1.getResponse()).toMatchObject({ rule: "not-booked" });

    const started = build({
      findById: vi.fn(async () => ({ ...dto, from: "2026-11-10T01:00:00.000Z" })),
    });
    const e2 = await started.service.cancel(student, "r1").catch((e) => e);
    expect(e2.getResponse()).toMatchObject({ rule: "already-started" });
  });

  it("reports a missing reservation as not found", async () => {
    const { service } = build({ findById: vi.fn(async () => null) });
    await expect(service.cancel(student, "nope")).rejects.toBeInstanceOf(NotFoundException);
  });

  it("lets a student who cannot come cancel after the start, before check-in closes", async () => {
    // Started at 09:20, now 09:30: check-in is open until 09:35.
    const { service, repo } = build({
      findById: vi.fn(async () => ({ ...dto, from: "2026-11-10T01:20:00.000Z" })),
    });
    await expect(service.cancel(student, "r1")).resolves.toMatchObject({ cancelReason: "user" });
    expect(repo.cancel).toHaveBeenCalledWith("r1", "user", now);
  });

  it("lets an early check-in be cancelled before the start", async () => {
    const early = build({
      findById: vi.fn(async () => ({ ...dto, checkedInAt: "2026-11-10T01:25:00.000Z" })),
    });
    await expect(early.service.cancel(student, "r1")).resolves.toMatchObject({
      cancelReason: "user",
    });
  });

  it("keeps a checked-in seat once started, also when the check-in lands while cancelling", async () => {
    const checkedIn = build({
      findById: vi.fn(async () => ({
        ...dto,
        from: "2026-11-10T01:20:00.000Z",
        checkedInAt: "2026-11-10T01:10:00.000Z",
      })),
    });
    const e1 = await checkedIn.service.cancel(student, "r1").catch((e) => e);
    expect(e1.getResponse()).toMatchObject({ rule: "already-checked-in" });
    expect(checkedIn.repo.cancel).not.toHaveBeenCalled();

    const raced = build({
      cancel: vi.fn(async () => {
        throw new CheckedInError();
      }),
    });
    const e2 = await raced.service.cancel(student, "r1").catch((e) => e);
    expect(e2).toBeInstanceOf(ConflictException);
    expect(e2.getResponse()).toMatchObject({ rule: "already-checked-in" });
  });
});

describe("ReservationsService.nextSlot", () => {
  it("offers the earliest window of the wanted length that avoids what the seat holds", async () => {
    const busyFor = vi.fn(async () => [
      { from: new Date("2026-11-10T02:00:00.000Z"), to: new Date("2026-11-10T03:00:00.000Z") },
    ]);
    const { service } = build({ busyFor });
    await expect(service.nextSlot(student, { seatId: "seat-1", minutes: 120 })).resolves.toEqual({
      slot: { from: "2026-11-10T03:00:00.000Z", to: "2026-11-10T05:00:00.000Z" },
    });
    // Asked from the current slot through one day past the book-ahead days.
    expect(busyFor).toHaveBeenCalledWith("seat-1", "u1", {
      from: new Date("2026-11-10T01:00:00.000Z"),
      to: new Date("2026-11-14T01:30:00.000Z"),
    });
  });

  it("caps the length at the longest reservation allowed", async () => {
    const { service } = build();
    const { slot } = await service.nextSlot(student, { seatId: "seat-1", minutes: 600 });
    expect(slot).toEqual({ from: "2026-11-10T02:00:00.000Z", to: "2026-11-10T06:00:00.000Z" });
  });

  it("answers null when the seat has no such window, and 404 for a seat the student cannot use", async () => {
    const forever = [{ from: new Date(0), to: new Date("2099-12-31T00:00:00.000Z") }];
    const full = build({ busyFor: vi.fn(async () => forever) });
    await expect(
      full.service.nextSlot(student, { seatId: "seat-1", minutes: 60 }),
    ).resolves.toEqual({ slot: null });

    const retired = build({ findSeat: vi.fn(async () => ({ ...seat, isActive: false })) });
    await expect(
      retired.service.nextSlot(student, { seatId: "seat-1", minutes: 60 }),
    ).rejects.toBeInstanceOf(NotFoundException);
    const otherDepartment = build({
      findSeat: vi.fn(async () => ({ ...seat, room: { ...seat.room, departmentId: "EE" } })),
    });
    await expect(
      otherDepartment.service.nextSlot(student, { seatId: "seat-1", minutes: 60 }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe("ReservationsService.listMine (TASK-016)", () => {
  it("asks for the latest ones, or for those after the last one shown", async () => {
    const { service, repo } = build();
    await service.listMine(student, { limit: 100 });
    expect(repo.listByUser).toHaveBeenLastCalledWith(student.sub, 100, undefined);
    await service.listMine(student, {
      limit: 50,
      before: "2026-11-10T02:00:00.000Z",
      beforeId: "r9",
    });
    expect(repo.listByUser).toHaveBeenLastCalledWith(student.sub, 50, {
      from: new Date("2026-11-10T02:00:00.000Z"),
      id: "r9",
    });
  });

  it("starts from the latest when only half a cursor arrives", async () => {
    const { service, repo } = build();
    await service.listMine(student, { limit: 50, before: "2026-11-10T02:00:00.000Z" });
    expect(repo.listByUser).toHaveBeenLastCalledWith(student.sub, 50, undefined);
    await service.listMine(student, { limit: 50, beforeId: "r9" });
    expect(repo.listByUser).toHaveBeenLastCalledWith(student.sub, 50, undefined);
  });
});
