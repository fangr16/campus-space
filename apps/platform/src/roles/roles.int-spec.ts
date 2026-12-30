import { type JwtPayload, Permission, Role, RoleRule } from "@campus/contracts";
import type { INestApplication } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Test } from "@nestjs/testing";
import { hashSync } from "bcryptjs";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAppModule } from "../app.module";
import { PrismaService } from "../prisma/prisma.service";

const options = { jwtSecret: "int-secret-0123456789", internalToken: "int-token", expiresIn: "1h" };
const jwt = new JwtService({ secret: options.jwtSecret });
const PREFIX = "rl-";
const PASSWORD = "Pass@2026";

let app: INestApplication;
let prisma: PrismaService;
let adminId: string;
let studentId: string;
/** Built-in roles this file had to create; removed again so other files find the schema as it was. */
let createdRoles: string[] = [];

/** A token that claims whatever we like; the guard must check the database, not this. */
const tokenFor = (sub: string, roles: string[]) =>
  jwt.sign({
    sub,
    username: sub,
    displayName: sub,
    roles,
    departmentId: null,
  } satisfies JwtPayload);

const server = () => app.getHttpServer();
const asAdmin = () => `Bearer ${tokenFor(adminId, [Role.ADMIN])}`;
const permissionsOf = async (id: string) =>
  (
    await request(server())
      .get(`/api/platform/users/internal/${id}/permissions`)
      .set("x-internal-token", options.internalToken)
      .expect(200)
  ).body.data.permissions as string[];

async function user(username: string, roleCodes: string[], isActive = true) {
  const roles = await prisma.role.findMany({ where: { code: { in: roleCodes } } });
  return prisma.user.create({
    data: {
      username: `${PREFIX}${username}`,
      displayName: `测试${username}`,
      passwordHash: hashSync(PASSWORD, 4),
      isActive,
      roles: { create: roles.map((r) => ({ roleId: r.id })) },
    },
  });
}

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [createAppModule(options)],
  }).compile();
  app = moduleRef.createNestApplication();
  app.setGlobalPrefix("api/platform");
  await app.init();
  prisma = app.get(PrismaService);
  await prisma.user.deleteMany({ where: { username: { startsWith: PREFIX } } });
  await prisma.role.deleteMany({ where: { code: { startsWith: "rl_" } } });
  for (const code of [Role.ADMIN, Role.STUDENT, Role.ROOM_MANAGER]) {
    if (await prisma.role.findUnique({ where: { code } })) continue;
    await prisma.role.create({ data: { code, name: code } });
    createdRoles = [...createdRoles, code];
  }
  adminId = (await user("admin", [Role.ADMIN])).id;
  studentId = (await user("student", [Role.STUDENT])).id;
});

afterAll(async () => {
  // The change log is only ever added to by the service; this file removes what it wrote.
  await prisma.permissionAudit.deleteMany({
    where: { OR: [{ target: { startsWith: "rl_" } }, { target: { startsWith: PREFIX } }] },
  });
  await prisma.user.deleteMany({ where: { username: { startsWith: PREFIX } } });
  await prisma.role.deleteMany({ where: { code: { startsWith: "rl_" } } });
  await prisma.role.deleteMany({ where: { code: { in: createdRoles } } });
  await app.close();
});

