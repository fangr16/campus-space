import { describe, expect, it, vi } from "vitest";
import type { SettingsService } from "../settings/settings.service";
import type { AdminViolationsRepository } from "./admin-violations.repository";
import { AdminViolationsService } from "./admin-violations.service";

const NOW = new Date("2026-12-24T02:00:00.000Z");

function setup() {
  const violations = {
    list: vi.fn().mockResolvedValue([]),
    void: vi.fn().mockResolvedValue(2),
  };
  const settings = {
    getReservationSettings: vi.fn().mockResolvedValue({ timezone: "Asia/Shanghai" }),
  };
  const service = new AdminViolationsService(
    violations as unknown as AdminViolationsRepository,
    settings as unknown as SettingsService,
    { now: () => NOW },
  );
  return { service, violations, settings };
}

describe("AdminViolationsService (REQ-M1-06 item 11)", () => {
  it("finds by the Shanghai day a booking started on, by room and by student", async () => {
    const { service, violations } = setup();
    await service.list({ roomId: "r1", day: "2026-12-24", student: "张" });
    expect(violations.list).toHaveBeenCalledWith({
      roomId: "r1",
      started: {
        from: new Date("2026-12-23T16:00:00.000Z"),
        to: new Date("2026-12-24T16:00:00.000Z"),
      },
      student: "张",
    });
  });

  it("looks the zone up only when a day is asked for", async () => {
    const { service, violations, settings } = setup();
    await service.list({});
    expect(violations.list).toHaveBeenCalledWith({
      roomId: undefined,
      started: undefined,
      student: undefined,
    });
    expect(settings.getReservationSettings).not.toHaveBeenCalled();
  });

  it("voids with who did it, the reason and now, and says how many it voided", async () => {
    const { service, violations } = setup();
    const user = {
      sub: "m1",
      username: "manager",
      displayName: "李老师",
      roles: [],
      departmentId: null,
    };
    await expect(service.void(user, { ids: ["v1", "v2"], reason: "屏幕坏了" })).resolves.toEqual({
      voided: 2,
    });
    expect(violations.void).toHaveBeenCalledWith(
      ["v1", "v2"],
      { id: "m1", name: "李老师" },
      "屏幕坏了",
      NOW,
    );
  });
});
