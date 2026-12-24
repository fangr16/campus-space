import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  get: vi.fn(async () => ({})),
  post: vi.fn(async () => ({})),
  put: vi.fn(async () => ({})),
  delete: vi.fn(async () => ({})),
}));
vi.mock("../../../lib/app-context", () => ({ api }));

import * as calls from "./admin-api";

const pathOf = (mock: { mock: { calls: unknown[][] } }) => mock.mock.calls.at(-1)?.[0];
const bodyOf = (mock: { mock: { calls: unknown[][] } }) => mock.mock.calls.at(-1)?.[2];

beforeEach(() => vi.clearAllMocks());

describe("management calls", () => {
  it("addresses rooms by their encoded id", async () => {
    await calls.fetchAdminRooms();
    expect(pathOf(api.get)).toBe("/api/m1/admin/rooms");
    await calls.fetchAdminRoom("a/b");
    expect(pathOf(api.get)).toBe("/api/m1/admin/rooms/a%2Fb");
    await calls.retireRoom("r1", 3);
    expect([pathOf(api.post), bodyOf(api.post)]).toEqual([
      "/api/m1/admin/rooms/r1/retire",
      { version: 3 },
    ]);
    await calls.restoreRoom("r1", 4);
    expect(pathOf(api.post)).toBe("/api/m1/admin/rooms/r1/restore");
    await calls.issueScreen("r1");
    expect(pathOf(api.post)).toBe("/api/m1/admin/rooms/r1/screen");
  });

  it("sends only the opening hours when asking what new hours would cancel", async () => {
    await calls.fetchHoursImpact("r1", { openFrom: "08:00", openTo: "21:00" });
    expect(pathOf(api.get)).toBe(
      "/api/m1/admin/rooms/r1/hours-impact?openFrom=08%3A00&openTo=21%3A00",
    );
  });

  it("saves details and the floor plan with PUT", async () => {
    await calls.saveLayout("r1", { version: 2, seats: [], outlets: [] });
    expect([pathOf(api.put), bodyOf(api.put)]).toEqual([
      "/api/m1/admin/rooms/r1/layout",
      { version: 2, seats: [], outlets: [] },
    ]);
    await calls.updateSetting("reservation.maxHours", "3");
    expect([pathOf(api.put), bodyOf(api.put)]).toEqual([
      "/api/m1/settings/reservation.maxHours",
      { value: "3" },
    ]);
  });

  it("asks for statistics of a range, a building only when one is chosen", async () => {
    await calls.fetchStats({ from: "2026-12-01", to: "2026-12-07" });
    expect(pathOf(api.get)).toBe("/api/m1/admin/stats?from=2026-12-01&to=2026-12-07");
    await calls.fetchStats({ from: "2026-12-01", to: "2026-12-07", building: "图书馆" });
    expect(pathOf(api.get)).toBe(
      "/api/m1/admin/stats?from=2026-12-01&to=2026-12-07&building=%E5%9B%BE%E4%B9%A6%E9%A6%86",
    );
    await calls.fetchRoomStats("a/b", { from: "2026-12-01", to: "2026-12-01" });
    expect(pathOf(api.get)).toBe("/api/m1/admin/stats/rooms/a%2Fb?from=2026-12-01&to=2026-12-01");
  });

  it("leaves out empty violation filters and voids with a reason", async () => {
    await calls.fetchViolations({ roomId: "r1", day: undefined, student: "" });
    expect(pathOf(api.get)).toBe("/api/m1/admin/violations?roomId=r1");
    await calls.fetchViolations({});
    expect(pathOf(api.get)).toBe("/api/m1/admin/violations");
    await calls.voidViolations(["v1"], "屏幕坏了");
    expect(bodyOf(api.post)).toEqual({ ids: ["v1"], reason: "屏幕坏了" });
  });
});

describe("role calls", () => {
  it("asks M1 for the caller's permissions and platform for roles and users", async () => {
    await calls.fetchMyPermissions();
    expect(pathOf(api.get)).toBe("/api/m1/me/permissions");
    await calls.fetchRoles();
    expect(pathOf(api.get)).toBe("/api/platform/roles");
    await calls.searchUsers("张 三");
    expect(pathOf(api.get)).toBe("/api/platform/users?q=%E5%BC%A0+%E4%B8%89");
  });

  it("creates, changes and deletes roles, and sets a user's roles", async () => {
    const role = { name: "馆员", description: null, permissions: [] };
    await calls.createRole({ code: "librarian", ...role });
    expect(pathOf(api.post)).toBe("/api/platform/roles");
    await calls.updateRole("librarian", role);
    expect([pathOf(api.put), bodyOf(api.put)]).toEqual(["/api/platform/roles/librarian", role]);
    await calls.deleteRole("librarian");
    expect(pathOf(api.delete)).toBe("/api/platform/roles/librarian");
    await calls.setUserRoles("u 1", ["librarian"]);
    expect([pathOf(api.put), bodyOf(api.put)]).toEqual([
      "/api/platform/users/u%201/roles",
      { roles: ["librarian"] },
    ]);
  });
});
