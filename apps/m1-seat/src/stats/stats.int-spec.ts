import {
  type JwtPayload,
  NO_OUTCOMES,
  type OutcomeCounts,
  Permission,
  Role,
  type RoomStats,
  type StatsOverview,
} from "@campus/contracts";
import type { INestApplication } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { StaticPermissions } from "../../test/permissions";
import { createAppModule } from "../app.module";
import { CLOCK } from "../clock";
import { PERMISSIONS, PermissionsUnavailableError } from "../permissions/permission-client";
import { PrismaService } from "../prisma/prisma.service";

const options = { jwtSecret: "int-secret-0123456789", internalToken: "int-token", expiresIn: "1h" };
const jwt = new JwtService({ secret: options.jwtSecret });
const token = (sub: string, roles: Role[]) =>
  jwt.sign({
    sub,
    username: sub,
    displayName: sub,
    roles,
    departmentId: null,
  } satisfies JwtPayload);

const OPS = token("sta-ops", [Role.OPS_MANAGER]);
const MANAGER = token("sta-manager", [Role.ROOM_MANAGER]);
const permissions = new StaticPermissions({
  "sta-ops": [Permission.M1_STATS_READ],
  "sta-manager": [Permission.M1_ROOM_MANAGE, Permission.M1_VIOLATION_VOID],
});
const PREFIX = "STA-";
const BUILDING = "统计测试楼";
const ELSEWHERE = "别的统计楼";
/** Half past noon in Shanghai on the second day of the range. */
const NOW = new Date("2026-12-10T12:30:00+08:00");
const RANGE = "from=2026-12-09&to=2026-12-10";

const at = (local: string) => new Date(`${local}:00+08:00`);

let app: INestApplication;
let prisma: PrismaService;
const ids: Record<string, string> = {};

interface Booking {
  seat: string;
  from: string;
  to: string;
  checkedInAt?: string;
  cancelReason?: string;
  violation?: "standing" | "voided";
}

async function book(b: Booking) {
  const seatId = ids[b.seat] ?? "";
  const seat = await prisma.seat.findUniqueOrThrow({ where: { id: seatId } });
  const reservation = await prisma.reservation.create({
    data: {
      seatId,
      roomId: seat.roomId,
      userId: "sta-student",
      from: at(b.from),
      to: at(b.to),
      status: b.cancelReason ? "CANCELLED" : "BOOKED",
      cancelReason: b.cancelReason ?? null,
      cancelledAt: b.cancelReason ? at(b.from) : null,
      checkedInAt: b.checkedInAt ? at(b.checkedInAt) : null,
      createdAt: at("2026-12-01T08:00"),
    },
  });
  if (b.violation) {
    await prisma.violation.create({
      data: {
        userId: "sta-student",
        reservationId: reservation.id,
        occurredAt: new Date(at(b.from).getTime() + 15 * 60_000),
        ...(b.violation === "voided"
          ? {
              voidedAt: NOW,
              voidedById: "sta-manager",
              voidedByName: "李老师",
              voidReason: "屏幕坏了",
            }
          : {}),
      },
    });
  }
}

async function room(
  code: string,
  data: { building?: string; isActive?: boolean; openTo?: string },
) {
  const made = await prisma.room.create({
    data: {
      code: `${PREFIX}${code}`,
      name: `${code}室`,
      building: data.building ?? BUILDING,
      floor: 1,
      openFrom: "08:00",
      openTo: data.openTo ?? "22:00",
      isActive: data.isActive ?? true,
      width: 12,
      height: 8,
      seats: {
        create: [
          { code: "01", x: 2, y: 2 },
          { code: "02", x: 5, y: 2 },
          { code: "03", x: 8, y: 2, isActive: false },
        ],
      },
      outlets: { create: [{ code: "P1", x: 0, y: 2, range: 3 }] },
    },
    include: { seats: true },
  });
  ids[code] = made.id;
  for (const seat of made.seats) ids[`${code}/${seat.code}`] = seat.id;
}

