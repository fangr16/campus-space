import { PERMISSIONS, StaticPermissions } from "@campus/auth";
import { defaultPermissionsOf, type JwtPayload, Role } from "@campus/contracts";
import type { INestApplication } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createAppModule } from "../app.module";
import { PrismaService } from "../prisma/prisma.service";

const options = { jwtSecret: "int-secret-0123456789", internalToken: "int-token", expiresIn: "1h" };
const jwt = new JwtService({ secret: options.jwtSecret });
const studentToken = (sub: string) =>
  jwt.sign({
    sub,
    username: sub,
    displayName: sub,
    roles: [Role.STUDENT],
    departmentId: null,
  } satisfies JwtPayload);

const FOREVER = "2099-12-31T23:59:59.999Z";

/** Tomorrow at the given UTC hour; Shanghai opening hours 07:00–22:30 are 23:00Z–14:30Z. */
function tomorrowAt(hourUtc: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + 1);
  d.setUTCHours(hourUtc, 0, 0, 0);
  return d.toISOString();
}

let app: INestApplication;
let prisma: PrismaService;
let roomId: string;
let otherRoomId: string;
let seatIds: string[];
let otherSeatId: string;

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
      code: "BLK-101",
      name: "下架测试自习室",
      building: "三教",
      floor: 1,
      openFrom: "07:00",
      openTo: "22:30",
      seats: { create: [{ code: "01" }, { code: "02", x: 2 }, { code: "03", x: 4 }] },
    },
    include: { seats: true },
  });
  roomId = room.id;
  seatIds = room.seats.map((s) => s.id).sort();
  const other = await prisma.room.create({
    data: {
      code: "BLK-102",
      name: "隔壁自习室",
      building: "三教",
      floor: 1,
      openFrom: "07:00",
      openTo: "22:30",
      seats: { create: [{ code: "01" }] },
    },
    include: { seats: true },
  });
  otherRoomId = other.id;
  otherSeatId = other.seats[0]?.id ?? "";
});

beforeEach(async () => {
  await prisma.seatStatus.deleteMany();
  await prisma.reservation.deleteMany();
  await prisma.roomBlock.deleteMany();
});

afterAll(async () => {
  await prisma.seatStatus.deleteMany();
  await prisma.reservation.deleteMany();
  await prisma.roomBlock.deleteMany();
  await prisma.room.deleteMany({ where: { code: { in: ["BLK-101", "BLK-102"] } } });
  await app.close();
});

const internal = (path: string, body: object) =>
  request(app.getHttpServer())
    .post(`/api/m1/seat-status/${path}`)
    .set("x-internal-token", options.internalToken)
    .send(body);

const repair = (refId = "ticket-1", from = new Date().toISOString()) =>
  internal("block", { roomId, source: "M3_REPAIR", refId, from, to: FOREVER, reason: "维修中" });

const booking = (refId: string, fromHour: number, toHour: number, room = roomId) =>
  internal("block", {
    roomId: room,
    source: "M2_ROOM_BOOKING",
    refId,
    from: tomorrowAt(fromHour),
    to: tomorrowAt(toHour),
  });

const reserve = (sub: string, seatId: string, fromHour: number, toHour: number) =>
  request(app.getHttpServer())
    .post("/api/m1/reservations")
    .set("authorization", `Bearer ${studentToken(sub)}`)
    .send({ seatId, from: tomorrowAt(fromHour), to: tomorrowAt(toHour) });

/** Seat state per seat code at tomorrow's given hour, as the floor plan shows it. */
async function stateAt(hourUtc: number): Promise<Record<string, string | undefined>> {
  const res = await request(app.getHttpServer())
    .get(`/api/m1/rooms/${roomId}/seats`)
    .query({ from: tomorrowAt(hourUtc), to: tomorrowAt(hourUtc + 1) })
    .set("authorization", `Bearer ${studentToken("viewer")}`)
    .expect(200);
  const seats = res.body.data.seats as {
    code: string;
    availability: { state: string; source?: string };
  }[];
  return Object.fromEntries(
    seats.map((s) => [s.code, `${s.availability.state}:${s.availability.source ?? "-"}`]),
  );
}

