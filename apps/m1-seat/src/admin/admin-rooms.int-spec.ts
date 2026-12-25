import {
  type AdminRoomChange,
  type AdminRoomDetail,
  AdminRule,
  type JwtPayload,
  NotificationTemplate,
  Permission,
  Role,
} from "@campus/contracts";
import type { INestApplication } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { StaticPermissions } from "../../test/permissions";
import { createAppModule } from "../app.module";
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

const MANAGER = token("adm-manager", [Role.ROOM_MANAGER]);
const ADMIN = token("adm-admin", [Role.ADMIN]);
const STUDENT = token("adm-student", [Role.STUDENT]);
const OPS = token("adm-ops", [Role.OPS_MANAGER]);
const MINUTE = 60_000;
const PREFIX = "ADM-";
const permissions = new StaticPermissions({
  "adm-manager": [Permission.M1_ROOM_MANAGE, Permission.M1_VIOLATION_VOID],
  "adm-admin": Object.values(Permission),
  "adm-ops": [Permission.M1_STATS_READ],
});

let app: INestApplication;
let prisma: PrismaService;
let counter = 0;

const room = (overrides: Record<string, unknown> = {}) => ({
  code: `${PREFIX}${++counter}`,
  name: "管理测试自习室",
  building: "测试楼",
  floor: 2,
  openFrom: "07:00",
  openTo: "22:30",
  departmentId: null,
  width: 18,
  height: 12,
  ...overrides,
});

/** An instant `days` days from now at `hour`:00 Shanghai time. */
function shanghaiAt(days: number, hour: number): Date {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(
    new Date(Date.now() + days * 24 * 60 * MINUTE),
  );
  return new Date(`${day}T${String(hour).padStart(2, "0")}:00:00+08:00`);
}

async function createRoom(overrides: Record<string, unknown> = {}): Promise<AdminRoomDetail> {
  const res = await request(app.getHttpServer())
    .post("/api/m1/admin/rooms")
    .set("Authorization", `Bearer ${MANAGER}`)
    .send(room(overrides))
    .expect(201);
  return (res.body.data as AdminRoomChange).detail;
}

async function booking(
  seatId: string,
  roomId: string,
  userId: string,
  from: Date,
  to: Date,
  checkedIn = false,
) {
  const reservation = await prisma.reservation.create({
    data: { seatId, roomId, userId, from, to, checkedInAt: checkedIn ? new Date() : null },
  });
  await prisma.seatStatus.create({
    data: { seatId, kind: "RESERVED", source: "M1_RESERVATION", refId: reservation.id, from, to },
  });
  return reservation;
}

const send = (method: "put" | "post", path: string, body: object, as = MANAGER) =>
  request(app.getHttpServer())
    [method](`/api/m1/admin/rooms${path}`)
    .set("Authorization", `Bearer ${as}`)
    .send(body);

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
  await prisma.room.deleteMany({ where: { code: { startsWith: PREFIX } } });
  await prisma.setting.deleteMany();
});

afterAll(async () => {
  await prisma.room.deleteMany({ where: { code: { startsWith: PREFIX } } });
  await app.close();
});

