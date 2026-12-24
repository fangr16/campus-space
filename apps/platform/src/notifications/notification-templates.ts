import {
  NotificationDataSchema,
  NotificationTemplate,
  type SeatNoticeData,
  SeatNoticeDataSchema,
} from "@campus/contracts";

export interface RenderedNotification {
  title: string;
  body: string;
}

type Render<T> = (data: T) => RenderedNotification;

function repair(render: Render<string>): (data: unknown) => RenderedNotification | null {
  return (data) => {
    const parsed = NotificationDataSchema.safeParse(data);
    return parsed.success ? render(parsed.data.ticketId) : null;
  };
}

function seat(render: Render<SeatNoticeData>): (data: unknown) => RenderedNotification | null {
  return (data) => {
    const parsed = SeatNoticeDataSchema.safeParse(data);
    return parsed.success ? render(parsed.data) : null;
  };
}

const TEMPLATES: Record<NotificationTemplate, (data: unknown) => RenderedNotification | null> = {
  [NotificationTemplate.REPAIR_SLA_ESCALATED]: repair((ticketId) => ({
    title: "报修工单已超时升级",
    body: `工单 ${ticketId} 已超过处理期限并升级，请尽快处理。`,
  })),
  [NotificationTemplate.REPAIR_SLA_REWORK_REMINDER]: repair((ticketId) => ({
    title: "返工工单已超时",
    body: `工单 ${ticketId} 的返工处理已超时，请尽快处理。`,
  })),
  [NotificationTemplate.SEAT_CHECK_IN_OPEN]: seat(({ roomName, seatCode, startLabel }) => ({
    title: "预约快开始了，现在可以签到",
    body: `${roomName} ${seatCode} 号座 ${startLabel} 开始。到座后输入教室屏幕上的签到码，或用手机扫屏幕上的二维码签到。`,
  })),
  [NotificationTemplate.SEAT_CHECK_IN_LATE]: seat(({ roomName, seatCode, startLabel }) => ({
    title: "还没签到",
    body: `${roomName} ${seatCode} 号座（${startLabel} 开始）你还没签到。请尽快到座位签到，签到截止后预约会自动取消并记一次违约。`,
  })),
  [NotificationTemplate.SEAT_NO_SHOW]: seat(({ roomName, seatCode, startLabel }) => ({
    title: "预约已自动取消",
    body: `${roomName} ${seatCode} 号座（${startLabel} 开始）开始 15 分钟内没有签到，预约已自动取消，座位已放给别人，记违约一次。`,
  })),
  [NotificationTemplate.SEAT_CANCELLED_ROOM_REPAIR]: seat(({ roomName, seatCode, startLabel }) => ({
    title: "预约已取消：自习室维修",
    body: `${roomName} 需要维修，你 ${startLabel} 开始的 ${seatCode} 号座预约已取消，不算违约。可以换一间自习室重新预约。`,
  })),
  [NotificationTemplate.SEAT_CANCELLED_ROOM_BOOKING]: seat(
    ({ roomName, seatCode, startLabel }) => ({
      title: "预约已取消：整间教室被借用",
      body: `${roomName} 在这段时间被整间借用，你 ${startLabel} 开始的 ${seatCode} 号座预约已取消，不算违约。可以换一间自习室重新预约。`,
    }),
  ),
  [NotificationTemplate.SEAT_CANCELLED_RETIRED]: seat(({ roomName, seatCode, startLabel }) => ({
    title: "预约已取消：座位停用",
    body: `${roomName} ${seatCode} 号座已停止使用，你 ${startLabel} 开始的预约已取消，不算违约。可以换个座位重新预约。`,
  })),
  [NotificationTemplate.SEAT_CANCELLED_HOURS_CHANGED]: seat(
    ({ roomName, seatCode, startLabel }) => ({
      title: "预约已取消：开放时间调整",
      body: `${roomName} 调整了开放时间，你 ${startLabel} 开始的 ${seatCode} 号座预约不在新的开放时间内，已取消，不算违约。可以换个时间重新预约。`,
    }),
  ),
};

/** Server-owned copy for each supported event. Callers supply only validated identifiers. */
export function renderNotification(
  template: NotificationTemplate,
  data: unknown,
): RenderedNotification | null {
  return TEMPLATES[template]?.(data) ?? null;
}
