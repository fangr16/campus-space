import {
  type NotificationDto,
  NotificationDtoSchema,
  type NotificationInbox,
  NotificationInboxSchema,
} from "@campus/contracts";
import { api } from "../../lib/app-context";

/** The cache key includes the user id so a different session never reads the previous inbox. */
export function notificationQueryKey(userId: string) {
  return ["notifications", userId] as const;
}

export function fetchNotifications(): Promise<NotificationInbox> {
  return api.get("/api/platform/notifications", NotificationInboxSchema);
}

export function markNotificationRead(id: string): Promise<NotificationDto> {
  return api.post(
    `/api/platform/notifications/${encodeURIComponent(id)}/read`,
    NotificationDtoSchema,
    {},
  );
}
