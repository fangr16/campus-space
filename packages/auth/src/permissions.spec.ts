import { PERMISSIONS_UNAVAILABLE, Permission } from "@campus/contracts";
import { ForbiddenException, ServiceUnavailableException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PermissionChecker, PermissionGuard, RequirePermission } from "./permission.guard";
import {
  HttpPermissionClient,
  PERMISSIONS,
  PermissionsUnavailableError,
} from "./permission-client";
import { PermissionsModule } from "./permissions.module";
import { StaticPermissions } from "./static-permissions";

const auth = { jwtSecret: "s", internalToken: "service-token", expiresIn: "1h" };

describe("HttpPermissionClient", () => {
  const client = new HttpPermissionClient(auth);
  const reply = (status: number, body: unknown) =>
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      }),
    );

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("asks platform with the service token and never follows a redirect", async () => {
    vi.stubEnv("PLATFORM_BASE_URL", "http://platform:3001");
    const fetch = reply(200, {
      success: true,
      data: { userId: "u 1", permissions: [Permission.M1_ROOM_MANAGE] },
    });
    await expect(client.permissionsOf("u 1")).resolves.toEqual([Permission.M1_ROOM_MANAGE]);
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe("http://platform:3001/api/platform/users/internal/u%201/permissions");
    expect(init).toMatchObject({
      headers: { "x-internal-token": "service-token" },
      redirect: "error",
    });
  });

  it("reports platform as unavailable when it is not set up, down, failing or garbled", async () => {
    vi.stubEnv("PLATFORM_BASE_URL", "");
    const unasked = vi.spyOn(globalThis, "fetch");
    await expect(client.permissionsOf("u1")).rejects.toBeInstanceOf(PermissionsUnavailableError);
    expect(unasked).not.toHaveBeenCalled();
    vi.stubEnv("PLATFORM_BASE_URL", "http://platform:3001");
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new TypeError("refused"));
    await expect(client.permissionsOf("u1")).rejects.toBeInstanceOf(PermissionsUnavailableError);
    reply(500, { success: false });
    await expect(client.permissionsOf("u1")).rejects.toBeInstanceOf(PermissionsUnavailableError);
    // A failing status is not trusted even when its body looks like an answer.
    reply(502, { success: true, data: { userId: "u1", permissions: [Permission.M1_ROOM_MANAGE] } });
    await expect(client.permissionsOf("u1")).rejects.toBeInstanceOf(PermissionsUnavailableError);
    reply(200, { success: true, data: { permissions: "all" } });
    await expect(client.permissionsOf("u1")).rejects.toBeInstanceOf(PermissionsUnavailableError);
  });
});

