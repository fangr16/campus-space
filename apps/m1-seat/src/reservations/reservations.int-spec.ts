import { PERMISSIONS, StaticPermissions } from "@campus/auth";
import {
  defaultPermissionsOf,
  INTERNAL_TOKEN_HEADER,
  type JwtPayload,
  Permission,
  Role,
} from "@campus/contracts";
import type { INestApplication } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createAppModule } from "../app.module";
import { CheckInRepository } from "../check-in/check-in.repository";
import { PrismaService } from "../prisma/prisma.service";
import { RemindersRepository } from "../reminders/reminders.repository";
import { CheckedInError, NotBookedError, ReservationsRepository } from "./reservations.repository";

const options = { jwtSecret: "int-secret-0123456789", internalToken: "int-token", expiresIn: "1h" };
const jwt = new JwtService({ secret: options.jwtSecret });
const permissions = new StaticPermissions(
  { admin: defaultPermissionsOf(Role.ADMIN) },
  defaultPermissionsOf(Role.STUDENT),
);
const token = (sub: string, roles: Role[] = [Role.STUDENT]) =>
  jwt.sign({
    sub,
    username: sub,
    displayName: sub,
    roles,
    departmentId: null,
  } satisfies JwtPayload);

/** Tomorrow 10:00–12:00 Shanghai (02:00Z–04:00Z): always in the future and inside opening hours. */
function tomorrowWindow(startHourUtc: number, hours: number): { from: string; to: string } {
  const from = new Date();
  from.setUTCDate(from.getUTCDate() + 1);
  from.setUTCHours(startHourUtc, 0, 0, 0);
  const to = new Date(from.getTime() + hours * 3_600_000);
  return { from: from.toISOString(), to: to.toISOString() };
}

let app: INestApplication;
let prisma: PrismaService;
let roomId: string;
let seatA: string;
let seatB: string;

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [createAppModule(options)],
  })
    .overrideProvider(PERMISSIONS)
    .useValue(permissions)
    .compile();
  app = moduleRef.createNestApplication();
  app.setGlobalPrefix("api/m1");
  await app.init();
  prisma = app.get(PrismaService);
  const room = await prisma.room.create({
    data: {
      code: "RSV-301",
      name: "预约测试自习室",
      building: "图书馆",
      floor: 3,
      openFrom: "07:00",
      openTo: "22:30",
      seats: {
        create: [
          { code: "01", x: 2, y: 2 },
          { code: "02", x: 4, y: 2 },
        ],
      },
    },
    include: { seats: true },
  });
  roomId = room.id;
  seatA = room.seats.find((s) => s.code === "01")?.id ?? "";
  seatB = room.seats.find((s) => s.code === "02")?.id ?? "";
});

beforeEach(async () => {
  await prisma.roomBlock.deleteMany();
  await prisma.seatStatus.deleteMany();
  await prisma.reservation.deleteMany();
  await prisma.setting.deleteMany();
});

afterAll(async () => {
  // Other int-spec files share the m1_test schema: leave no rows behind.
  await prisma.roomBlock.deleteMany();
  await prisma.seatStatus.deleteMany();
  await prisma.reservation.deleteMany();
  await prisma.setting.deleteMany();
  await prisma.room.deleteMany({ where: { code: "RSV-301" } });
  await app.close();
});

const MINUTE = 60_000;

/**
 * A two-hour reservation starting `startMinutes` from the real now (the service's clock),
 * booked `bookedMinutes` from now, with its RESERVED status, written as the booking would.
 */
async function seated(
  userId: string,
  startMinutes: number,
  { bookedMinutes = -24 * 60, checkedIn = false } = {},
) {
  const now = Date.now();
  const from = new Date(now + startMinutes * MINUTE);
  const to = new Date(from.getTime() + 120 * MINUTE);
  const reservation = await prisma.reservation.create({
    data: {
      seatId: seatA,
      roomId,
      userId,
      from,
      to,
      createdAt: new Date(now + bookedMinutes * MINUTE),
      checkedInAt: checkedIn ? new Date(now - MINUTE) : null,
    },
  });
  await prisma.seatStatus.create({
    data: {
      seatId: seatA,
      kind: "RESERVED",
      source: "M1_RESERVATION",
      refId: reservation.id,
      from,
      to,
    },
  });
  return reservation;
}

