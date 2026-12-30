import { PERMISSIONS, StaticPermissions } from "@campus/auth";
import { defaultPermissionsOf, type JwtPayload, Role } from "@campus/contracts";
import type { INestApplication } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createAppModule } from "../app.module";
import { PrismaService } from "../prisma/prisma.service";
import { codeAt, hashScreenKey, stepOf } from "./check-in-code";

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

const SCREEN_KEY = "int-screen-key";
const SECRET = "int-screen-secret-0123456789";

let app: INestApplication;
let prisma: PrismaService;
let roomId: string;
let bareRoomId: string;
let seatIds: string[];
let bareSeatId: string;

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [createAppModule(options)],
  })
    .overrideProvider(PERMISSIONS)
    .useValue(new StaticPermissions({}, defaultPermissionsOf(Role.STUDENT)))
    .compile();
  app = moduleRef.createNestApplication();
  app.setGlobalPrefix("api/m1");
  await app.init();
  prisma = app.get(PrismaService);
  const room = await prisma.room.create({
    data: {
      code: "CHK-101",
      name: "签到测试自习室",
      building: "三教",
      floor: 1,
      openFrom: "00:00",
      openTo: "24:00",
      seats: { create: [{ code: "01" }, { code: "02", x: 2 }] },
      screen: { create: { keyHash: hashScreenKey(SCREEN_KEY), secret: SECRET } },
    },
    include: { seats: true },
  });
  roomId = room.id;
  seatIds = room.seats.map((s) => s.id).sort();
  const bare = await prisma.room.create({
    data: {
      code: "CHK-102",
      name: "没有屏幕的自习室",
      building: "三教",
      floor: 1,
      openFrom: "00:00",
      openTo: "24:00",
      seats: { create: [{ code: "01" }] },
    },
    include: { seats: true },
  });
  bareRoomId = bare.id;
  bareSeatId = bare.seats[0]?.id ?? "";
});

beforeEach(async () => {
  await prisma.seatStatus.deleteMany();
  await prisma.reservation.deleteMany();
});

afterAll(async () => {
  await prisma.seatStatus.deleteMany();
  await prisma.reservation.deleteMany();
  await prisma.room.deleteMany({ where: { code: { in: ["CHK-101", "CHK-102"] } } });
  await app.close();
});

/** A booked reservation starting `minutes` from now, written directly (booking rules are not under test). */
async function reservationStarting(minutes: number, userId = "alice", seatId = seatIds[0] ?? "") {
  const from = new Date(Date.now() + minutes * 60_000);
  const room = seatId === bareSeatId ? bareRoomId : roomId;
  return prisma.reservation.create({
    data: { seatId, roomId: room, userId, from, to: new Date(from.getTime() + 3_600_000) },
  });
}

const currentCode = () => codeAt(SECRET, roomId, stepOf(new Date()));
const wrongCode = () => (currentCode() === "000000" ? "000001" : "000000");
const checkIn = (id: string, code: string, sub = "alice") =>
  request(app.getHttpServer())
    .post(`/api/m1/reservations/${id}/check-in`)
    .set("authorization", bearer(sub))
    .send({ code });

describe("GET /api/m1/screens/:roomId", () => {
  it("shows the current code and free seats to whoever holds the screen key, without a login", async () => {
    const holder = await reservationStarting(-10, "bob", seatIds[1]);
    await prisma.seatStatus.create({
      data: {
        seatId: seatIds[1] ?? "",
        kind: "RESERVED",
        source: "M1_RESERVATION",
        refId: holder.id,
        from: holder.from,
        to: holder.to,
      },
    });
    const before = stepOf(new Date());

    const res = await request(app.getHttpServer())
      .get(`/api/m1/screens/${roomId}`)
      .set("x-screen-key", SCREEN_KEY)
      .expect(200);

    const after = stepOf(new Date());
    expect([codeAt(SECRET, roomId, before), codeAt(SECRET, roomId, after)]).toContain(
      res.body.data.code,
    );
    expect(res.body.data).toMatchObject({
      roomId,
      roomCode: "CHK-101",
      seatCount: 2,
      freeNow: 1,
    });
    expect(new Date(res.body.data.validUntil).getTime()).toBeGreaterThan(Date.now());
  });

  it("answers 404 for a wrong key, a missing key and a room without a screen", async () => {
    await request(app.getHttpServer())
      .get(`/api/m1/screens/${roomId}`)
      .set("x-screen-key", "not-the-key")
      .expect(404);
    await request(app.getHttpServer()).get(`/api/m1/screens/${roomId}`).expect(404);
    await request(app.getHttpServer())
      .get(`/api/m1/screens/${bareRoomId}`)
      .set("x-screen-key", SCREEN_KEY)
      .expect(404);
  });
});

