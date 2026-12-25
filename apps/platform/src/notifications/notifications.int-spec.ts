import {
  type JwtPayload,
  type NotificationRequest,
  NotificationTemplate,
  Role,
} from "@campus/contracts";
import type { INestApplication } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createAppModule } from "../app.module";
import { PrismaService } from "../prisma/prisma.service";

const options = { jwtSecret: "int-secret-0123456789", internalToken: "int-token", expiresIn: "1h" };
const jwt = new JwtService({ secret: options.jwtSecret });
const tokenFor = (id: string) =>
  jwt.sign({
    sub: id,
    username: id,
    displayName: id,
    roles: [Role.STUDENT],
    departmentId: null,
  } satisfies JwtPayload);

let app: INestApplication;
let prisma: PrismaService;
let workerId: string;
let reporterId: string;

type RepairRequest = Extract<NotificationRequest, { data: { ticketId: string } }>;

const notification = (overrides: Partial<RepairRequest> = {}): RepairRequest => ({
  eventKey: "m3:ticket-1:SLA_ESCALATED",
  template: NotificationTemplate.REPAIR_SLA_ESCALATED,
  recipientIds: [workerId, reporterId],
  data: { ticketId: "ticket-1" },
  ...overrides,
});

function send(body: NotificationRequest, internalToken: string | null = options.internalToken) {
  const req = request(app.getHttpServer()).post("/api/platform/notifications/internal/send");
  if (internalToken !== null) req.set("x-internal-token", internalToken);
  return req.send(body);
}

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [createAppModule(options)],
  }).compile();
  app = moduleRef.createNestApplication();
  app.setGlobalPrefix("api/platform");
  await app.init();
  prisma = app.get(PrismaService);
  const worker = await prisma.user.create({
    data: { username: "notify-worker", displayName: "Worker", passwordHash: "hash" },
  });
  const reporter = await prisma.user.create({
    data: { username: "notify-reporter", displayName: "Reporter", passwordHash: "hash" },
  });
  workerId = worker.id;
  reporterId = reporter.id;
});

beforeEach(async () => {
  await prisma.notification.deleteMany();
});

afterAll(async () => {
  await app.close();
});

describe("POST /api/platform/notifications/internal/send", () => {
  it("requires the internal token and validates the request", async () => {
    await send(notification(), null).expect(401);
    await send(notification(), "wrong-token").expect(401);
    await request(app.getHttpServer())
      .post("/api/platform/notifications/internal/send")
      .set("authorization", `Bearer ${tokenFor(workerId)}`)
      .send(notification())
      .expect(401);
    const invalid = await send(notification({ template: "unknown" as RepairRequest["template"] }));
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe("VALIDATION_FAILED");
  });

  it("creates one message per recipient and returns zero for a replay", async () => {
    const first = await send(notification()).expect(200);
    expect(first.body.data).toEqual({ created: 2 });
    const replay = await send(notification()).expect(200);
    expect(replay.body.data).toEqual({ created: 0 });
    const rows = await prisma.notification.findMany({ orderBy: { recipientId: "asc" } });
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.recipientId).sort()).toEqual([workerId, reporterId].sort());
    expect(rows.every((row) => row.title === "报修工单已超时升级")).toBe(true);
    expect(rows.every((row) => row.body.includes("ticket-1"))).toBe(true);
    expect(rows.every((row) => row.readAt === null)).toBe(true);
  });

  it("delivers an M1 seat notice with the server's copy and refuses ticket data for it", async () => {
    const seat = {
      eventKey: "m1:reservation-1:no_show",
      template: NotificationTemplate.SEAT_NO_SHOW,
      recipientIds: [reporterId],
      data: { roomName: "图书馆三楼自习室", seatCode: "A-05", startLabel: "12月23日 14:00" },
    } satisfies NotificationRequest;

    expect((await send(seat).expect(200)).body.data).toEqual({ created: 1 });
    const row = await prisma.notification.findFirstOrThrow({ where: { eventKey: seat.eventKey } });
    expect(row).toMatchObject({ recipientId: reporterId, template: "seat.no_show" });
    expect(row.title).toBe("预约已自动取消");
    expect(row.body).toContain("图书馆三楼自习室 A-05 号座（12月23日 14:00 开始）");
    const mixed = { ...seat, eventKey: "m1:reservation-2:no_show", data: { ticketId: "t-1" } };
    expect((await send(mixed as unknown as NotificationRequest)).status).toBe(400);
  });

  it("keeps one row per recipient under concurrent duplicate delivery", async () => {
    const responses = await Promise.all(Array.from({ length: 6 }, () => send(notification())));
    expect(responses.map((response) => response.status)).toEqual([200, 200, 200, 200, 200, 200]);
    const created = responses.reduce((sum, response) => sum + response.body.data.created, 0);
    expect(created).toBe(2);
    expect(await prisma.notification.count()).toBe(2);
  });
});