describe("role management (REQ-M1-01, TASK-040)", () => {
  it("lets only active administrators in, by the database and not by the token", async () => {
    const forged = `Bearer ${tokenFor(studentId, [Role.ADMIN])}`;
    await request(server()).get("/api/platform/roles").set("Authorization", forged).expect(403);
    await request(server())
      .get("/api/platform/users?q=rl")
      .set("Authorization", forged)
      .expect(403);
    await request(server()).get("/api/platform/roles").set("Authorization", asAdmin()).expect(200);
  });

  it("creates a role whose holder may do its things at once, and loses them at once", async () => {
    const created = await request(server())
      .post("/api/platform/roles")
      .set("Authorization", asAdmin())
      .send({
        code: "rl_librarian",
        name: "图书馆管理员",
        description: null,
        permissions: [Permission.M1_ROOM_MANAGE],
      })
      .expect(201);
    expect(created.body.data).toMatchObject({ builtIn: false, userCount: 0 });
    const holder = await user("librarian", [Role.STUDENT]);
    expect(await permissionsOf(holder.id)).toEqual([]);

    await request(server())
      .put(`/api/platform/users/${holder.id}/roles`)
      .set("Authorization", asAdmin())
      .send({ roles: [Role.STUDENT, "rl_librarian"] })
      .expect(200);
    expect(await permissionsOf(holder.id)).toEqual([Permission.M1_ROOM_MANAGE]);

    await request(server())
      .put("/api/platform/roles/rl_librarian")
      .set("Authorization", asAdmin())
      .send({
        name: "馆员",
        description: "图书馆的老师",
        permissions: [Permission.M1_ROOM_MANAGE, Permission.M1_VIOLATION_VOID],
        inherits: [],
        conflictsWith: [],
      })
      .expect(200);
    expect(await permissionsOf(holder.id)).toEqual([
      Permission.M1_ROOM_MANAGE,
      Permission.M1_VIOLATION_VOID,
    ]);

    const gone = await request(server())
      .delete("/api/platform/roles/rl_librarian")
      .set("Authorization", asAdmin())
      .expect(200);
    expect(gone.body.data).toEqual({ removedFrom: 1 });
    expect(await permissionsOf(holder.id)).toEqual([]);
    const after = await prisma.userRole.count({ where: { userId: holder.id } });
    expect(after).toBe(1);
  });

  it("grants any module's permission to a created role, never role management (REQ-X-07)", async () => {
    await request(server())
      .post("/api/platform/roles")
      .set("Authorization", asAdmin())
      .send({
        code: "rl_dorm",
        name: "宿管审批员",
        description: null,
        permissions: [Permission.M2_BOOKING_APPROVE, Permission.M3_TICKET_DISPATCH],
      })
      .expect(201);
    const holder = await user("dorm", ["rl_dorm"]);
    const mine = await request(server())
      .get("/api/platform/me/permissions")
      .set("Authorization", `Bearer ${tokenFor(holder.id, ["rl_dorm"])}`)
      .expect(200);
    expect(mine.body.data).toEqual({
      permissions: [Permission.M2_BOOKING_APPROVE, Permission.M3_TICKET_DISPATCH],
    });
    await request(server())
      .put("/api/platform/roles/rl_dorm")
      .set("Authorization", asAdmin())
      .send({
        name: "宿管",
        description: null,
        permissions: [Permission.ROLE_MANAGE],
        inherits: [],
        conflictsWith: [],
      })
      .expect(400);
    // The holder may not manage roles either: that permission belongs to administrators only.
    await request(server())
      .get("/api/platform/roles")
      .set("Authorization", `Bearer ${tokenFor(holder.id, ["rl_dorm"])}`)
      .expect(403);
  });

  it("keeps built-in roles named and in place, and the administrator role whole", async () => {
    const send = (method: "put" | "delete", code: string, body?: object) =>
      request(server())
        [method](`/api/platform/roles/${code}`)
        .set("Authorization", asAdmin())
        .send(body);
    const none = { inherits: [], conflictsWith: [] };
    const renamed = await send("put", Role.ROOM_MANAGER, {
      name: "改名",
      description: null,
      permissions: [],
      ...none,
    }).expect(400);
    expect(renamed.body.error.details.rule).toBe(RoleRule.BUILT_IN);
    const manager = await prisma.role.findUniqueOrThrow({ where: { code: Role.ROOM_MANAGER } });
    await send("put", Role.ROOM_MANAGER, {
      name: manager.name,
      description: manager.description,
      permissions: [Permission.M1_STATS_READ],
      ...none,
    }).expect(200);
    const deleted = await send("delete", Role.ROOM_MANAGER).expect(400);
    expect(deleted.body.error.details.rule).toBe(RoleRule.BUILT_IN);
    const admin = await send("put", Role.ADMIN, {
      name: Role.ADMIN,
      description: null,
      permissions: [],
      ...none,
    }).expect(400);
    expect(admin.body.error.details.rule).toBe(RoleRule.ADMIN_FIXED);
    expect(await permissionsOf(adminId)).toEqual(expect.arrayContaining(Object.values(Permission)));
  });

  it("refuses unknown roles, a taken code and taking the last administrator away", async () => {
    const unknown = await request(server())
      .put(`/api/platform/users/${studentId}/roles`)
      .set("Authorization", asAdmin())
      .send({ roles: ["rl_ghost"] })
      .expect(400);
    expect(unknown.body.error.details).toMatchObject({
      rule: RoleRule.UNKNOWN_ROLE,
      codes: ["rl_ghost"],
    });
    const taken = await request(server())
      .post("/api/platform/roles")
      .set("Authorization", asAdmin())
      .send({ code: Role.STUDENT, name: "学生", description: null, permissions: [] })
      .expect(409);
    expect(taken.body.error.details.rule).toBe(RoleRule.CODE_TAKEN);

    // Other administrators may exist in this schema; only the last one is protected.
    await prisma.userRole.deleteMany({
      where: { role: { code: Role.ADMIN }, userId: { not: adminId } },
    });
    const last = await request(server())
      .put(`/api/platform/users/${adminId}/roles`)
      .set("Authorization", asAdmin())
      .send({ roles: [Role.STUDENT] })
      .expect(409);
    expect(last.body.error.details.rule).toBe(RoleRule.LAST_ADMIN);
  });

  it("finds users by username or name and lets a user with no role, or a new one, sign in", async () => {
    const found = await request(server())
      .get(`/api/platform/users?q=${encodeURIComponent("测试stud")}`)
      .set("Authorization", asAdmin())
      .expect(200);
    expect(found.body.data.map((u: { id: string }) => u.id)).toEqual([studentId]);

    await prisma.role.create({ data: { code: "rl_helper", name: "助理" } });
    const helper = await user("helper", ["rl_helper"]);
    const nobody = await user("nobody", []);
    for (const [who, roles] of [
      [helper, ["rl_helper"]],
      [nobody, []],
    ] as const) {
      const res = await request(server())
        .post("/api/platform/auth/login")
        .send({ username: who.username, password: PASSWORD })
        .expect(200);
      expect(res.body.data.user.roles).toEqual(roles);
    }
  });

  it("answers the permission lookup to services only, and nothing for a disabled user", async () => {
    await request(server()).get(`/api/platform/users/internal/${adminId}/permissions`).expect(401);
    const disabled = await user("disabled", [Role.ADMIN], false);
    expect(await permissionsOf(disabled.id)).toEqual([]);
    expect(await permissionsOf("missing")).toEqual([]);
  });

  it("never lets two administrators who remove each other at once leave nobody in charge", async () => {
    const x = await user("admin-x", [Role.ADMIN]);
    const y = await user("admin-y", [Role.ADMIN]);
    const adminRole = await prisma.role.findUniqueOrThrow({ where: { code: Role.ADMIN } });
    const removeEachOther = () =>
      Promise.all([
        request(server())
          .put(`/api/platform/users/${y.id}/roles`)
          .set("Authorization", `Bearer ${tokenFor(x.id, [Role.ADMIN])}`)
          .send({ roles: [] }),
        request(server())
          .put(`/api/platform/users/${x.id}/roles`)
          .set("Authorization", `Bearer ${tokenFor(y.id, [Role.ADMIN])}`)
          .send({ roles: [] }),
      ]);
    try {
      // Only these two are administrators while the rounds run.
      await prisma.userRole.deleteMany({
        where: { roleId: adminRole.id, userId: { notIn: [x.id, y.id] } },
      });
      for (let round = 0; round < 10; round++) {
        const answers = await removeEachOther();
        expect(answers.filter((a) => a.status === 200)).toHaveLength(1);
        const left = await prisma.userRole.count({ where: { roleId: adminRole.id } });
        expect(left).toBe(1);
        await prisma.userRole.createMany({
          data: [x.id, y.id].map((userId) => ({ userId, roleId: adminRole.id })),
          skipDuplicates: true,
        });
      }
    } finally {
      await prisma.userRole.createMany({
        data: [{ userId: adminId, roleId: adminRole.id }],
        skipDuplicates: true,
      });
    }
  });
});