const remove = (sub: string, id: string) =>
  request(app.getHttpServer())
    .delete(`/api/m1/reservations/${id}`)
    .set("authorization", `Bearer ${token(sub)}`);

const post = (sub: string, body: object) =>
  request(app.getHttpServer())
    .post("/api/m1/reservations")
    .set("authorization", `Bearer ${token(sub)}`)
    .send(body);

describe("POST /api/m1/reservations", () => {
  it("creates a reservation and its RESERVED seat status with M1 provenance (X-3)", async () => {
    const res = await post("alice", { seatId: seatA, ...tomorrowWindow(2, 2) }).expect(201);
    expect(res.body.data).toMatchObject({
      seatCode: "01",
      roomCode: "RSV-301",
      status: "BOOKED",
      userId: "alice",
    });
    const statuses = await prisma.seatStatus.findMany({ where: { seatId: seatA } });
    expect(statuses).toHaveLength(1);
    expect(statuses[0]).toMatchObject({
      kind: "RESERVED",
      source: "M1_RESERVATION",
      refId: res.body.data.id,
    });
  });

  it("refuses a booking from someone without m1.reservation.create, whatever the token says (REQ-X-07)", async () => {
    // The token claims the student role; only the permission platform reports counts.
    permissions.grant("no-booking", [Permission.M1_STATS_READ]);
    await post("no-booking", { seatId: seatA, ...tomorrowWindow(5, 1) }).expect(403);
    permissions.grant("no-booking", [Permission.M1_RESERVATION_CREATE]);
    const res = await post("no-booking", { seatId: seatA, ...tomorrowWindow(5, 1) }).expect(201);
    await remove("no-booking", res.body.data.id).expect(200);
  });

  it("rejects a non-whole-hour window with the rule name in details", async () => {
    const window = tomorrowWindow(2, 2);
    const res = await post("alice", {
      seatId: seatA,
      from: window.from,
      to: window.to.replace("00:00.000Z", "30:00.000Z"),
    }).expect(400);
    expect(res.body.error).toMatchObject({
      code: "VALIDATION_FAILED",
      details: { rule: "whole-hour" },
    });
  });

  it("rejects an overlapping reservation on the same seat with 409 seat-overlap", async () => {
    await post("alice", { seatId: seatA, ...tomorrowWindow(2, 2) }).expect(201);
    const res = await post("bob", { seatId: seatA, ...tomorrowWindow(3, 2) }).expect(409);
    expect(res.body.error).toMatchObject({ code: "CONFLICT", details: { rule: "seat-overlap" } });
  });

  it("rejects a second seat for the same user in an overlapping period", async () => {
    await post("alice", { seatId: seatA, ...tomorrowWindow(2, 2) }).expect(201);
    const res = await post("alice", { seatId: seatB, ...tomorrowWindow(3, 1) }).expect(409);
    expect(res.body.error.details.rule).toBe("user-overlap");
  });

  it("lets exactly one of ten concurrent requests for the same seat succeed", async () => {
    const window = tomorrowWindow(5, 2);
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) => post(`user-${i}`, { seatId: seatA, ...window })),
    );
    const codes = results.map((r) => r.status).sort();
    expect(codes.filter((c) => c === 201)).toHaveLength(1);
    expect(codes.filter((c) => c === 409)).toHaveLength(9);
    expect(await prisma.reservation.count({ where: { status: "BOOKED" } })).toBe(1);
    expect(await prisma.seatStatus.count()).toBe(1);
  });

  it("gives only one of two parallel requests for two seats in the same period to one student", async () => {
    const window = tomorrowWindow(2, 2);

    const results = await Promise.all([
      post("alice", { seatId: seatA, ...window }),
      post("alice", { seatId: seatB, ...window }),
    ]);

    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const refused = results.find((r) => r.status === 409);
    expect(refused?.body.error.details.rule).toBe("user-overlap");
    expect(await prisma.reservation.count({ where: { userId: "alice", status: "BOOKED" } })).toBe(
      1,
    );
  });

  it("lets a student hold three reservations that have not started, even when five arrive at once", async () => {
    const results = await Promise.all(
      [2, 3, 4, 5, 6].map((hour) => post("alice", { seatId: seatA, ...tomorrowWindow(hour, 1) })),
    );

    expect(results.filter((r) => r.status === 201)).toHaveLength(3);
    const refused = results.filter((r) => r.status === 409);
    expect(refused).toHaveLength(2);
    for (const res of refused) {
      expect(res.body.error.details).toMatchObject({ rule: "too-many-upcoming", maxUpcoming: 3 });
    }
  });

  it("says the room is under repair rather than that the seat is taken", async () => {
    await request(app.getHttpServer())
      .post("/api/m1/seat-status/block")
      .set(INTERNAL_TOKEN_HEADER, options.internalToken)
      .send({
        roomId,
        source: "M3_REPAIR",
        refId: "ticket-rsv",
        from: new Date().toISOString(),
        to: "2099-12-31T23:59:59.999Z",
      })
      .expect(200);

    const res = await post("alice", { seatId: seatA, ...tomorrowWindow(2, 2) }).expect(409);

    expect(res.body.error.details).toMatchObject({ rule: "seat-blocked", blockedBy: "M3_REPAIR" });
  });

  it("honours a lower maxHours set by a system administrator, and lets nobody else change it", async () => {
    await request(app.getHttpServer())
      .put("/api/m1/settings/reservation.maxHours")
      .set("authorization", `Bearer ${token("admin", [Role.ADMIN])}`)
      .send({ value: "2" })
      .expect(200);
    const res = await post("alice", { seatId: seatA, ...tomorrowWindow(2, 3) }).expect(400);
    expect(res.body.error.details.rule).toBe("duration");

    for (const who of [token("alice"), token("mgr", [Role.ROOM_MANAGER])]) {
      await request(app.getHttpServer())
        .put("/api/m1/settings/reservation.maxHours")
        .set("authorization", `Bearer ${who}`)
        .send({ value: "8" })
        .expect(403);
    }
    const bad = await request(app.getHttpServer())
      .put("/api/m1/settings/reservation.maxHours")
      .set("authorization", `Bearer ${token("admin", [Role.ADMIN])}`)
      .send({ value: "99" })
      .expect(400);
    expect(bad.body.error.code).toBe("VALIDATION_FAILED");
  });
});