describe("POST /api/m1/seat-status/block", () => {
  it("accepts only other services, never a signed-in user", async () => {
    await request(app.getHttpServer())
      .post("/api/m1/seat-status/block")
      .send({ roomId, source: "M3_REPAIR", refId: "t", from: tomorrowAt(1), to: FOREVER })
      .expect(401);
    await request(app.getHttpServer())
      .post("/api/m1/seat-status/block")
      .set("authorization", `Bearer ${studentToken("alice")}`)
      .send({ roomId, source: "M3_REPAIR", refId: "t", from: tomorrowAt(1), to: FOREVER })
      .expect(401);
    expect(await prisma.roomBlock.count()).toBe(0);
  });

  it("takes every seat of the room offline, recording who did it (X-1, X-3)", async () => {
    const res = await repair().expect(200);

    expect(res.body.data).toEqual({ roomId, affectedSeats: 3 });
    const rows = await prisma.seatStatus.findMany({ where: { seatId: { in: seatIds } } });
    expect(rows.map((r) => r.seatId).sort()).toEqual(seatIds);
    for (const row of rows) {
      expect(row).toMatchObject({ kind: "BLOCKED", source: "M3_REPAIR", refId: "ticket-1" });
    }
    expect(await stateAt(2)).toEqual({
      "01": "BLOCKED:M3_REPAIR",
      "02": "BLOCKED:M3_REPAIR",
      "03": "BLOCKED:M3_REPAIR",
    });
    const attempt = await reserve("alice", seatIds[0] ?? "", 2, 3).expect(409);
    expect(attempt.body.error.details).toMatchObject({
      rule: "seat-blocked",
      blockedBy: "M3_REPAIR",
    });
  });

  it("cancels reservations inside the blocked time, says why, and leaves the rest alone", async () => {
    const inside = await reserve("alice", seatIds[0] ?? "", 2, 4).expect(201);
    const later = await reserve("bob", seatIds[1] ?? "", 6, 8).expect(201);
    const elsewhere = await reserve("carol", otherSeatId, 2, 4).expect(201);

    await booking("booking-1", 1, 5).expect(200);

    const byId = async (id: string) => prisma.reservation.findUniqueOrThrow({ where: { id } });
    expect(await byId(inside.body.data.id)).toMatchObject({
      status: "CANCELLED",
      cancelReason: "room-booking",
    });
    expect((await byId(later.body.data.id)).status).toBe("BOOKED");
    expect((await byId(elsewhere.body.data.id)).status).toBe("BOOKED");
    const reservedRows = await prisma.seatStatus.findMany({ where: { kind: "RESERVED" } });
    expect(reservedRows.map((r) => r.refId).sort()).toEqual(
      [later.body.data.id, elsewhere.body.data.id].sort(),
    );
  });

  it("treats a repeated block from the same ticket as one block, using the latest window", async () => {
    await booking("booking-1", 1, 3).expect(200);
    await booking("booking-1", 4, 6).expect(200);

    expect(await prisma.roomBlock.count()).toBe(1);
    expect(await prisma.seatStatus.count({ where: { refId: "booking-1" } })).toBe(3);
    expect((await stateAt(1))["01"]).toBe("FREE:-");
    expect((await stateAt(4))["01"]).toBe("BLOCKED:M2_ROOM_BOOKING");
  });

  it("refuses a new whole-room booking while the room is under repair, for any date", async () => {
    await repair().expect(200);

    const res = await booking("booking-2", 1, 3).expect(409);

    expect(res.body.error.details.rule).toBe("room-under-repair");
    expect(await prisma.roomBlock.count({ where: { source: "M2_ROOM_BOOKING" } })).toBe(0);
  });

  it("lets a repair start over an approved booking and hands the time back when it ends", async () => {
    await booking("booking-1", 2, 4).expect(200);
    await repair().expect(200);

    expect((await stateAt(2))["01"]).toBe("BLOCKED:M3_REPAIR");

    await internal("release", { roomId, source: "M3_REPAIR", refId: "ticket-1" }).expect(200);

    expect((await stateAt(2))["01"]).toBe("BLOCKED:M2_ROOM_BOOKING");
    expect((await stateAt(5))["01"]).toBe("FREE:-");
  });

  it("answers 404 for an unknown room and 400 for a window that ends before it starts", async () => {
    await booking("booking-1", 1, 3, "missing-room").expect(404);
    const res = await booking("booking-1", 3, 1).expect(400);
    expect(res.body.error.details.rule).toBe("invalid-window");
  });

  it("refuses to move an existing block to another room", async () => {
    await booking("booking-1", 1, 3).expect(200);

    const res = await booking("booking-1", 1, 3, otherRoomId).expect(409);

    expect(res.body.error.details.rule).toBe("room-mismatch");
  });

  it("never leaves a booked reservation inside a repair when both arrive together", async () => {
    // Enough rounds to hit the lock-order race between a booking and a block (ADR-0023).
    for (let round = 0; round < 30; round++) {
      await prisma.seatStatus.deleteMany();
      await prisma.reservation.deleteMany();
      await prisma.roomBlock.deleteMany();
      const [reservation, block] = await Promise.all([
        reserve(`racer-${round}`, seatIds[round % 3] ?? "", 2, 3),
        repair(`ticket-race-${round}`),
      ]);
      expect([201, 409]).toContain(reservation.status);
      expect(block.status).toBe(200);
      expect(await prisma.reservation.count({ where: { status: "BOOKED" } })).toBe(0);
    }
  });

  it("redoes the block when a reservation commits under it, and cancels that one too", async () => {
    const seatId = seatIds[0] ?? "";
    const window = { from: new Date(tomorrowAt(2)), to: new Date(tomorrowAt(3)) };
    let written!: () => void;
    let commit!: () => void;
    const wrote = new Promise<void>((resolve) => {
      written = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      commit = resolve;
    });
    // A reservation written but not committed: the block cannot see it, so the block's insert
    // must wait for it and then trip the overlap constraint, which is what the retry is for.
    const pending = prisma.$transaction(
      async (tx) => {
        const r = await tx.reservation.create({
          data: { seatId, roomId, userId: "late", ...window },
        });
        await tx.seatStatus.create({
          data: { seatId, kind: "RESERVED", source: "M1_RESERVATION", refId: r.id, ...window },
        });
        written();
        await gate;
        return r.id;
      },
      { timeout: 15_000 },
    );
    await wrote;
    const blocking = repair("ticket-late").then((res) => res);
    const deadline = Date.now() + 5_000;
    let waiting = 0;
    while (waiting === 0 && Date.now() < deadline) {
      const rows = await prisma.$queryRaw<{ n: number }[]>`
        SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted`;
      waiting = rows[0]?.n ?? 0;
    }
    expect(waiting, "the block should be waiting on the uncommitted reservation").toBeGreaterThan(
      0,
    );
    commit();
    const reservationId = await pending;

    expect((await blocking).status).toBe(200);
    expect(
      await prisma.reservation.findUniqueOrThrow({ where: { id: reservationId } }),
    ).toMatchObject({ status: "CANCELLED", cancelReason: "room-repair" });
    expect(await prisma.seatStatus.count({ where: { refId: reservationId } })).toBe(0);
  });
});

