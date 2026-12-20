import {
  type NotificationDeliveryResult,
  type NotificationDto,
  NotificationDtoSchema,
  type NotificationInbox,
  type NotificationRequest,
} from "@campus/contracts";
import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { renderNotification } from "./notification-templates";
import { type NotificationRecord, NotificationsRepository } from "./notifications.repository";

function toDto(record: NotificationRecord): NotificationDto {
  return NotificationDtoSchema.parse({
    id: record.id,
    template: record.template,
    title: record.title,
    body: record.body,
    readAt: record.readAt?.toISOString() ?? null,
    createdAt: record.createdAt.toISOString(),
  });
}

@Injectable()
export class NotificationsService {
  constructor(private readonly notifications: NotificationsRepository) {}

  async send(input: NotificationRequest): Promise<NotificationDeliveryResult> {
    const rendered = renderNotification(input.template, input.data);
    if (!rendered) throw new BadRequestException("invalid notification template data");
    const created = await this.notifications.createMany(
      input.recipientIds.map((recipientId) => ({
        recipientId,
        template: input.template,
        eventKey: input.eventKey,
        ...rendered,
      })),
    );
    return { created };
  }

  async inbox(recipientId: string): Promise<NotificationInbox> {
    const [records, unreadCount] = await Promise.all([
      this.notifications.listByRecipient(recipientId),
      this.notifications.countUnread(recipientId),
    ]);
    return { items: records.map(toDto), unreadCount };
  }

  async markRead(recipientId: string, id: string, now = new Date()): Promise<NotificationDto> {
    let record = await this.notifications.findForRecipient(id, recipientId);
    if (!record) throw new NotFoundException("notification not found");
    if (!record.readAt) {
      await this.notifications.markReadIfUnread(id, recipientId, now);
      record = await this.notifications.findForRecipient(id, recipientId);
      if (!record) throw new NotFoundException("notification not found");
    }
    return toDto(record);
  }
}
