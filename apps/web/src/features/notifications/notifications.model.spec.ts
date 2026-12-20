import { type NotificationDto, NotificationTemplate } from "@campus/contracts";
import { describe, expect, it } from "vitest";
import {
  formatNotificationTime,
  toNotificationViews,
  unreadBadgeText,
} from "./notifications.model";

const unread: NotificationDto = {
  id: "n1",
  template: NotificationTemplate.REPAIR_SLA_ESCALATED,
  title: "报修工单已超时升级",
  body: "工单 ticket-1 已超过处理期限并升级，请尽快处理。",
  readAt: null,
  createdAt: "2026-12-20T10:00:00.000Z",
};

describe("formatNotificationTime", () => {
  it("formats an instant in Asia/Shanghai including the date boundary", () => {
    expect(formatNotificationTime("2026-12-20T10:00:00.000Z")).toBe("2026-12-20 18:00");
    expect(formatNotificationTime("2026-12-20T16:30:00.000Z")).toBe("2026-12-21 00:30");
  });

  it("uses a fallback for invalid timestamps", () => {
    expect(formatNotificationTime("not-a-date")).toBe("时间未知");
  });
});

describe("toNotificationViews", () => {
  it("marks only messages without a read time as unread and keeps server order", () => {
    const views = toNotificationViews({
      items: [unread, { ...unread, id: "n2", readAt: "2026-12-20T10:05:00.000Z" }],
      unreadCount: 1,
    });
    expect(views.map((item) => [item.id, item.isUnread, item.createdLabel])).toEqual([
      ["n1", true, "2026-12-20 18:00"],
      ["n2", false, "2026-12-20 18:00"],
    ]);
  });

  it("keeps an empty inbox empty", () => {
    expect(toNotificationViews({ items: [], unreadCount: 0 })).toEqual([]);
  });
});

describe("unreadBadgeText", () => {
  it("hides zero or invalid counts and shows positive counts up to 99", () => {
    for (const count of [0, -1, 1.5, Number.NaN]) expect(unreadBadgeText(count)).toBeNull();
    expect(unreadBadgeText(1)).toBe("1");
    expect(unreadBadgeText(99)).toBe("99");
  });

  it("bounds larger counts at 99+", () => {
    expect(unreadBadgeText(100)).toBe("99+");
    expect(unreadBadgeText(10000)).toBe("99+");
  });
});