describe("PermissionGuard", () => {
  @RequirePermission(Permission.M1_RULES_MANAGE)
  class RulesController {
    save() {}
  }
  class OpenController {
    look() {}
  }

  const contextFor = (target: object, handler: () => void, user?: { sub: string }) =>
    ({
      getHandler: () => handler,
      getClass: () => target,
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
    }) as never;

  const guardWith = (permissionsOf: (id: string) => Promise<string[]>) =>
    new PermissionGuard(new Reflector(), { permissionsOf });

  it("lets through only a caller who holds the permission now", async () => {
    const guard = guardWith(async (id) => (id === "admin" ? [Permission.M1_RULES_MANAGE] : []));
    const save = RulesController.prototype.save;
    await expect(
      guard.canActivate(contextFor(RulesController, save, { sub: "admin" })),
    ).resolves.toBe(true);
    await expect(
      guard.canActivate(contextFor(RulesController, save, { sub: "student" })),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(guard.canActivate(contextFor(RulesController, save))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it("asks nothing for a route that needs no permission, and answers 503 when platform cannot say", async () => {
    const lookup = vi.fn(async () => {
      throw new PermissionsUnavailableError("down");
    });
    const guard = guardWith(lookup);
    await expect(
      guard.canActivate(contextFor(OpenController, OpenController.prototype.look, { sub: "u" })),
    ).resolves.toBe(true);
    expect(lookup).not.toHaveBeenCalled();
    await expect(
      guard.canActivate(contextFor(RulesController, RulesController.prototype.save, { sub: "u" })),
    ).rejects.toMatchObject({
      status: 503,
      response: { rule: PERMISSIONS_UNAVAILABLE },
    });
    await expect(
      guard.canActivate(contextFor(RulesController, RulesController.prototype.save, { sub: "u" })),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it("lets through a caller holding any one of several permissions a route accepts", async () => {
    @RequirePermission(Permission.M1_ROOM_MANAGE, Permission.M1_LAYOUT_MANAGE)
    class RoomsController {
      read() {}
    }
    const guard = guardWith(async (id) => (id === "planner" ? [Permission.M1_LAYOUT_MANAGE] : []));
    const read = RoomsController.prototype.read;
    await expect(
      guard.canActivate(contextFor(RoomsController, read, { sub: "planner" })),
    ).resolves.toBe(true);
    await expect(
      guard.canActivate(contextFor(RoomsController, read, { sub: "student" })),
    ).rejects.toThrow("requires one of m1.room.manage, m1.layout.manage");
  });

  it("asks platform once per request even when the controller and the route are both guarded", async () => {
    @RequirePermission(Permission.M1_ROOM_MANAGE, Permission.M1_LAYOUT_MANAGE)
    class RoomsController {
      @RequirePermission(Permission.M1_LAYOUT_MANAGE)
      layout() {}
    }
    const lookup = vi.fn(async () => [Permission.M1_LAYOUT_MANAGE]);
    const guard = guardWith(lookup);
    const request = { user: { sub: "planner" } };
    const context = {
      getHandler: () => RoomsController.prototype.layout,
      getClass: () => RoomsController,
      switchToHttp: () => ({ getRequest: () => request }),
    } as never;
    await expect(guard.canActivate(context)).resolves.toBe(true);
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(lookup).toHaveBeenCalledTimes(1);
  });

  it("lets an unexpected failure through instead of calling it platform being down", async () => {
    const bug = new TypeError("bug in the lookup");
    const guard = guardWith(async () => {
      throw bug;
    });
    await expect(
      guard.canActivate(contextFor(RulesController, RulesController.prototype.save, { sub: "u" })),
    ).rejects.toBe(bug);
  });
});

describe("PermissionChecker", () => {
  it("answers from the same source as the guard, with the same 503 when it cannot", async () => {
    const checker = new PermissionChecker({
      permissionsOf: async (id) => {
        if (id === "down") throw new PermissionsUnavailableError("down");
        return id === "approver" ? [Permission.M2_BOOKING_APPROVE] : [];
      },
    });
    await expect(checker.has("approver", Permission.M2_BOOKING_APPROVE)).resolves.toBe(true);
    await expect(checker.has("student", Permission.M2_BOOKING_APPROVE)).resolves.toBe(false);
    await expect(checker.of("approver")).resolves.toEqual([Permission.M2_BOOKING_APPROVE]);
    await expect(checker.has("down", Permission.M2_BOOKING_APPROVE)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});

describe("PermissionsModule", () => {
  it("asks platform by default and takes the service's own source when given one", () => {
    const fallback = PermissionsModule.forRoot();
    const own = PermissionsModule.forRoot({ client: StaticPermissions });
    const provider = (module: typeof fallback) =>
      (module.providers ?? []).find(
        (p) => typeof p === "object" && "provide" in p && p.provide === PERMISSIONS,
      ) as { useClass: unknown };
    expect(provider(fallback).useClass).toBe(HttpPermissionClient);
    expect(provider(own).useClass).toBe(StaticPermissions);
    expect(own.exports).toEqual([PERMISSIONS, PermissionGuard, PermissionChecker]);
  });
});

describe("StaticPermissions", () => {
  it("answers each listed user, the fallback for others, and follows a grant at once", async () => {
    const stub = new StaticPermissions({ a: [Permission.M1_STATS_READ] }, [
      Permission.M3_TICKET_REPORT,
    ]);
    await expect(stub.permissionsOf("a")).resolves.toEqual([Permission.M1_STATS_READ]);
    await expect(stub.permissionsOf("b")).resolves.toEqual([Permission.M3_TICKET_REPORT]);
    stub.grant("b", []);
    await expect(stub.permissionsOf("b")).resolves.toEqual([]);
    await expect(new StaticPermissions().permissionsOf("c")).resolves.toEqual([]);
  });
});