describe("POST /api/m1/seat-status/release", () => {
  it("frees the seats and keeps the released block as history", async () => {
    await repair().expect(200);

    const res = await internal("release", {
      roomId,
      source: "M3_REPAIR",
      refId: "ticket-1",
    }).expect(200);

    expect(res.body.data).toEqual({ roomId, affectedSeats: 3 });
    expect(await stateAt(2)).toEqual({ "01": "FREE:-", "02": "FREE:-", "03": "FREE:-" });
    const block = await prisma.roomBlock.findFirstOrThrow({ where: { refId: "ticket-1" } });
    expect(block.releasedAt).not.toBeNull();
    await reserve("alice", seatIds[0] ?? "", 2, 3).expect(201);
  });

  it("refuses to release a block from another room and keeps the room offline", async () => {
    await repair().expect(200);

    const res = await internal("release", {
      roomId: otherRoomId,
      source: "M3_REPAIR",
      refId: "ticket-1",
    }).expect(409);

    expect(res.body.error.details.rule).toBe("room-mismatch");
    const block = await prisma.roomBlock.findFirstOrThrow({ where: { refId: "ticket-1" } });
    expect(block.releasedAt).toBeNull();
  });

  it("keeps M1's own reservations out of room blocks, even written directly", async () => {
    await expect(
      prisma.roomBlock.create({
        data: {
          roomId,
          source: "M1_RESERVATION",
          refId: "not-a-block",
          from: new Date(),
          to: new Date(Date.now() + 3_600_000),
        },
      }),
    ).rejects.toThrow(/room_blocks_source_check/);
  });

  it("answers zero affected seats for a block that does not exist", async () => {
    const res = await internal("release", { roomId, source: "M3_REPAIR", refId: "nope" }).expect(
      200,
    );

    expect(res.body.data).toEqual({ roomId, affectedSeats: 0 });
  });
});