describe("admin rooms (TASK-014, REQ-M1-02)", () => {
  it("follows a permission given or taken away at once, without a new token", async () => {
    const server = app.getHttpServer();
    const rooms = () =>
      request(server).get("/api/m1/admin/rooms").set("Authorization", `Bearer ${STUDENT}`);
    await rooms().expect(403);
    permissions.grant("adm-student", [Permission.M1_ROOM_MANAGE]);
    await rooms().expect(200);
    const mine = await request(server)
      .get("/api/m1/me/permissions")
      .set("Authorization", `Bearer ${STUDENT}`)
      .expect(200);
    expect(mine.body.data).toEqual({ permissions: [Permission.M1_ROOM_MANAGE] });
    permissions.grant("adm-student", []);
    await rooms().expect(403);
  });

  it("refuses management with 503 while platform cannot say who may do what", async () => {
    const spy = vi
      .spyOn(permissions, "permissionsOf")
      .mockRejectedValue(new PermissionsUnavailableError("down"));
    try {
      const res = await request(app.getHttpServer())
        .get("/api/m1/admin/rooms")
        .set("Authorization", `Bearer ${MANAGER}`)
        .expect(503);
      expect(res.body.error.details.rule).toBe("permissions-unavailable");
      await request(app.getHttpServer())
        .get("/api/m1/rooms")
        .set("Authorization", `Bearer ${STUDENT}`)
        .expect(200);
    } finally {
      spy.mockRestore();
    }
  });

  it("lets room managers and administrators in and keeps everyone else out", async () => {
    const server = app.getHttpServer();
    for (const caller of [STUDENT, OPS]) {
      await request(server)
        .get("/api/m1/admin/rooms")
        .set("Authorization", `Bearer ${caller}`)
        .expect(403);
    }
    await send("post", "", room(), STUDENT).expect(403);
    for (const caller of [MANAGER, ADMIN]) {
      await request(server)
        .get("/api/m1/admin/rooms")
        .set("Authorization", `Bearer ${caller}`)
        .expect(200);
    }
  });

  it("creates a room students see at once, and refuses a taken code or reversed hours", async () => {
    const detail = await createRoom();
    expect(detail.room).toMatchObject({ isActive: true, seatCount: 0, version: 1 });
    expect(detail.seats).toEqual([]);
    const listed = await request(app.getHttpServer())
      .get("/api/m1/rooms")
      .set("Authorization", `Bearer ${STUDENT}`)
      .expect(200);
    expect(listed.body.data.map((r: { code: string }) => r.code)).toContain(detail.room.code);

    const taken = await send("post", "", { ...room(), code: detail.room.code }).expect(409);
    expect(taken.body.error.details.rule).toBe(AdminRule.ROOM_CODE_TAKEN);
    await send("post", "", room({ openFrom: "22:00", openTo: "08:00" })).expect(400);
  });

  it("edits a room, refusing stale versions and a plan too small, and cancels bookings outside new hours", async () => {
    const { room: created } = await createRoom();
    const far = await prisma.seat.create({
      data: { roomId: created.id, code: "S1", x: 16, y: 2 },
    });
    const late = await booking(far.id, created.id, "adm-s1", shanghaiAt(1, 20), shanghaiAt(1, 22));
    const noon = await booking(far.id, created.id, "adm-s2", shanghaiAt(1, 12), shanghaiAt(1, 14));
    const { id, version, isActive, seatCount, outletCount, screenIssuedAt, ...fields } = created;

    const renamed = await send("put", `/${id}`, { ...fields, name: "改名了", version }).expect(200);
    expect(renamed.body.data.detail.room).toMatchObject({ name: "改名了", version: version + 1 });

    const stale = await send("put", `/${id}`, { ...fields, name: "又改", version }).expect(409);
    expect(stale.body.error.details.rule).toBe(AdminRule.STALE);

    const small = await send("put", `/${id}`, { ...fields, width: 10, version: version + 1 });
    expect(small.status).toBe(400);
    expect(small.body.error.details).toMatchObject({
      rule: AdminRule.OUT_OF_BOUNDS,
      codes: ["S1"],
    });

    const impact = await request(app.getHttpServer())
      .get(`/api/m1/admin/rooms/${id}/hours-impact?openFrom=07:00&openTo=21:00`)
      .set("Authorization", `Bearer ${MANAGER}`)
      .expect(200);
    expect(impact.body.data).toEqual({ cancels: 1 });

    const shorter = await send("put", `/${id}`, {
      ...fields,
      openTo: "21:00",
      version: version + 1,
    }).expect(200);
    expect(shorter.body.data).toMatchObject({ cancelled: 1 });
    const dropped = await prisma.reservation.findUniqueOrThrow({
      where: { id: late.id },
      include: { notices: true, violation: true },
    });
    expect(dropped).toMatchObject({
      status: "CANCELLED",
      cancelReason: "hours-changed",
      violation: null,
    });
    expect(dropped.notices.map((n) => n.kind)).toEqual([
      NotificationTemplate.SEAT_CANCELLED_HOURS_CHANGED,
    ]);
    const kept = await prisma.reservation.findUniqueOrThrow({ where: { id: noon.id } });
    expect(kept.status).toBe("BOOKED");

    // Saving the same hours again, with another field changed, cancels nothing more.
    const renamedAgain = await send("put", `/${id}`, {
      ...fields,
      name: "再改名",
      openTo: "21:00",
      version: version + 2,
    }).expect(200);
    expect(renamedAgain.body.data).toMatchObject({ cancelled: 0 });
  });

  it("retires a room: cancels its bookings, the one under way too, with a notice and no violation, and restores it", async () => {
    const { room: created } = await createRoom();
    const [a, b] = await Promise.all([
      prisma.seat.create({ data: { roomId: created.id, code: "01", x: 2, y: 2 } }),
      prisma.seat.create({ data: { roomId: created.id, code: "02", x: 4, y: 2 } }),
      prisma.seat.create({ data: { roomId: created.id, code: "03", x: 6, y: 2, isActive: false } }),
    ]);
    if (!a || !b) throw new Error("seats not created");
    const ahead = await booking(a.id, created.id, "adm-s1", shanghaiAt(1, 9), shanghaiAt(1, 11));
    const now = Date.now();
    const underWay = await booking(
      b.id,
      created.id,
      "adm-s2",
      new Date(now - 30 * MINUTE),
      new Date(now + 90 * MINUTE),
      true,
    );

    const before = await request(app.getHttpServer())
      .get(`/api/m1/admin/rooms/${created.id}`)
      .set("Authorization", `Bearer ${ADMIN}`)
      .expect(200);
    expect(before.body.data.booked).toBe(2);
    expect(before.body.data.seats).toHaveLength(3);
    expect(before.body.data.seats.find((s: { id: string }) => s.id === a.id)).toMatchObject({
      hasHistory: true,
      booked: 1,
    });
    expect(before.body.data.room.seatCount).toBe(2);

    const retired = await send("post", `/${created.id}/retire`, { version: 1 }).expect(200);
    expect(retired.body.data).toMatchObject({ cancelled: 2, detail: { booked: 0 } });
    expect(retired.body.data.detail.room).toMatchObject({ isActive: false, version: 2 });

    const cancelled = await prisma.reservation.findUniqueOrThrow({
      where: { id: ahead.id },
      include: { notices: true, violation: true },
    });
    expect(cancelled).toMatchObject({
      status: "CANCELLED",
      cancelReason: "retired",
      violation: null,
    });
    expect(cancelled.notices.map((n) => n.kind)).toEqual([
      NotificationTemplate.SEAT_CANCELLED_RETIRED,
    ]);
    expect(await prisma.seatStatus.count({ where: { refId: ahead.id } })).toBe(0);
    const stopped = await prisma.reservation.findUniqueOrThrow({
      where: { id: underWay.id },
      include: { notices: true, violation: true },
    });
    expect(stopped).toMatchObject({
      status: "CANCELLED",
      cancelReason: "retired",
      violation: null,
    });
    expect(stopped.notices.map((n) => n.kind)).toEqual([
      NotificationTemplate.SEAT_CANCELLED_RETIRED,
    ]);

    const server = app.getHttpServer();
    await request(server)
      .get(`/api/m1/rooms/${created.id}/seats`)
      .set("Authorization", `Bearer ${STUDENT}`)
      .expect(404);
    await request(server)
      .post("/api/m1/reservations")
      .set("Authorization", `Bearer ${STUDENT}`)
      .send({
        seatId: a.id,
        from: shanghaiAt(1, 14).toISOString(),
        to: shanghaiAt(1, 16).toISOString(),
      })
      .expect(404);

    await send("post", `/${created.id}/restore`, { version: 2 }).expect(200);
    await request(server)
      .get(`/api/m1/rooms/${created.id}/seats`)
      .set("Authorization", `Bearer ${STUDENT}`)
      .expect(200);
  });

  it("never leaves a booking in a room retired while it was being made", async () => {
    const { room: created } = await createRoom();
    const seat = await prisma.seat.create({ data: { roomId: created.id, code: "01", x: 2, y: 2 } });
    const server = app.getHttpServer();
    let version = 1;
    for (let round = 0; round < 20; round++) {
      const [booked, retired] = await Promise.all([
        request(server)
          .post("/api/m1/reservations")
          .set("Authorization", `Bearer ${STUDENT}`)
          .send({
            seatId: seat.id,
            from: shanghaiAt(1, 10).toISOString(),
            to: shanghaiAt(1, 12).toISOString(),
          }),
        send("post", `/${created.id}/retire`, { version }),
      ]);
      expect(retired.status).toBe(200);
      expect([201, 404]).toContain(booked.status);
      const left = await prisma.reservation.count({
        where: { roomId: created.id, status: "BOOKED" },
      });
      expect(left).toBe(0);
      await send("post", `/${created.id}/restore`, { version: version + 1 }).expect(200);
      version += 2;
    }
  });

  it("answers 404 for a room that does not exist", async () => {
    const server = app.getHttpServer();
    await request(server)
      .get("/api/m1/admin/rooms/nope")
      .set("Authorization", `Bearer ${MANAGER}`)
      .expect(404);
    await send("post", "/nope/retire", { version: 1 }).expect(404);
  });
});
