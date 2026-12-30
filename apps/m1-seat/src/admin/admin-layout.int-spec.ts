import { PERMISSIONS, StaticPermissions } from "@campus/auth";
import {
  type AdminRoomDetail,
  AdminRule,
  defaultPermissionsOf,
  INTERNAL_TOKEN_HEADER,
  type JwtPayload,
  NotificationTemplate,
  Role,
  SCREEN_KEY_HEADER,
} from "@campus/contracts";
import type { INestApplication } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAppModule } from "../app.module";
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

const MANAGER = token("lay-manager", [Role.ROOM_MANAGER]);
const STUDENT = token("lay-student", [Role.STUDENT]);
const PREFIX = "LAY-";
const permissions = new StaticPermissions(
  { "lay-manager": defaultPermissionsOf(Role.ROOM_MANAGER) },
  defaultPermissionsOf(Role.STUDENT),
);
const DAY = 24 * 3_600_000;

let app: INestApplication;
let prisma: PrismaService;
let counter = 0;

/** An instant `days` days from now at `hour`:00 Shanghai time. */
function shanghaiAt(days: number, hour: number): Date {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(
    new Date(Date.now() + days * DAY),
  );
  return new Date(`${day}T${String(hour).padStart(2, "0")}:00:00+08:00`);
}

const admin = (method: "get" | "put" | "post", path: string, as = MANAGER) =>
  request(app.getHttpServer())
    [method](`/api/m1/admin/rooms${path}`)
    .set("Authorization", `Bearer ${as}`);

async function newRoom(): Promise<AdminRoomDetail> {
  const res = await admin("post", "")
    .send({
      code: `${PREFIX}${++counter}`,
      name: "平面图测试",
      building: "测试楼",
      floor: 1,
      openFrom: "07:00",
      openTo: "22:30",
      departmentId: null,
      width: 12,
      height: 8,
    })
    .expect(201);
  return res.body.data.detail;
}

/** Saves a plan and returns the room as it now is. */
function save(detail: AdminRoomDetail, seats: object[], outlets: object[] = []) {
  return admin("put", `/${detail.room.id}/layout`).send({
    version: detail.room.version,
    seats,
    outlets,
  });
}

const seatsOf = (detail: AdminRoomDetail) =>
  Object.fromEntries(detail.seats.map((s) => [s.code, s]));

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

