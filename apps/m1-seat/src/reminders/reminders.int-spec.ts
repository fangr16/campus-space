import { PERMISSIONS, StaticPermissions } from "@campus/auth";
import {
  defaultPermissionsOf,
  INTERNAL_TOKEN_HEADER,
  type JwtPayload,
  type NotificationRequest,
  Role,
} from "@campus/contracts";
import type { INestApplication } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createAppModule } from "../app.module";
import { CheckInRepository } from "../check-in/check-in.repository";
import { codeAt, hashScreenKey, stepOf } from "../check-in/check-in-code";
import { CLOCK, type Clock } from "../clock";
import { PrismaService } from "../prisma/prisma.service";
import { NOTIFIER, type Notifier, NotifierUnavailableError } from "./notifier";
import { RemindersRepository } from "./reminders.repository";
import { RemindersService } from "./reminders.service";

const options = { jwtSecret: "int-secret-0123456789", internalToken: "int-token", expiresIn: "1h" };
const jwt = new JwtService({ secret: options.jwtSecret });
const bearer = (sub: string) =>
  `Bearer ${jwt.sign({
    sub,
    username: sub,
    displayName: sub,
    roles: [Role.STUDENT],
    departmentId: null,
  } satisfies JwtPayload)}`;

/** 14:15 in Shanghai: a reservation from 14:00 is 15 minutes in. */
const T0 = new Date("2026-12-23T06:15:00.000Z");
const at = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);
const SECRET = "int-reminder-secret-0123456789";

class MovableClock implements Clock {
  current = T0;
  now() {
    return this.current;
  }
}

class RecordingNotifier implements Notifier {
  requests: NotificationRequest[] = [];
  down = false;
  async send(req: NotificationRequest) {
    if (this.down) throw new NotifierUnavailableError("message center down");
    this.requests.push(req);
  }
}

const clock = new MovableClock();
const notifier = new RecordingNotifier();
let app: INestApplication;
let prisma: PrismaService;
let reminders: RemindersService;
let roomId: string;
let blockRoomId: string;
let seatIds: string[];
let blockSeatId: string;

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [createAppModule(options)] })
    .overrideProvider(PERMISSIONS)
    .useValue(new StaticPermissions({}, defaultPermissionsOf(Role.STUDENT)))
    .overrideProvider(CLOCK)
    .useValue(clock)
    .overrideProvider(NOTIFIER)
    .useValue(notifier)
    .compile();
  app = moduleRef.createNestApplication();
  app.setGlobalPrefix("api/m1");
  await app.init();
  prisma = app.get(PrismaService);
  reminders = app.get(RemindersService);
  const room = await prisma.room.create({
    data: {
      code: "REM-101",
      name: "提醒测试自习室",
      building: "三教",
      floor: 1,
      openFrom: "00:00",
      openTo: "24:00",
      seats: { create: ["01", "02", "03", "04", "05", "06"].map((code, x) => ({ code, x })) },
      screen: {
        create: {
          keyHash: hashScreenKey("int-reminder-key"),
          secret: SECRET,
          createdAt: new Date("2026-01-01T00:00:00.000Z"),
        },
      },
    },
    include: { seats: true },
  });
  roomId = room.id;
  seatIds = room.seats.map((s) => s.id);
  const blockRoom = await prisma.room.create({
    data: {
      code: "REM-102",
      name: "维修测试自习室",
      building: "三教",
      floor: 1,
      openFrom: "00:00",
      openTo: "24:00",
      seats: { create: [{ code: "01" }] },
    },
    include: { seats: true },
  });
  blockRoomId = blockRoom.id;
  blockSeatId = blockRoom.seats[0]?.id ?? "";
});

async function clean() {
  await prisma.scanHeartbeat.deleteMany();
  await prisma.reservationNotice.deleteMany();
  await prisma.violation.deleteMany();
  await prisma.seatStatus.deleteMany();
  await prisma.roomBlock.deleteMany();
  await prisma.reservation.deleteMany();
}

beforeEach(async () => {
  await clean();
  clock.current = T0;
  notifier.requests = [];
  notifier.down = false;
});

afterAll(async () => {
  await clean();
  await prisma.room.deleteMany({ where: { code: { in: ["REM-101", "REM-102"] } } });
  await app.close();
});