describe("role inheritance, conflicts and the change log (REQ-X-07, TASK-088)", () => {
  const createRole = (body: Record<string, unknown>) =>
    request(server()).post("/api/platform/roles").set("Authorization", asAdmin()).send(body);
  const updateRole = (code: string, body: Record<string, unknown>) =>
    request(server()).put(`/api/platform/roles/${code}`).set("Authorization", asAdmin()).send(body);
  const assign = (id: string, roles: string[]) =>
    request(server())
      .put(`/api/platform/users/${id}/roles`)
      .set("Authorization", asAdmin())
      .send({ roles });
  const roleOf = async (code: string) =>
    (
      (await request(server()).get("/api/platform/roles").set("Authorization", asAdmin())).body
        .data as { code: string; inherits: string[]; conflictsWith: string[] }[]
    ).find((r) => r.code === code);

  it("gives a role what the roles it inherits hold, however far down, and refuses circles", async () => {
    const base = { description: null, permissions: [], inherits: [], conflictsWith: [] };
    await createRole({
      ...base,
      code: "rl_base",
      name: "基础",
      permissions: [Permission.M1_VIOLATION_READ],
    }).expect(201);
    await createRole({
      ...base,
      code: "rl_mid",
      name: "中间",
      permissions: [Permission.M1_STATS_READ],
      inherits: ["rl_base"],
    }).expect(201);
    await createRole({ ...base, code: "rl_top", name: "上层", inherits: ["rl_mid"] }).expect(201);
    const holder = await user("top", ["rl_top"]);
    expect(await permissionsOf(holder.id)).toEqual([
      Permission.M1_STATS_READ,
      Permission.M1_VIOLATION_READ,
    ]);
    expect(await roleOf("rl_top")).toMatchObject({ inherits: ["rl_mid"], conflictsWith: [] });

    const circle = await updateRole("rl_base", { ...base, name: "基础", inherits: ["rl_top"] });
    expect(circle.status).toBe(409);
    expect(circle.body.error.details).toMatchObject({ rule: RoleRule.INHERIT_CYCLE });
    const admin = await createRole({ ...base, code: "rl_boss", name: "老板", inherits: ["admin"] });
    expect(admin.status).toBe(400);
    expect(admin.body.error.details.rule).toBe(RoleRule.INHERIT_ADMIN);
    const ghost = await createRole({
      ...base,
      code: "rl_ghost",
      name: "幽灵",
      inherits: ["rl_no"],
    });
    expect(ghost.body.error.details).toMatchObject({
      rule: RoleRule.UNKNOWN_ROLE,
      codes: ["rl_no"],
    });
    // A refused change leaves nothing behind.
    expect(await prisma.role.count({ where: { code: { in: ["rl_boss", "rl_ghost"] } } })).toBe(0);

    await updateRole("rl_mid", {
      ...base,
      name: "中间",
      permissions: [Permission.M1_STATS_READ],
    }).expect(200);
    expect(await permissionsOf(holder.id)).toEqual([Permission.M1_STATS_READ]);

    // A change that leaves out inheritance is refused, not read as "inherit nothing".
    await updateRole("rl_top", { name: "上层", description: null, permissions: [] }).expect(400);
    expect((await roleOf("rl_top"))?.inherits).toEqual(["rl_mid"]);
  });

  it("never lets one person hold two roles in conflict, directly or by inheritance", async () => {
    const base = { description: null, permissions: [], inherits: [], conflictsWith: [] };
    await createRole({ ...base, code: "rl_maker", name: "申请人" }).expect(201);
    await createRole({
      ...base,
      code: "rl_checker",
      name: "审批人",
      permissions: [Permission.M2_BOOKING_APPROVE],
      conflictsWith: ["rl_maker"],
    }).expect(201);
    // A conflict shows on both roles.
    expect((await roleOf("rl_maker"))?.conflictsWith).toEqual(["rl_checker"]);
    await createRole({ ...base, code: "rl_senior", name: "高级审批", inherits: ["rl_checker"] });

    const person = await user("maker", [Role.STUDENT]);
    for (const roles of [
      ["rl_maker", "rl_checker"],
      ["rl_maker", "rl_senior"],
    ]) {
      const refused = await assign(person.id, roles);
      expect(refused.status).toBe(409);
      expect(refused.body.error.details.rule).toBe(RoleRule.ROLES_CONFLICT);
    }
    await assign(person.id, ["rl_maker"]).expect(200);

    // A role may not carry both sides itself.
    const both = await createRole({
      ...base,
      code: "rl_both",
      name: "两头",
      inherits: ["rl_maker", "rl_checker"],
    });
    expect(both.body.error.details.rule).toBe(RoleRule.ROLES_CONFLICT);

    // Nor may a conflict, or an inheritance, be set while someone already holds both sides.
    await createRole({ ...base, code: "rl_side", name: "旁支" }).expect(201);
    await assign(person.id, ["rl_maker", "rl_side"]).expect(200);
    for (const change of [{ conflictsWith: ["rl_maker"] }, { inherits: ["rl_checker"] }]) {
      const refused = await updateRole("rl_side", { ...base, name: "旁支", ...change });
      expect(refused.status).toBe(409);
      expect(refused.body.error.details).toMatchObject({
        rule: RoleRule.CONFLICT_HELD,
        users: [`${PREFIX}maker`],
      });
    }
    expect(await roleOf("rl_side")).toMatchObject({ inherits: [], conflictsWith: [] });
  });

  it("logs who changed what, and shows it only to holders of the change-log permission", async () => {
    const log = await request(server())
      .get("/api/platform/permission-audit?limit=200")
      .set("Authorization", asAdmin())
      .expect(200);
    const entries = log.body.data as {
      action: string;
      target: string;
      summary: string;
      actorName: string;
    }[];
    const created = entries.find((e) => e.action === "role.create" && e.target === "rl_checker");
    expect(created).toMatchObject({
      actorName: adminId,
      summary: expect.stringContaining("互斥：申请人"),
    });
    // Newest first: the person was given 申请人, then 旁支 as well.
    const assigned = entries
      .filter((e) => e.action === "user.roles" && e.target === `${PREFIX}maker`)
      .map((e) => e.summary);
    expect(assigned).toHaveLength(2);
    expect(assigned[0]).toBe("角色：+旁支");
    expect(assigned[1]).toMatch(/^角色：\+申请人 −/);
    // Refused changes are not logged.
    expect(entries.some((e) => ["rl_both", "rl_boss", "rl_ghost"].includes(e.target))).toBe(false);

    await request(server())
      .get("/api/platform/permission-audit")
      .set("Authorization", `Bearer ${tokenFor(studentId, [Role.STUDENT])}`)
      .expect(403);
    await createRole({
      code: "rl_auditor",
      name: "审计员",
      description: null,
      permissions: [Permission.AUDIT_READ],
    }).expect(201);
    const auditor = await user("auditor", ["rl_auditor"]);
    await request(server())
      .get("/api/platform/permission-audit")
      .set("Authorization", `Bearer ${tokenFor(auditor.id, ["rl_auditor"])}`)
      .expect(200);
    await request(server())
      .get("/api/platform/permission-audit?limit=500")
      .set("Authorization", asAdmin())
      .expect(400);

    // Deleting a role says which roles stop inheriting it and which conflicts end.
    for (const code of ["rl_mid", "rl_maker"]) {
      await request(server())
        .delete(`/api/platform/roles/${code}`)
        .set("Authorization", asAdmin())
        .expect(200);
    }
    const after = (
      await request(server())
        .get("/api/platform/permission-audit")
        .set("Authorization", asAdmin())
        .expect(200)
    ).body.data as { action: string; target: string; summary: string }[];
    const deleted = (code: string) =>
      after.find((e) => e.action === "role.delete" && e.target === code)?.summary;
    expect(deleted("rl_mid")).toBe("删除角色「中间」；上层不再继承它的权限");
    expect(deleted("rl_maker")).toBe("删除角色「申请人」，从 1 人身上去掉；与审批人的互斥解除");
  });
});