describe("floor-plan saves (TASK-014, REQ-M1-10)", () => {
  it("saves a whole plan that students see at once, power included", async () => {
    const room = await newRoom();
    const saved = await save(
      room,
      [
        { code: "01", x: 2, y: 2, isActive: true },
        { code: "02", x: 6, y: 2, isActive: true },
        { code: "03", x: 10, y: 6, isActive: true },
      ],
      [{ code: "W1", kind: "FIXED", x: 0, y: 2, range: 2 }],
    ).expect(200);
    expect(saved.body.data.detail.room).toMatchObject({ seatCount: 3, outletCount: 1, version: 2 });

    const seen = await request(app.getHttpServer())
      .get(`/api/m1/rooms/${room.room.id}/seats`)
      .set("Authorization", `Bearer ${STUDENT}`)
      .expect(200);
    const power = Object.fromEntries(
      seen.body.data.seats.map((s: { code: string; hasPowerOutlet: boolean }) => [
        s.code,
        s.hasPowerOutlet,
      ]),
    );
    expect(power).toEqual({ "01": true, "02": false, "03": false });
  });

  it("swaps two seat codes in one save", async () => {
    const room = await newRoom();
    const first = await save(room, [
      { code: "01", x: 2, y: 2, isActive: true },
      { code: "02", x: 4, y: 2, isActive: true },
    ]).expect(200);
    const detail: AdminRoomDetail = first.body.data.detail;
    const { "01": one, "02": two } = seatsOf(detail);
    if (!one || !two) throw new Error("seats missing");
    const swapped = await save(detail, [
      { id: one.id, code: "02", x: 2, y: 2, isActive: true },
      { id: two.id, code: "01", x: 4, y: 2, isActive: true },
    ]).expect(200);
    const after = seatsOf(swapped.body.data.detail);
    expect(after["02"]?.id).toBe(one.id);
    expect(after["01"]?.id).toBe(two.id);
  });

  it("refuses plans that break a rule, a reserved seat left out and a stale version", async () => {
    const room = await newRoom();
    const close = await save(room, [
      { code: "01", x: 2, y: 2, isActive: true },
      { code: "02", x: 3, y: 3, isActive: true },
    ]).expect(400);
    expect(close.body.error.details).toMatchObject({
      rule: AdminRule.SEATS_TOO_CLOSE,
      codes: ["01", "02"],
    });

    const first = await save(room, [{ code: "01", x: 2, y: 2, isActive: true }]).expect(200);
    const detail: AdminRoomDetail = first.body.data.detail;
    const seat = detail.seats[0];
    if (!seat) throw new Error("seat missing");
    await prisma.reservation.create({
      data: {
        seatId: seat.id,
        roomId: room.room.id,
        userId: "lay-s1",
        from: new Date(Date.now() - 3 * DAY),
        to: new Date(Date.now() - 3 * DAY + 3_600_000),
        status: "CANCELLED",
        cancelReason: "user",
      },
    });
    const dropped = await save(detail, []).expect(400);
    expect(dropped.body.error.details).toMatchObject({
      rule: AdminRule.SEAT_HAS_HISTORY,
      codes: ["01"],
    });
    const stale = await save(room, []).expect(409);
    expect(stale.body.error.details.rule).toBe(AdminRule.STALE);
  });

  it("retires a seat with its bookings ahead cancelled and noticed, and removes an unused one", async () => {
    const room = await newRoom();
    const first = await save(room, [
      { code: "01", x: 2, y: 2, isActive: true },
      { code: "02", x: 4, y: 2, isActive: true },
    ]).expect(200);
    const detail: AdminRoomDetail = first.body.data.detail;
    const { "01": used, "02": unused } = seatsOf(detail);
    if (!used || !unused) throw new Error("seats missing");
    const booked = await request(app.getHttpServer())
      .post("/api/m1/reservations")
      .set("Authorization", `Bearer ${STUDENT}`)
      .send({
        seatId: used.id,
        from: shanghaiAt(1, 9).toISOString(),
        to: shanghaiAt(1, 11).toISOString(),
      })
      .expect(201);

    const fresh = await admin("get", `/${room.room.id}`).expect(200);
    const retired = await save(fresh.body.data, [
      { id: used.id, code: "01", x: 2, y: 2, isActive: false },
    ]).expect(200);
    expect(retired.body.data).toMatchObject({ cancelled: 1 });
    expect(retired.body.data.detail.seats).toEqual([
      expect.objectContaining({ id: used.id, isActive: false, hasHistory: true, booked: 0 }),
    ]);
    expect(await prisma.seat.count({ where: { id: unused.id } })).toBe(0);
    const cancelled = await prisma.reservation.findUniqueOrThrow({
      where: { id: booked.body.data.id },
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
  });

  it("holds seats added while the room is under repair, and frees them with the rest", async () => {
    const room = await newRoom();
    const first = await save(room, [{ code: "01", x: 2, y: 2, isActive: true }]).expect(200);
    const internal = (path: string, body: object) =>
      request(app.getHttpServer())
        .post(`/api/m1/seat-status/${path}`)
        .set(INTERNAL_TOKEN_HEADER, options.internalToken)
        .send(body);
    const repair = { roomId: room.room.id, source: "M3_REPAIR", refId: `lay-ticket-${counter}` };
    await internal("block", {
      ...repair,
      from: new Date(Date.now() - 3_600_000).toISOString(),
      to: "2099-12-31T00:00:00.000Z",
    }).expect(200);

    const grown = await save(first.body.data.detail, [
      ...first.body.data.detail.seats.map((s: { id: string; code: string }) => ({
        id: s.id,
        code: s.code,
        x: 2,
        y: 2,
        isActive: true,
      })),
      { code: "02", x: 6, y: 2, isActive: true },
    ]).expect(200);
    const added = seatsOf(grown.body.data.detail)["02"];
    if (!added) throw new Error("seat 02 missing");
    const held = await prisma.seatStatus.findMany({ where: { seatId: added.id } });
    expect(held).toEqual([
      expect.objectContaining({ kind: "BLOCKED", source: "M3_REPAIR", refId: repair.refId }),
    ]);

    await internal("release", repair).expect(200);
    const after = await prisma.seatStatus.count({
      where: { seatId: added.id, to: { gt: new Date() } },
    });
    expect(after).toBe(0);
  });

  it("issues a screen link that opens the screen, and a new link revokes the old one", async () => {
    const room = await newRoom();
    const screenWith = (key: string) =>
      request(app.getHttpServer())
        .get(`/api/m1/screens/${room.room.id}`)
        .set(SCREEN_KEY_HEADER, key);
    const keyOf = (path: string) => path.split("#key=")[1] ?? "";

    const first = await admin("post", `/${room.room.id}/screen`).expect(200);
    expect(first.headers["cache-control"]).toBe("no-store");
    expect(first.body.data.path).toMatch(new RegExp(`^/m1/screen/${room.room.id}#key=`));
    await screenWith(keyOf(first.body.data.path)).expect(200);

    const second = await admin("post", `/${room.room.id}/screen`).expect(200);
    await screenWith(keyOf(first.body.data.path)).expect(404);
    await screenWith(keyOf(second.body.data.path)).expect(200);
    const detail = await admin("get", `/${room.room.id}`).expect(200);
    expect(detail.body.data.room.screenIssuedAt).toBe(second.body.data.issuedAt);

    await admin("post", `/${room.room.id}/screen`, STUDENT).expect(403);
  });
});