/** A reservation written as M1 books one: the reservation and its seat status (rules not under test). */
async function book(
  userId: string,
  startMinutes: number,
  seat = 0,
  hours = 2,
  bookedMinutes = -600,
) {
  const seatId = seatIds[seat] ?? "";
  const from = at(startMinutes);
  const to = new Date(from.getTime() + hours * 3_600_000);
  const reservation = await prisma.reservation.create({
    data: { seatId, roomId, userId, from, to, createdAt: at(bookedMinutes) },
  });
  await prisma.seatStatus.create({
    data: { seatId, kind: "RESERVED", source: "M1_RESERVATION", refId: reservation.id, from, to },
  });
  return reservation;
}

/** As if M1 had been scanning without a gap since `minutes` from T0 (an hour by default). */
async function runningSince(minutes = -60) {
  await prisma.scanHeartbeat.create({
    data: { name: "reminders", availableSince: at(minutes), lastScanAt: at(-1) },
  });
}

const sentTo = (userId: string) =>
  notifier.requests.filter((r) => r.recipientIds.includes(userId)).map((r) => r.template);

describe("reminder scan (REQ-M1-06)", () => {
  it("reminds an unchecked student 15 minutes before the start, once, and nobody who checked in", async () => {
    await book("alice", 15, 0);
    const checkedIn = await book("bob", 10, 1);
    await prisma.reservation.update({ where: { id: checkedIn.id }, data: { checkedInAt: at(-1) } });
    await book("carol", 20, 2);

    await reminders.scan();
    await reminders.scan();

    expect(notifier.requests).toHaveLength(1);
    expect(notifier.requests[0]).toMatchObject({
      template: "seat.check_in_open",
      recipientIds: ["alice"],
      data: { roomName: "提醒测试自习室", seatCode: "01", startLabel: "12月23日 14:30" },
    });
    expect(sentTo("bob")).toEqual([]);
    expect(sentTo("carol")).toEqual([]);
  });

  it("reminds again 10 minutes after the start while the student has not checked in", async () => {
    await book("alice", -10, 0);
    const checkedIn = await book("bob", -12, 1);
    await prisma.reservation.update({
      where: { id: checkedIn.id },
      data: { checkedInAt: at(-20) },
    });

    await reminders.scan();

    expect(sentTo("alice")).toEqual(["seat.check_in_late"]);
    expect(sentTo("bob")).toEqual([]);
  });

  it("cancels a no-show once check-in closed: the seat is free for another student, one violation is recorded and the student is told", async () => {
    await runningSince();
    const missed = await book("alice", -16, 0);

    const result = await reminders.scan();

    expect(result.cancelled).toBe(1);
    const row = await prisma.reservation.findUniqueOrThrow({ where: { id: missed.id } });
    expect(row).toMatchObject({ status: "CANCELLED", cancelReason: "no-show", cancelledAt: T0 });
    expect(sentTo("alice")).toEqual(["seat.no_show"]);
    const history = await request(app.getHttpServer())
      .get("/api/m1/reservations/me")
      .set("authorization", bearer("alice"))
      .expect(200);
    expect(history.body.data[0]).toMatchObject({ id: missed.id, cancelReason: "no-show" });

    // 15:00 to 16:00 overlaps the cancelled 14:00 to 16:00; it is bookable again.
    await request(app.getHttpServer())
      .post("/api/m1/reservations")
      .set("authorization", bearer("bob"))
      .send({ seatId: seatIds[0], from: at(45).toISOString(), to: at(105).toISOString() })
      .expect(201);

    const mine = await request(app.getHttpServer())
      .get("/api/m1/violations/me")
      .set("authorization", bearer("alice"))
      .expect(200);
    expect(mine.body.data).toEqual({ count: 1, days: 30 });
    const others = await request(app.getHttpServer())
      .get("/api/m1/violations/me")
      .set("authorization", bearer("bob"))
      .expect(200);
    expect(others.body.data).toEqual({ count: 0, days: 30 });

    // Violations are recorded only: alice can still book.
    await request(app.getHttpServer())
      .post("/api/m1/reservations")
      .set("authorization", bearer("alice"))
      .send({ seatId: seatIds[1], from: at(45).toISOString(), to: at(105).toISOString() })
      .expect(201);
  });

  it("counts only the last 30 days of violations", async () => {
    const old = await book("alice", -60 * 24 * 31, 0);
    await prisma.violation.create({
      data: { userId: "alice", reservationId: old.id, occurredAt: at(-60 * 24 * 31) },
    });

    const res = await request(app.getHttpServer())
      .get("/api/m1/violations/me")
      .set("authorization", bearer("alice"))
      .expect(200);

    expect(res.body.data.count).toBe(0);
  });

  it("gives a student who booked after the start 15 minutes from booking before cancelling", async () => {
    await runningSince();
    // The 14:01 slot booked at 14:14: check-in stays open until 14:29.
    const late = await book("alice", -14, 0, 2, -1);

    for (const minute of [2, 6, 10, 13]) {
      clock.current = at(minute);
      expect((await reminders.scan()).cancelled).toBe(0);
    }
    expect(sentTo("alice")).toEqual(["seat.check_in_late"]);

    clock.current = at(15);
    expect((await reminders.scan()).cancelled).toBe(1);
    expect(await prisma.reservation.findUniqueOrThrow({ where: { id: late.id } })).toMatchObject({
      status: "CANCELLED",
      cancelReason: "no-show",
    });
  });

  it("does not blame a student for a reservation that ended while M1 was not running", async () => {
    const ended = await book("alice", -180, 0, 2);

    await reminders.scan();

    const row = await prisma.reservation.findUniqueOrThrow({ where: { id: ended.id } });
    expect(row.status).toBe("BOOKED");
    expect(await prisma.violation.count()).toBe(0);
    expect(notifier.requests).toEqual([]);
  });

  it("does not blame a student when M1 was not running for the whole check-in window", async () => {
    // M1 has just started: nothing proves the student could check in at 13:45 to 14:00.
    const unwatched = await book("alice", -16, 0);

    await reminders.scan();

    expect(
      await prisma.reservation.findUniqueOrThrow({ where: { id: unwatched.id } }),
    ).toMatchObject({ status: "BOOKED", cancelReason: null });
    expect(await prisma.violation.count()).toBe(0);
  });

  it("neither reminds nor cancels in a room without a check-in screen, where nobody can check in", async () => {
    await runningSince();
    const missed = await prisma.reservation.create({
      data: { seatId: blockSeatId, roomId: blockRoomId, userId: "alice", from: at(-16), to: at(5) },
    });
    await prisma.reservation.create({
      data: { seatId: blockSeatId, roomId: blockRoomId, userId: "bob", from: at(10), to: at(70) },
    });

    expect(await reminders.scan()).toMatchObject({ queued: 0, cancelled: 0 });
    expect(await prisma.reservation.findUniqueOrThrow({ where: { id: missed.id } })).toMatchObject({
      status: "BOOKED",
    });
    expect(await prisma.violation.count()).toBe(0);
    expect(notifier.requests).toEqual([]);
  });

  it("does not blame a student when the screen was set up after their check-in window opened", async () => {
    await runningSince();
    // Check-in for a 13:59 start opened at 13:44; the screen only arrived at 13:50.
    const reservation = await book("alice", -16, 0);
    await prisma.roomScreen.update({ where: { roomId }, data: { createdAt: at(-25) } });

    try {
      expect((await reminders.scan()).cancelled).toBe(0);
      expect(
        await prisma.reservation.findUniqueOrThrow({ where: { id: reservation.id } }),
      ).toMatchObject({ status: "BOOKED" });
    } finally {
      await prisma.roomScreen.update({
        where: { roomId },
        data: { createdAt: new Date("2026-01-01T00:00:00.000Z") },
      });
    }
  });

  it("starts watching afresh after a gap between scans, and keeps watching while scans continue", async () => {
    await prisma.scanHeartbeat.create({
      data: { name: "reminders", availableSince: at(-120), lastScanAt: at(-20) },
    });
    const duringGap = await book("alice", -16, 0);

    await reminders.scan();
    clock.current = at(4);
    await reminders.scan();

    const heartbeat = await prisma.scanHeartbeat.findUniqueOrThrow({
      where: { name: "reminders" },
    });
    expect(heartbeat).toMatchObject({ availableSince: T0, lastScanAt: at(4) });
    const row = await prisma.reservation.findUniqueOrThrow({ where: { id: duringGap.id } });
    expect(row.status).toBe("BOOKED");
  });

  it("lets a student check in at exactly 15 minutes and cancels only a moment after", async () => {
    await runningSince();
    const early = await book("alice", -15, 0);
    const late = await book("bob", -15, 1);
    const checkIn = (id: string, user: string) =>
      request(app.getHttpServer())
        .post(`/api/m1/reservations/${id}/check-in`)
        .set("authorization", bearer(user))
        .send({ code: codeAt(SECRET, roomId, stepOf(clock.now())) });

    await checkIn(early.id, "alice").expect(200);
    expect((await reminders.scan()).cancelled).toBe(0);

    clock.current = new Date(T0.getTime() + 1);
    const closed = await checkIn(late.id, "bob").expect(409);
    expect(closed.body.error.details.rule).toBe("check-in-closed");
    expect((await reminders.scan()).cancelled).toBe(1);
    expect(await prisma.reservation.findUniqueOrThrow({ where: { id: early.id } })).toMatchObject({
      status: "BOOKED",
    });
  });

  it("never applies both a check-in and a cancellation, even when two servers' clocks differ", async () => {
    const racers = await Promise.all([0, 1, 2, 3].map((seat) => book(`racer-${seat}`, -15, seat)));
    const checkIns = app.get(CheckInRepository);
    const scans = app.get(RemindersRepository);

    // One server still sees 14:15:00.000 and checks the students in; another sees 14:15:00.001.
    await Promise.all([
      ...racers.map((r) => checkIns.markCheckedIn(r.id, T0)),
      ...racers.map((r) => scans.cancelNoShow(r.id, r.userId, new Date(T0.getTime() + 1))),
    ]);

    for (const racer of racers) {
      const row = await prisma.reservation.findUniqueOrThrow({ where: { id: racer.id } });
      const violations = await prisma.violation.count({ where: { reservationId: racer.id } });
      if (row.checkedInAt) {
        expect(row.status).toBe("BOOKED");
        expect(violations).toBe(0);
      } else {
        expect(row).toMatchObject({ status: "CANCELLED", cancelReason: "no-show" });
        expect(violations).toBe(1);
      }
    }
  });

  it("keeps notices while the message center is down and drops reminders that came too late", async () => {
    await runningSince();
    const reservation = await book("alice", 15, 0);
    notifier.down = true;

    // Scans keep running every 4 minutes from 14:15 to 14:43; only delivery fails.
    for (let minute = 0; minute <= 28; minute += 4) {
      clock.current = at(minute);
      await reminders.scan();
    }
    notifier.down = false;
    clock.current = at(32);
    const result = await reminders.scan();

    // The first reminder was already dropped by a scan after 14:30, while delivery still failed.
    expect(result).toMatchObject({ cancelled: 1, sent: 1, dropped: 1 });
    expect(sentTo("alice")).toEqual(["seat.no_show"]);
    const notices = await prisma.reservationNotice.findMany({
      where: { reservationId: reservation.id },
      orderBy: { createdAt: "asc" },
    });
    expect(notices.map((n) => [n.kind, Boolean(n.sentAt), Boolean(n.droppedAt)])).toEqual([
      ["seat.check_in_open", false, true],
      ["seat.check_in_late", false, true],
      ["seat.no_show", true, false],
    ]);
    expect(notices[0]?.attempts).toBeGreaterThan(0);
  });
});

describe("room blocks tell the students they cancelled (REQ-X-06)", () => {
  it("queues a notice for each cancelled reservation, naming the repair, without a violation", async () => {
    const from = at(60);
    const reservation = await prisma.reservation.create({
      data: { seatId: blockSeatId, roomId: blockRoomId, userId: "alice", from, to: at(120) },
    });

    await request(app.getHttpServer())
      .post("/api/m1/seat-status/block")
      .set(INTERNAL_TOKEN_HEADER, options.internalToken)
      .send({
        roomId: blockRoomId,
        source: "M3_REPAIR",
        refId: "ticket-1",
        from: T0.toISOString(),
        to: "2099-12-31T23:59:59.999Z",
      })
      .expect(200);
    await reminders.scan();

    expect(notifier.requests).toEqual([
      expect.objectContaining({
        eventKey: `m1:${reservation.id}:seat.cancelled_room_repair`,
        template: "seat.cancelled_room_repair",
        recipientIds: ["alice"],
        data: { roomName: "维修测试自习室", seatCode: "01", startLabel: "12月23日 15:15" },
      }),
    ]);
    expect(await prisma.violation.count()).toBe(0);
  });
});
