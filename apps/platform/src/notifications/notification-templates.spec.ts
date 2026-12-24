import { NotificationTemplate } from "@campus/contracts";
import { describe, expect, it } from "vitest";
import { renderNotification } from "./notification-templates";

describe("renderNotification", () => {
  it("renders the escalation template with a trimmed ticket id", () => {
    expect(
      renderNotification(NotificationTemplate.REPAIR_SLA_ESCALATED, { ticketId: " ticket-1 " }),
    ).toEqual({
      title: "报修工单已超时升级",
      body: "工单 ticket-1 已超过处理期限并升级，请尽快处理。",
    });
  });

  it("renders the rework reminder template", () => {
    expect(
      renderNotification(NotificationTemplate.REPAIR_SLA_REWORK_REMINDER, {
        ticketId: "ticket-2",
      }),
    ).toEqual({
      title: "返工工单已超时",
      body: "工单 ticket-2 的返工处理已超时，请尽快处理。",
    });
  });

  it("does not render missing or unexpected template data", () => {
    expect(renderNotification(NotificationTemplate.REPAIR_SLA_ESCALATED, {})).toBeNull();
    expect(
      renderNotification(NotificationTemplate.REPAIR_SLA_ESCALATED, {
        ticketId: "ticket-1",
        title: "caller supplied",
      }),
    ).toBeNull();
  });

  const seat = { roomName: "图书馆三楼自习室", seatCode: "A-05", startLabel: "12月23日 14:00" };

  it("tells the student check-in is open, with the room, seat and start", () => {
    expect(renderNotification(NotificationTemplate.SEAT_CHECK_IN_OPEN, seat)).toEqual({
      title: "预约快开始了，现在可以签到",
      body: "图书馆三楼自习室 A-05 号座 12月23日 14:00 开始。到座后输入教室屏幕上的签到码，或用手机扫屏幕上的二维码签到。",
    });
  });

  it("warns ten minutes in that the reservation is about to be cancelled", () => {
    expect(renderNotification(NotificationTemplate.SEAT_CHECK_IN_LATE, seat)?.body).toBe(
      "图书馆三楼自习室 A-05 号座（12月23日 14:00 开始）你还没签到。请尽快到座位签到，签到截止后预约会自动取消并记一次违约。",
    );
  });

  it("says a no-show was cancelled and recorded", () => {
    expect(renderNotification(NotificationTemplate.SEAT_NO_SHOW, seat)).toEqual({
      title: "预约已自动取消",
      body: "图书馆三楼自习室 A-05 号座（12月23日 14:00 开始）开始 15 分钟内没有签到，预约已自动取消，座位已放给别人，记违约一次。",
    });
  });

  it("names the repair or the whole-room booking that cancelled a reservation, without a no-show", () => {
    expect(renderNotification(NotificationTemplate.SEAT_CANCELLED_ROOM_REPAIR, seat)).toEqual({
      title: "预约已取消：自习室维修",
      body: "图书馆三楼自习室 需要维修，你 12月23日 14:00 开始的 A-05 号座预约已取消，不算违约。可以换一间自习室重新预约。",
    });
    expect(renderNotification(NotificationTemplate.SEAT_CANCELLED_ROOM_BOOKING, seat)?.title).toBe(
      "预约已取消：整间教室被借用",
    );
  });

  it("says new opening hours cancelled the reservation, without a no-show", () => {
    expect(renderNotification(NotificationTemplate.SEAT_CANCELLED_HOURS_CHANGED, seat)).toEqual({
      title: "预约已取消：开放时间调整",
      body: "图书馆三楼自习室 调整了开放时间，你 12月23日 14:00 开始的 A-05 号座预约不在新的开放时间内，已取消，不算违约。可以换个时间重新预约。",
    });
  });

  it("says a manager retired the seat, without a no-show", () => {
    expect(renderNotification(NotificationTemplate.SEAT_CANCELLED_RETIRED, seat)).toEqual({
      title: "预约已取消：座位停用",
      body: "图书馆三楼自习室 A-05 号座已停止使用，你 12月23日 14:00 开始的预约已取消，不算违约。可以换个座位重新预约。",
    });
  });

  it("does not render seat templates with ticket data or extra fields", () => {
    expect(
      renderNotification(NotificationTemplate.SEAT_NO_SHOW, { ticketId: "ticket-1" }),
    ).toBeNull();
    expect(
      renderNotification(NotificationTemplate.SEAT_NO_SHOW, { ...seat, title: "caller supplied" }),
    ).toBeNull();
    expect(renderNotification(NotificationTemplate.REPAIR_SLA_ESCALATED, seat)).toBeNull();
  });

  it("does not render an unknown template key at runtime", () => {
    expect(
      renderNotification("unknown.template" as NotificationTemplate, { ticketId: "ticket-1" }),
    ).toBeNull();
  });
});
