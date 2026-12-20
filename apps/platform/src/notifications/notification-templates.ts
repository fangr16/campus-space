import { NotificationDataSchema, NotificationTemplate } from "@campus/contracts";

export interface RenderedNotification {
  title: string;
  body: string;
}

/** Server-owned copy for each supported event. Callers supply only validated identifiers. */
export function renderNotification(
  template: NotificationTemplate,
  data: unknown,
): RenderedNotification | null {
  const parsed = NotificationDataSchema.safeParse(data);
  if (!parsed.success) return null;
  const { ticketId } = parsed.data;
  switch (template) {
    case NotificationTemplate.REPAIR_SLA_ESCALATED:
      return {
        title: "报修工单已超时升级",
        body: `工单 ${ticketId} 已超过处理期限并升级，请尽快处理。`,
      };
    case NotificationTemplate.REPAIR_SLA_REWORK_REMINDER:
      return {
        title: "返工工单已超时",
        body: `工单 ${ticketId} 的返工处理已超时，请尽快处理。`,
      };
    default:
      return null;
  }
}