const counts = (patch: Partial<OutcomeCounts>): OutcomeCounts => ({ ...NO_OUTCOMES, ...patch });
const get = (path: string, as = OPS) =>
  request(app.getHttpServer())
    .get(`/api/m1/admin/stats${path}`)
    .set("Authorization", `Bearer ${as}`);

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [createAppModule(options)] })
    .overrideProvider(PERMISSIONS)
    .useValue(permissions)
    .overrideProvider(CLOCK)
    .useValue({ now: () => NOW })
    .compile();
  app = moduleRef.createNestApplication();
  app.setGlobalPrefix("api/m1");
  await app.init();
  prisma = app.get(PrismaService);
  await prisma.room.deleteMany({ where: { code: { startsWith: PREFIX } } });
  await prisma.setting.deleteMany();
  await room("A", {});
  await room("B", { openTo: "12:00" });
  await room("C", { isActive: false });
  await room("D", { isActive: false });
  await room("E", { building: ELSEWHERE });

  const bookings: Booking[] = [
    // Room A, seat 01
    {
      seat: "A/01",
      from: "2026-12-09T09:00",
      to: "2026-12-09T11:00",
      checkedInAt: "2026-12-09T08:55",
    },
    {
      seat: "A/01",
      from: "2026-12-09T14:00",
      to: "2026-12-09T15:30",
      cancelReason: "no-show",
      violation: "standing",
    },
    // Local day edges: 00:30 and 23:30 of the range's days count, the days around them do not.
    { seat: "A/01", from: "2026-12-09T00:30", to: "2026-12-09T01:30", cancelReason: "user" },
    { seat: "A/01", from: "2026-12-08T23:30", to: "2026-12-09T00:00", cancelReason: "user" },
    { seat: "A/01", from: "2026-12-10T23:30", to: "2026-12-11T00:00", cancelReason: "user" },
    { seat: "A/01", from: "2026-12-11T00:30", to: "2026-12-11T01:30", cancelReason: "user" },
    // Room A, seat 02
    {
      seat: "A/02",
      from: "2026-12-09T10:00",
      to: "2026-12-09T12:00",
      cancelReason: "no-show",
      violation: "voided",
    },
    { seat: "A/02", from: "2026-12-09T08:00", to: "2026-12-09T09:00", cancelReason: "user" },
    { seat: "A/02", from: "2026-12-10T08:00", to: "2026-12-10T10:00", cancelReason: "room-repair" },
    { seat: "A/02", from: "2026-12-10T08:00", to: "2026-12-10T10:00" },
    {
      seat: "A/02",
      from: "2026-12-10T12:00",
      to: "2026-12-10T14:00",
      checkedInAt: "2026-12-10T11:58",
    },
    { seat: "A/02", from: "2026-12-10T15:00", to: "2026-12-10T16:00" },
    // Room A, retired seat 03
    {
      seat: "A/03",
      from: "2026-12-09T09:00",
      to: "2026-12-09T10:00",
      checkedInAt: "2026-12-09T09:01",
    },
    // Room B
    {
      seat: "B/01",
      from: "2026-12-10T09:00",
      to: "2026-12-10T10:30",
      checkedInAt: "2026-12-10T09:05",
    },
    // Room C, retired after this booking was cancelled
    { seat: "C/01", from: "2026-12-09T09:00", to: "2026-12-09T10:00", cancelReason: "retired" },
    {
      seat: "C/01",
      from: "2026-12-09T11:00",
      to: "2026-12-09T13:00",
      checkedInAt: "2026-12-09T11:00",
    },
    // Room E, another building
    {
      seat: "E/01",
      from: "2026-12-09T09:00",
      to: "2026-12-09T10:00",
      checkedInAt: "2026-12-09T09:00",
    },
  ];
  for (const b of bookings) await book(b);
});

afterAll(async () => {
  await prisma.room.deleteMany({ where: { code: { startsWith: PREFIX } } });
  await app.close();
});

const ROOM_A = counts({
  checkedIn: 3,
  noShow: 1,
  noShowVoided: 1,
  cancelledByStudent: 3,
  cancelledBySystem: 1,
  unjudged: 1,
  pending: 1,
});

