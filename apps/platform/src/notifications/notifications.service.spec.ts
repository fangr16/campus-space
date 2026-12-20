import { type NotificationRequest, NotificationTemplate } from "@campus/contracts";
import { describe, expect, it, vi } from "vitest";
import type {
  NewNotification,
  NotificationRecord,
  NotificationsRepository,
} from "./notifications.repository";
import { NotificationsService } from "./notifications.service";

const request: NotificationRequest = {
  eventKey: "m3:ticket-1:SLA_ESCALATED",
  template: NotificationTemplate.REPAIR_SLA_ESCALATED,
  recipientIds: ["worker-1", "reporter-1"],
  data: { ticketId: "ticket-1" },
};

function record(overrides: Partial<NotificationRecord> = {}): NotificationRecord {
  return {
    id: "n1",
    recipientId: "worker-1",
    template: NotificationTemplate.REPAIR_SLA_ESCALATED,
    eventKey: request.eventKey,
    title: "报修工单已超时升级",
    body: "工单 ticket-1 已超过处理期限并升级，请尽快处理。",
    readAt: null,
    createdAt: new Date("2026-12-20T10:00:00.000Z"),
    ...overrides,
  };
}

function setup() {
  const repository = {
    createMany: vi.fn(async (_rows: NewNotification[]) => 2),
    listByRecipient: vi.fn(async (_recipientId: string) => [record()]),
    countUnread: vi.fn(async (_recipientId: string) => 1),
    findForRecipient: vi.fn(
      async (_id: string, _recipientId: string): Promise<NotificationRecord | null> => record(),
    ),
    markReadIfUnread: vi.fn(async (_id: string, _recipientId: string, _at: Date) => undefined),
  };
  return {
    repository,
    service: new NotificationsService(repository as unknown as NotificationsRepository),
  };
}

describe("NotificationsService.send", () => {
  it("renders one message per recipient under the same event key", async () => {
    const { service, repository } = setup();
    await expect(service.send(request)).resolves.toEqual({ created: 2 });
    expect(repository.createMany).toHaveBeenCalledWith([
      {
        recipientId: "worker-1",
        template: NotificationTemplate.REPAIR_SLA_ESCALATED,
        eventKey: request.eventKey,
        title: "报修工单已超时升级",
        body: "工单 ticket-1 已超过处理期限并升级，请尽快处理。",
      },
      {
        recipientId: "reporter-1",
        template: NotificationTemplate.REPAIR_SLA_ESCALATED,
        eventKey: request.eventKey,
        title: "报修工单已超时升级",
        body: "工单 ticket-1 已超过处理期限并升级，请尽快处理。",
      },
    ]);
  });

  it("returns the count from the repository, including zero for a replay", async () => {
    const { service, repository } = setup();
    repository.createMany.mockResolvedValueOnce(0);
    await expect(service.send(request)).resolves.toEqual({ created: 0 });
  });

  it("does not write when template data cannot be rendered", async () => {
    const { service, repository } = setup();
    await expect(service.send({ ...request, data: { ticketId: "" } })).rejects.toThrow(
      "invalid notification template data",
    );
    expect(repository.createMany).not.toHaveBeenCalled();
  });
});

describe("NotificationsService.inbox", () => {
  it("returns only the requested recipient's messages and unread count", async () => {
    const { service, repository } = setup();
    await expect(service.inbox("worker-1")).resolves.toEqual({
      items: [
        {
          id: "n1",
          template: NotificationTemplate.REPAIR_SLA_ESCALATED,
          title: "报修工单已超时升级",
          body: "工单 ticket-1 已超过处理期限并升级，请尽快处理。",
          readAt: null,
          createdAt: "2026-12-20T10:00:00.000Z",
        },
      ],
      unreadCount: 1,
    });
    expect(repository.listByRecipient).toHaveBeenCalledWith("worker-1");
    expect(repository.countUnread).toHaveBeenCalledWith("worker-1");
  });
});

describe("NotificationsService.markRead", () => {
  it("marks an unread message and returns its stored read time", async () => {
    const { service, repository } = setup();
    const now = new Date("2026-12-20T10:05:00.000Z");
    repository.findForRecipient
      .mockResolvedValueOnce(record())
      .mockResolvedValueOnce(record({ readAt: now }));
    await expect(service.markRead("worker-1", "n1", now)).resolves.toMatchObject({
      readAt: now.toISOString(),
    });
    expect(repository.markReadIfUnread).toHaveBeenCalledWith("n1", "worker-1", now);
  });

  it("does not overwrite the read time of an already-read message", async () => {
    const { service, repository } = setup();
    const firstRead = new Date("2026-12-20T10:05:00.000Z");
    repository.findForRecipient.mockResolvedValueOnce(record({ readAt: firstRead }));
    await expect(
      service.markRead("worker-1", "n1", new Date("2026-12-20T10:06:00.000Z")),
    ).resolves.toMatchObject({ readAt: firstRead.toISOString() });
    expect(repository.markReadIfUnread).not.toHaveBeenCalled();
  });

  it("hides missing and other recipients' messages", async () => {
    const { service, repository } = setup();
    repository.findForRecipient.mockResolvedValueOnce(null);
    await expect(service.markRead("other-user", "n1")).rejects.toThrow("notification not found");
    expect(repository.markReadIfUnread).not.toHaveBeenCalled();
  });

  it("reports not found if the message disappears before the read is returned", async () => {
    const { service, repository } = setup();
    repository.findForRecipient.mockResolvedValueOnce(record()).mockResolvedValueOnce(null);
    await expect(service.markRead("worker-1", "n1")).rejects.toThrow("notification not found");
    expect(repository.markReadIfUnread).toHaveBeenCalledOnce();
  });
});