describe("POST /api/m1/reservations/:id/check-in", () => {
  it("checks the student in with the code on screen and shows it in their list", async () => {
    const reservation = await reservationStarting(5);

    const res = await checkIn(reservation.id, currentCode()).expect(200);

    expect(res.body.data.checkedInAt).toEqual(expect.any(String));
    const mine = await request(app.getHttpServer())
      .get("/api/m1/reservations/me")
      .set("authorization", bearer("alice"))
      .expect(200);
    expect(mine.body.data[0].checkedInAt).toBe(res.body.data.checkedInAt);
    const again = await checkIn(reservation.id, currentCode()).expect(409);
    expect(again.body.error.details.rule).toBe("already-checked-in");
  });

  it("locks check-in after five wrong codes, even for the right code afterwards", async () => {
    const reservation = await reservationStarting(5);

    for (let i = 0; i < 4; i++) {
      const res = await checkIn(reservation.id, wrongCode()).expect(400);
      expect(res.body.error.details).toEqual({ rule: "wrong-code" });
    }
    const fifth = await checkIn(reservation.id, wrongCode()).expect(400);
    expect(fifth.body.error.details).toEqual({
      rule: "wrong-code",
      lockedUntil: expect.any(String),
    });

    const locked = await checkIn(reservation.id, currentCode()).expect(409);
    expect(locked.body.error.details.rule).toBe("check-in-locked");
    expect(
      (await prisma.reservation.findUniqueOrThrow({ where: { id: reservation.id } })).checkedInAt,
    ).toBeNull();
  });

  it("judges at most five codes even when fifty arrive at once", async () => {
    const reservation = await reservationStarting(5);

    const results = await Promise.all(
      Array.from({ length: 50 }, () => checkIn(reservation.id, wrongCode())),
    );

    const judged = results.filter((res) => res.status === 400);
    const locked = results.filter((res) => res.status === 409);
    expect(judged).toHaveLength(5);
    expect(locked).toHaveLength(45);
    for (const res of locked) expect(res.body.error.details.rule).toBe("check-in-locked");
    await checkIn(reservation.id, currentCode()).expect(409);
  });

  it("lets the student try again once the lock has run out, and not before", async () => {
    const running = await reservationStarting(5);
    const expired = await reservationStarting(5, "bob", seatIds[1]);
    await prisma.reservation.update({
      where: { id: running.id },
      data: { checkInLockedUntil: new Date(Date.now() + 60_000) },
    });
    await prisma.reservation.update({
      where: { id: expired.id },
      data: { checkInLockedUntil: new Date(Date.now() - 1_000), checkInFailures: 4 },
    });

    const stillLocked = await checkIn(running.id, currentCode()).expect(409);
    expect(stillLocked.body.error.details.rule).toBe("check-in-locked");
    const done = await checkIn(expired.id, currentCode(), "bob").expect(200);
    expect(done.body.data.checkedInAt).not.toBeNull();
    const row = await prisma.reservation.findUniqueOrThrow({ where: { id: expired.id } });
    expect(row).toMatchObject({ checkInFailures: 0, checkInLockedUntil: null });
  });

  it("refuses too early, someone else's reservation, a room without a screen and a malformed code", async () => {
    const early = await reservationStarting(60);
    expect((await checkIn(early.id, currentCode()).expect(409)).body.error.details.rule).toBe(
      "check-in-not-open",
    );

    const mine = await reservationStarting(5, "alice", seatIds[1]);
    await checkIn(mine.id, currentCode(), "mallory").expect(404);
    await request(app.getHttpServer())
      .post(`/api/m1/reservations/${mine.id}/check-in`)
      .send({ code: currentCode() })
      .expect(401);

    const bare = await reservationStarting(5, "carol", bareSeatId);
    expect(
      (await checkIn(bare.id, currentCode(), "carol").expect(409)).body.error.details.rule,
    ).toBe("check-in-unavailable");

    const malformed = await checkIn(mine.id, "12ab").expect(400);
    expect(malformed.body.error.code).toBe("VALIDATION_FAILED");
  });
});
