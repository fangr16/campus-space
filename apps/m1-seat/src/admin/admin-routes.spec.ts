import { PERMISSION_KEY } from "@campus/auth";
import { Permission } from "@campus/contracts";
import { Reflector } from "@nestjs/core";
import { describe, expect, it } from "vitest";
import { SettingsController } from "../settings/settings.controller";
import { StatsController } from "../stats/stats.controller";
import { AdminRoomsController } from "./admin-rooms.controller";
import { AdminViolationsController } from "./admin-violations.controller";

const reflector = new Reflector();

/** What each route of a controller accepts, its own marking replacing the controller's. */
function routes(controller: abstract new (...args: never[]) => object) {
  const proto = controller.prototype as Record<string, unknown>;
  return Object.getOwnPropertyNames(proto)
    .filter((name) => name !== "constructor" && typeof proto[name] === "function")
    .map((name) => [
      name,
      reflector.getAllAndOverride<Permission[] | undefined>(PERMISSION_KEY, [
        proto[name] as () => void,
        controller,
      ]),
    ]);
}

/*
 * Every management route names its permission (REQ-X-07). A route added without one would be
 * open to any signed-in user, so this fails until it is marked.
 */
describe("management routes and their permissions", () => {
  it("guards every admin room route, reads by any room editor and each change by its own", () => {
    expect(Object.fromEntries(routes(AdminRoomsController))).toEqual({
      list: [
        Permission.M1_ROOM_MANAGE,
        Permission.M1_LAYOUT_MANAGE,
        Permission.M1_SCREEN_MANAGE,
        Permission.M1_VIOLATION_READ,
        Permission.M1_VIOLATION_VOID,
      ],
      create: [Permission.M1_ROOM_MANAGE],
      detail: [Permission.M1_ROOM_MANAGE, Permission.M1_LAYOUT_MANAGE, Permission.M1_SCREEN_MANAGE],
      hoursImpact: [Permission.M1_ROOM_MANAGE],
      update: [Permission.M1_ROOM_MANAGE],
      layout: [Permission.M1_LAYOUT_MANAGE],
      screen: [Permission.M1_SCREEN_MANAGE],
      retire: [Permission.M1_ROOM_MANAGE],
      restore: [Permission.M1_ROOM_MANAGE],
    });
  });

  it("guards violations, statistics and rule changes; reading the rules stays open", () => {
    for (const [, needed] of routes(AdminViolationsController)) expect(needed).toBeDefined();
    for (const [, needed] of routes(StatsController)) {
      expect(needed).toEqual([Permission.M1_STATS_READ]);
    }
    expect(Object.fromEntries(routes(SettingsController))).toMatchObject({
      update: [Permission.M1_RULES_MANAGE],
    });
  });
});