describe("DELETE /api/m1/reservations/:id", () => {
  it("cancels the caller's reservation, releases the seat and frees the window", async () => {
    const window = tomorrowWindow(2, 2);
    const created = await post("alice", { seatId: seatA, ...window }).expect(201);
    const res = await request(app.getHttpServer())
      .delete(`/api/m1/reservations/${created.body.data.id}`)
      .set("authorization", `Bearer ${token("alice")}`)
      .expect(200);
    expect(res.body.data.status).toBe("CANCELLED");
    expect(await prisma.seatStatus.count({ where: { seatId: seatA } })).toBe(0);
    await post("bob", { seatId: seatA, ...window }).expect(201);
  });

  it("answers another user's reservation as not found", async () => {
    const created = await post("alice", { seatId: seatA, ...tomorrowWindow(2, 2) }).expect(201);
    const res = await request(app.getHttpServer())
      .delete(`/api/m1/reservations/${created.body.data.id}`)
      .set("authorization", `Bearer ${token("bob")}`)
      .expect(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
  });

  it("does not overwrite a repair's cancellation that landed while the student was cancelling", async () => {
    const created = await post("alice", { seatId: seatA, ...tomorrowWindow(2, 2) }).expect(201);
    await request(app.getHttpServer())
      .post("/api/m1/seat-status/block")
      .set(INTERNAL_TOKEN_HEADER, options.internalToken)
      .send({
        roomId,
        source: "M3_REPAIR",
        refId: "ticket-race",
        from: new Date().toISOString(),
        to: "2099-12-31T23:59:59.999Z",
      })
      .expect(200);

    // The student's request had already read the reservation as booked.
    await expect(
      app.get(ReservationsRepository).cancel(created.body.data.id, "user", new Date()),
    ).rejects.toBeInstanceOf(NotBookedError);
    const row = await prisma.reservation.findUniqueOrThrow({ where: { id: created.body.data.id } });
    expect(row.cancelReason).toBe("room-repair");
  });

  it("lets a student who cannot come cancel after the start until check-in closes, without a violation", async () => {
    const started = await seated("alice", -10);
    const res = await remove("alice", started.id).expect(200);
    expect(res.body.data).toMatchObject({ status: "CANCELLED", cancelReason: "user" });
    expect(await prisma.seatStatus.count({ where: { refId: started.id } })).toBe(0);
    expect(await prisma.violation.count({ where: { userId: "alice" } })).toBe(0);

    // Booked 10 minutes ago for a slot that started 20 minutes ago: open until 5 minutes from now.
    const late = await seated("alice", -20, { bookedMinutes: -10 });
    await remove("alice", late.id).expect(200);
  });

  it("refuses once check-in has closed, and keeps a checked-in seat", async () => {
    const closed = await seated("alice", -20);
    const r1 = await remove("alice", closed.id).expect(409);
    expect(r1.body.error.details).toMatchObject({ rule: "already-started" });

    await prisma.seatStatus.deleteMany();
    const checkedIn = await seated("bob", -5, { checkedIn: true });
    const r2 = await remove("bob", checkedIn.id).expect(409);
    expect(r2.body.error.details).toMatchObject({ rule: "already-checked-in" });
    expect(
      await prisma.reservation.findUniqueOrThrow({ where: { id: checkedIn.id } }),
    ).toMatchObject({ status: "BOOKED" });
  });

  it("cancels an early check-in before the start, without a violation", async () => {
    const early = await seated("carol", 10, { checkedIn: true });
    await remove("carol", early.id).expect(200);
    expect(
      await prisma.reservation.findUniqueOrThrow({
        where: { id: early.id },
        include: { violation: true },
      }),
    ).toMatchObject({ status: "CANCELLED", cancelReason: "user", violation: null });
    expect(await prisma.seatStatus.count({ where: { refId: early.id } })).toBe(0);
  });

  it("lets exactly one of a student's cancel and the automatic no-show cancel apply", async () => {
    const reservations = app.get(ReservationsRepository);
    const reminders = app.get(RemindersRepository);
    for (let round = 0; round < 20; round++) {
      await prisma.seatStatus.deleteMany();
      const r = await seated("alice", -14);
      const [student, noShow] = await Promise.allSettled([
        reservations.cancel(r.id, "user", new Date()),
        reminders.cancelNoShow(r.id, "alice", new Date()),
      ]);
      const studentWon = student.status === "fulfilled";
      const noShowWon = noShow.status === "fulfilled" && noShow.value;
      expect(studentWon !== noShowWon).toBe(true);
      if (!studentWon) expect(student.reason).toBeInstanceOf(NotBookedError);
      const row = await prisma.reservation.findUniqueOrThrow({ where: { id: r.id } });
      expect(row.cancelReason).toBe(studentWon ? "user" : "no-show");
      expect(await prisma.violation.count({ where: { reservationId: r.id } })).toBe(
        studentWon ? 0 : 1,
      );
    }
  });

  it("lets exactly one of a cancel and a check-in apply", async () => {
    const reservations = app.get(ReservationsRepository);
    const checkIns = app.get(CheckInRepository);
    for (let round = 0; round < 20; round++) {
      await prisma.seatStatus.deleteMany();
      const r = await seated("alice", -5);
      const [cancel, checkIn] = await Promise.allSettled([
        reservations.cancel(r.id, "user", new Date()),
        checkIns.markCheckedIn(r.id, new Date()),
      ]);
      const cancelled = cancel.status === "fulfilled";
      const checkedIn = checkIn.status === "fulfilled" && checkIn.value !== null;
      expect(cancelled !== checkedIn).toBe(true);
      if (!cancelled) expect(cancel.reason).toBeInstanceOf(CheckedInError);
    }
  });

  it("lists the caller's reservations newest first", async () => {
    await post("alice", { seatId: seatA, ...tomorrowWindow(2, 1) }).expect(201);
    await post("alice", { seatId: seatB, ...tomorrowWindow(6, 1) }).expect(201);
    const res = await request(app.getHttpServer())
      .get("/api/m1/reservations/me")
      .set("authorization", `Bearer ${token("alice")}`)
      .expect(200);
    expect(res.body.data.map((r: { seatCode: string }) => r.seatCode)).toEqual(["02", "01"]);
  });
});

describe("GET /api/m1/reservations/next-slot", () => {
  const nextSlot = (sub: string, query: string) =>
    request(app.getHttpServer())
      .get(`/api/m1/reservations/next-slot?${query}`)
      .set("authorization", `Bearer ${token(sub)}`);

  it("offers the earliest window around the seat's bookings and the student's own", async () => {
    // Seat 01 is held from now until tomorrow 12:00 Shanghai; Alice holds seat 02 12:00-13:00.
    const until = tomorrowWindow(4, 1);
    await prisma.seatStatus.create({
      data: {
        seatId: seatA,
        kind: "RESERVED",
        source: "M1_RESERVATION",
        refId: "someone-else",
        from: new Date(Date.now() - 60 * MINUTE),
        to: new Date(until.from),
      },
    });
    await post("alice", { seatId: seatB, ...until }).expect(201);

    const bob = await nextSlot("bob", `seatId=${seatA}&minutes=120`).expect(200);
    expect(bob.body.data).toEqual({ slot: tomorrowWindow(4, 2) });
    const alice = await nextSlot("alice", `seatId=${seatA}&minutes=120`).expect(200);
    expect(alice.body.data).toEqual({ slot: tomorrowWindow(5, 2) });
  });

  it("answers null for a seat under repair, 404 for an unknown seat and 400 without a length", async () => {
    await request(app.getHttpServer())
      .post("/api/m1/seat-status/block")
      .set(INTERNAL_TOKEN_HEADER, options.internalToken)
      .send({
        roomId,
        source: "M3_REPAIR",
        refId: "ticket-next-slot",
        from: new Date().toISOString(),
        to: "2099-12-31T23:59:59.999Z",
      })
      .expect(200);
    const repaired = await nextSlot("bob", `seatId=${seatA}&minutes=60`).expect(200);
    expect(repaired.body.data).toEqual({ slot: null });

    await nextSlot("bob", "seatId=missing&minutes=60").expect(404);
    await nextSlot("bob", `seatId=${seatA}`).expect(400);
  });
});

describe("older pages of GET /api/m1/reservations/me (TASK-016)", () => {
  const USER = "rsv-history";
  const mine = (query = "") =>
    request(app.getHttpServer())
      .get(`/api/m1/reservations/me${query}`)
      .set("authorization", `Bearer ${token(USER)}`);
  const ids = (res: { body: { data: { id: string }[] } }) => res.body.data.map((r) => r.id);

  // The file-wide beforeEach empties reservations, so each test writes its own.
  beforeEach(async () => {
    // 120 past bookings an hour apart; the 100th to 102nd share one start, so the first page
    // ends in the middle of a tie.
    const start = Date.parse("2026-09-01T02:00:00Z");
    const startOf = (i: number) => new Date(start - (i >= 99 && i <= 101 ? 99 : i) * 3_600_000);
    await prisma.reservation.createMany({
      data: Array.from({ length: 120 }, (_, i) => ({
        seatId: seatA,
        roomId,
        userId: USER,
        from: startOf(i),
        to: new Date(startOf(i).getTime() + 3_600_000),
        status: "CANCELLED" as const,
        cancelReason: "user",
      })),
    });
  });

  it("gives the latest 100 first, then the rest after the last one shown, none twice", async () => {
    const first = await mine().expect(200);
    expect(first.body.data).toHaveLength(100);
    const starts = first.body.data.map((r: { from: string }) => r.from);
    expect([...starts].sort().reverse()).toEqual(starts);
    const last = first.body.data[99];
    const rest = await mine(
      `?limit=50&before=${encodeURIComponent(last.from)}&beforeId=${last.id}`,
    ).expect(200);
    expect(rest.body.data).toHaveLength(20);
    const all = [...ids(first), ...ids(rest)];
    expect(new Set(all).size).toBe(120);
    const end = rest.body.data[19];
    const none = await mine(`?before=${encodeURIComponent(end.from)}&beforeId=${end.id}`).expect(
      200,
    );
    expect(none.body.data).toEqual([]);
  });

  it("refuses a cursor half given and a limit over 100", async () => {
    await mine("?before=2026-09-01T02:00:00.000Z").expect(400);
    await mine("?beforeId=x").expect(400);
    await mine("?limit=101").expect(400);
    await mine("?limit=0").expect(400);
  });
});