describe("recipient inbox", () => {
  beforeEach(async () => {
    await prisma.notification.createMany({
      data: [
        {
          id: "older",
          recipientId: workerId,
          template: NotificationTemplate.REPAIR_SLA_ESCALATED,
          eventKey: "event-older",
          title: "较旧消息",
          body: "旧",
          createdAt: new Date("2026-12-20T09:00:00.000Z"),
        },
        {
          id: "newer",
          recipientId: workerId,
          template: NotificationTemplate.REPAIR_SLA_REWORK_REMINDER,
          eventKey: "event-newer",
          title: "较新消息",
          body: "新",
          createdAt: new Date("2026-12-20T10:00:00.000Z"),
        },
        {
          id: "someone-else",
          recipientId: reporterId,
          template: NotificationTemplate.REPAIR_SLA_ESCALATED,
          eventKey: "event-other",
          title: "别人的消息",
          body: "私密",
          createdAt: new Date("2026-12-20T10:30:00.000Z"),
        },
      ],
    });
  });

  it("lists only the caller's messages newest first with the unread count", async () => {
    const res = await request(app.getHttpServer())
      .get("/api/platform/notifications")
      .set("authorization", `Bearer ${tokenFor(workerId)}`)
      .expect(200);
    expect(res.body.data.items.map((item: { id: string }) => item.id)).toEqual(["newer", "older"]);
    expect(res.body.data.unreadCount).toBe(2);
    expect(res.body.data.items.some((item: { id: string }) => item.id === "someone-else")).toBe(
      false,
    );
  });

  it("requires a user token rather than an internal service token", async () => {
    await request(app.getHttpServer()).get("/api/platform/notifications").expect(401);
    await request(app.getHttpServer())
      .get("/api/platform/notifications")
      .set("x-internal-token", options.internalToken)
      .expect(401);
  });

  it("marks only the caller's message read once and does not expose another inbox", async () => {
    const workerToken = tokenFor(workerId);
    await request(app.getHttpServer())
      .post("/api/platform/notifications/someone-else/read")
      .set("authorization", `Bearer ${workerToken}`)
      .expect(404);
    await request(app.getHttpServer())
      .post("/api/platform/notifications/missing/read")
      .set("authorization", `Bearer ${workerToken}`)
      .expect(404);
    const first = await request(app.getHttpServer())
      .post("/api/platform/notifications/older/read")
      .set("authorization", `Bearer ${workerToken}`)
      .expect(200);
    expect(typeof first.body.data.readAt).toBe("string");
    const firstReadAt = first.body.data.readAt;
    await new Promise((resolve) => setTimeout(resolve, 10));
    const repeated = await request(app.getHttpServer())
      .post("/api/platform/notifications/older/read")
      .set("authorization", `Bearer ${workerToken}`)
      .expect(200);
    expect(repeated.body.data.readAt).toBe(firstReadAt);
    const inbox = await request(app.getHttpServer())
      .get("/api/platform/notifications")
      .set("authorization", `Bearer ${workerToken}`)
      .expect(200);
    expect(inbox.body.data.unreadCount).toBe(1);
    const other = await prisma.notification.findUniqueOrThrow({ where: { id: "someone-else" } });
    expect(other.readAt).toBeNull();
  });
});