describe("operations statistics (REQ-M1-08)", () => {
  it("counts every outcome per room, with checked-in and estimated open seat-hours", async () => {
    const res = await get(`?${RANGE}&building=${encodeURIComponent(BUILDING)}`).expect(200);
    const body: StatsOverview = res.body.data;
    expect(body).toMatchObject({ from: "2026-12-09", to: "2026-12-10", days: 2 });
    expect(body.rooms.map((r) => r.code)).toEqual(["STA-A", "STA-B", "STA-C"]);
    const [a, b, c] = body.rooms;
    // Two active seats, open 14 hours on the 9th and 08:00 to 12:30 on the 10th. The hour
    // checked in on retired seat 03 counts as a booking but not toward utilization.
    expect(a).toMatchObject({ seats: 2, counts: ROOM_A, usedSeatHours: 2.5, openSeatHours: 37 });
    expect(b).toMatchObject({
      seats: 2,
      counts: counts({ checkedIn: 1 }),
      usedSeatHours: 1.5,
      openSeatHours: 16,
    });
    // A retired room keeps its bookings but adds nothing to utilization.
    expect(c).toMatchObject({
      isActive: false,
      seats: 0,
      counts: counts({ checkedIn: 1, cancelledBySystem: 1 }),
      usedSeatHours: 0,
      openSeatHours: 0,
    });
    expect(body.buildings).toEqual(expect.arrayContaining([BUILDING, ELSEWHERE]));
  });

  it("cuts days at Shanghai midnight and lists quiet days", async () => {
    const res = await get(`?${RANGE}&building=${encodeURIComponent(BUILDING)}`).expect(200);
    expect(res.body.data.daily).toEqual([
      {
        day: "2026-12-09",
        counts: counts({
          checkedIn: 3,
          noShow: 1,
          noShowVoided: 1,
          cancelledByStudent: 2,
          cancelledBySystem: 1,
        }),
      },
      {
        day: "2026-12-10",
        counts: counts({
          checkedIn: 2,
          cancelledByStudent: 1,
          cancelledBySystem: 1,
          unjudged: 1,
          pending: 1,
        }),
      },
    ]);
    const week = await get(
      `?from=2026-12-04&to=2026-12-10&building=${encodeURIComponent(BUILDING)}`,
    );
    expect(week.body.data.daily).toHaveLength(7);
    expect(week.body.data.daily[0]).toEqual({ day: "2026-12-04", counts: NO_OUTCOMES });
  });

  it("splits booked seat-hours over the clock hours they cover, cancelled ones left out", async () => {
    const res = await get(`?${RANGE}&building=${encodeURIComponent(BUILDING)}`).expect(200);
    const busy = res.body.data.hourly.filter(
      (h: { checkedIn: number; missed: number; pending: number }) =>
        h.checkedIn + h.missed + h.pending > 0,
    );
    expect(busy).toEqual([
      { hour: 8, checkedIn: 0, missed: 1, pending: 0 },
      { hour: 9, checkedIn: 3, missed: 1, pending: 0 },
      { hour: 10, checkedIn: 1.5, missed: 1, pending: 0 },
      { hour: 11, checkedIn: 1, missed: 1, pending: 0 },
      { hour: 12, checkedIn: 2, missed: 0, pending: 0 },
      { hour: 13, checkedIn: 1, missed: 0, pending: 0 },
      { hour: 14, checkedIn: 0, missed: 1, pending: 0 },
      { hour: 15, checkedIn: 0, missed: 0.5, pending: 1 },
    ]);
    expect(res.body.data.hourly).toHaveLength(24);
  });

  it("counts every room without a building, and leaves out retired rooms nobody booked", async () => {
    const res = await get(`?${RANGE}`).expect(200);
    const codes = res.body.data.rooms.map((r: { code: string }) => r.code);
    expect(codes).toEqual(expect.arrayContaining(["STA-A", "STA-B", "STA-C", "STA-E"]));
    expect(codes).not.toContain("STA-D");
  });

  it("shows one room seat by seat, retired seats included", async () => {
    const res = await get(`/rooms/${ids.A}?${RANGE}`).expect(200);
    const body: RoomStats = res.body.data;
    expect(body.room).toMatchObject({
      code: "STA-A",
      width: 12,
      height: 8,
      counts: ROOM_A,
      usedSeatHours: 2.5,
      openSeatHours: 37,
    });
    expect(body.seats.map((s) => [s.code, s.isActive, s.bookedHours, s.usedHours])).toEqual([
      ["01", true, 3.5, 2],
      ["02", true, 7, 0.5],
      ["03", false, 1, 0],
    ]);
    expect(body.seats[1]?.counts).toEqual(
      counts({
        checkedIn: 1,
        noShowVoided: 1,
        cancelledByStudent: 1,
        cancelledBySystem: 1,
        unjudged: 1,
        pending: 1,
      }),
    );
    expect(body.outlets.map((o) => o.code)).toEqual(["P1"]);
    expect(body.daily.map((d) => d.day)).toEqual(["2026-12-09", "2026-12-10"]);
    expect(body.hourly.find((h) => h.hour === 9)).toEqual({
      hour: 9,
      checkedIn: 2,
      missed: 1,
      pending: 0,
    });
  });

  it("answers 404 for a room that does not exist", async () => {
    await get(`/rooms/nope?${RANGE}`).expect(404);
  });

  it("refuses bad ranges", async () => {
    for (const query of [
      "",
      "?from=2026-12-10&to=2026-12-09",
      "?from=2026-02-30&to=2026-03-01",
      "?from=2025-01-01&to=2026-12-10",
      "?from=2026-12-09",
    ]) {
      await get(query).expect(400);
    }
    await get(`/rooms/${ids.A}?from=2026-12-10&to=2026-12-09`).expect(400);
  });

  it("lets only holders of 看运营统计 in, and refuses everyone while platform cannot say", async () => {
    await get(`?${RANGE}`, MANAGER).expect(403);
    await get(`/rooms/${ids.A}?${RANGE}`, MANAGER).expect(403);
    permissions.grant("sta-manager", [Permission.M1_STATS_READ]);
    await get(`?${RANGE}`, MANAGER).expect(200);
    const spy = vi
      .spyOn(permissions, "permissionsOf")
      .mockRejectedValue(new PermissionsUnavailableError("down"));
    try {
      await get(`?${RANGE}`).expect(503);
    } finally {
      spy.mockRestore();
    }
  });
});
