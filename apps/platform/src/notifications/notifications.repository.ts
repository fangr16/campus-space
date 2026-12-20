import type { NotificationTemplate } from "@campus/contracts";
import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

export interface NotificationRecord {
  id: string;
  recipientId: string;
  template: string;
  eventKey: string;
  title: string;
  body: string;
  readAt: Date | null;
  createdAt: Date;
}

export interface NewNotification {
  recipientId: string;
  template: NotificationTemplate;
  eventKey: string;
  title: string;
  body: string;
}

interface NotificationRow {
  id: string;
  recipientId: string;
  template: string;
  eventKey: string;
  title: string;
  body: string;
  readAt: Date | null;
  createdAt: Date;
}

function toRecord(row: NotificationRow): NotificationRecord {
  return { ...row };
}

@Injectable()
export class NotificationsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The unique (recipientId, eventKey) index makes concurrent retries safe. */
  async createMany(rows: NewNotification[]): Promise<number> {
    const result = await this.prisma.notification.createMany({ data: rows, skipDuplicates: true });
    return result.count;
  }

  async listByRecipient(recipientId: string): Promise<NotificationRecord[]> {
    const rows = await this.prisma.notification.findMany({
      where: { recipientId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    return rows.map(toRecord);
  }

  countUnread(recipientId: string): Promise<number> {
    return this.prisma.notification.count({ where: { recipientId, readAt: null } });
  }

  async findForRecipient(id: string, recipientId: string): Promise<NotificationRecord | null> {
    const row = await this.prisma.notification.findFirst({ where: { id, recipientId } });
    return row ? toRecord(row) : null;
  }

  async markReadIfUnread(id: string, recipientId: string, readAt: Date): Promise<void> {
    await this.prisma.notification.updateMany({
      where: { id, recipientId, readAt: null },
      data: { readAt },
    });
  }
}
