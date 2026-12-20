import type { NotificationDto, NotificationInbox } from "@campus/contracts";

export interface NotificationView extends NotificationDto {
  isUnread: boolean;
  createdLabel: string;
}

const TIME_FORMAT = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** Render an instant in the project's campus time zone, or a safe label for invalid data. */
export function formatNotificationTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "时间未知";
  const parts = Object.fromEntries(TIME_FORMAT.formatToParts(date).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

/** Convert the API inbox to display rows without changing the server's order. */
export function toNotificationViews(inbox: NotificationInbox): NotificationView[] {
  return inbox.items.map((item) => ({
    ...item,
    isUnread: item.readAt === null,
    createdLabel: formatNotificationTime(item.createdAt),
  }));
}

/** Navigation badge text: no badge when caught up, and a bounded label for large counts. */
export function unreadBadgeText(count: number): string | null {
  if (!Number.isInteger(count) || count <= 0) return null;
  return count > 99 ? "99+" : String(count);
}
