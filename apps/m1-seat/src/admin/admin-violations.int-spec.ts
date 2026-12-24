import { type AdminViolation, type JwtPayload, Permission, Role } from "@campus/contracts";
import type { INestApplication } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { StaticPermissions } from "../../test/permissions";
import { createAppModule } from "../app.module";
import { PERMISSIONS } from "../permissions/permission-client";
import { PrismaService } from "../prisma/prisma.service";

const options = { jwtSecret: "int-secret-0123456789", internalToken: "int-token", expiresIn: "1h" };
const jwt = new JwtService({ secret: options.jwtSecret });
const token = (sub: string, displayName: string, roles: Role[]) =>
  jwt.sign({ sub, username: sub, displayName, roles, departmentId: null } satisfies JwtPayload);

const MANAGER = token("vio-manager", "李老师", [Role.ROOM_MANAGER]);
const ZHANG = token("vio-zhang", "张同学", [Role.STUDENT]);
const PREFIX = "VIO-";
const permissions = new StaticPermissions({
  "vio-manager": [Permission.M1_ROOM_MANAGE, Permission.M1_VIOLATION_VOID],
});
const HOUR = 3_600_000;

/** The Shanghai calendar day `days` days from now, and `hour`:00 on it. */
function shanghai(days: number, hour = 0): { day: string; at: Date } {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(
    new Date(Date.now() + days * 24 * HOUR),
  );
  return { day, at: new Date(`${day}T${String(hour).padStart(2, "0")}:00:00+08:00`) };
}
const EARLIER = shanghai(-4, 10);
const LATER = shanghai(-3, 10);

let app: INestApplication;
let prisma: PrismaService;
let roomA: string;
let roomB: string;
let seatA: string;
let seatB: string;

/** A no-show as the reminder scan records it, for a reservation that started at `from`. */
async function noShow(
  seatId: string,
  roomId: string,
  user: { id: string; username: string | null; name: string | null },
  from: Date,
) {
  const reservation = await prisma.reservation.create({
    data: {
      seatId,
      roomId,
      userId: user.id,
      username: user.username,
      userDisplayName: user.name,
      from,
      to: new Date(from.getTime() + 2 * HOUR),
      status: "CANCELLED",
      cancelReason: "no-show",
      createdAt: new Date(from.getTime() - 24 * HOUR),
    },
  });
  return prisma.violation.create({
    data: {
      userId: user.id,
      reservationId: reservation.id,
      occurredAt: new Date(from.getTime() + 15 * 60_000),
    },
  });
}

const server = () => app.getHttpServer();
const list = (query: string, as = MANAGER) =>
  request(server()).get(`/api/m1/admin/violations${query}`).set("Authorization", `Bearer ${as}`);
const voidThem = (body: object, as = MANAGER) =>
  request(server())
    .post("/api/m1/admin/violations/void")
    .set("Authorization", `Bearer ${as}`)
    .send(body);
const codes = (rows: AdminViolation[]) => rows.map((r) => `${r.roomName}/${r.student.username}`);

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
  const make = (code: string, name: string) =>
    prisma.room.create({
      data: {
        code,
        name,
        building: "测试楼",
        floor: 1,
        openFrom: "07:00",
        openTo: "22:30",
        seats: { create: [{ code: "01", x: 2, y: 2 }] },
      },
      include: { seats: true },
    });
  const a = await make(`${PREFIX}A`, "甲室");
  const b = await make(`${PREFIX}B`, "乙室");
  roomA = a.id;
  roomB = b.id;
  seatA = a.seats[0]?.id ?? "";
  seatB = b.seats[0]?.id ?? "";
  const zhang = { id: "vio-zhang", username: "vio-zhang", name: "张同学" };
  const wang = { id: "vio-wang", username: "vio-wang", name: "王同学" };
  await noShow(seatA, roomA, zhang, EARLIER.at);
  await noShow(seatA, roomA, wang, new Date(EARLIER.at.getTime() + 4 * HOUR));
  await noShow(seatB, roomB, zhang, LATER.at);
  await noShow(seatB, roomB, { id: "vio-old", username: null, name: null }, EARLIER.at);
});

afterAll(async () => {
  await prisma.room.deleteMany({ where: { code: { startsWith: PREFIX } } });
  await app.close();
});

describe("voiding violations (REQ-M1-06 item 11)", () => {
  it("keeps students out", async () => {
    await list("", ZHANG).expect(403);
    await voidThem({ ids: ["x"], reason: "屏幕坏了" }, ZHANG).expect(403);
  });

  it("finds violations by room, by the local day the booking started and by student", async () => {
    const byRoom = await list(`?roomId=${roomA}`).expect(200);
    expect(codes(byRoom.body.data)).toEqual(["甲室/vio-wang", "甲室/vio-zhang"]);

    const byDay = await list(`?roomId=${roomB}&day=${EARLIER.day}`).expect(200);
    expect(byDay.body.data).toHaveLength(1);
    expect(byDay.body.data[0].student).toEqual({
      id: "vio-old",
      username: null,
      displayName: null,
    });

    const byName = await list(`?student=${encodeURIComponent("张")}`).expect(200);
    expect(codes(byName.body.data)).toEqual(["乙室/vio-zhang", "甲室/vio-zhang"]);
    await list("?day=20-12-2026").expect(400);
  });

  it("voids the chosen ones once, with who and why, and the student stops counting them", async () => {
    const summary = () =>
      request(server()).get("/api/m1/violations/me").set("Authorization", `Bearer ${ZHANG}`);
    expect((await summary().expect(200)).body.data.count).toBe(2);
    const rows: AdminViolation[] = (await list(`?roomId=${roomA}&day=${EARLIER.day}`)).body.data;
    const ids = rows.map((r) => r.id);

    await voidThem({ ids, reason: " " }).expect(400);
    await voidThem({ ids: [ids[0], ids[0]], reason: "屏幕坏了" }).expect(400);
    const done = await voidThem({ ids, reason: "签到屏幕坏了" }).expect(200);
    expect(done.body.data).toEqual({ voided: 2 });
    const again = await voidThem({ ids, reason: "再来一次" }).expect(200);
    expect(again.body.data).toEqual({ voided: 0 });

    const after: AdminViolation[] = (await list(`?roomId=${roomA}`)).body.data;
    for (const row of after) {
      expect(row.voided).toMatchObject({ byName: "李老师", reason: "签到屏幕坏了" });
    }
    expect((await summary().expect(200)).body.data.count).toBe(1);
  });

  it("records the booker's name and shows the student which no-show was voided", async () => {
    const booked = await request(server())
      .post("/api/m1/reservations")
      .set("Authorization", `Bearer ${ZHANG}`)
      .send({
        seatId: seatA,
        from: shanghai(1, 10).at.toISOString(),
        to: shanghai(1, 11).at.toISOString(),
      })
      .expect(201);
    const row = await prisma.reservation.findUniqueOrThrow({ where: { id: booked.body.data.id } });
    expect(row).toMatchObject({ username: "vio-zhang", userDisplayName: "张同学" });

    const mine = await request(server())
      .get("/api/m1/reservations/me")
      .set("Authorization", `Bearer ${ZHANG}`)
      .expect(200);
    const flags = mine.body.data
      .filter((r: { cancelReason: string | null }) => r.cancelReason === "no-show")
      .map((r: { roomName: string; violationVoided?: boolean }) => [r.roomName, r.violationVoided]);
    expect(flags).toEqual([
      ["乙室", false],
      ["甲室", true],
    ]);
  });
});
