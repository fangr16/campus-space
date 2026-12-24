import { PERMISSIONS_UNAVAILABLE, Permission } from "@campus/contracts";
import { ForbiddenException, ServiceUnavailableException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PermissionGuard, RequirePermission } from "./permission.guard";
import { HttpPermissionClient, PermissionsUnavailableError } from "./permission-client";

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
