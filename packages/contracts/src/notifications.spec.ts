import { describe, expect, it } from "vitest";
import {
  NotificationDeliveryResultSchema,
  NotificationDtoSchema,
  NotificationRequestSchema,
  NotificationTemplate,
} from "./notifications";

const request = {
  eventKey: "m3:ticket-1:SLA_ESCALATED",
  template: NotificationTemplate.REPAIR_SLA_ESCALATED,
  recipientIds: ["worker-1", "reporter-1"],
  data: { ticketId: "ticket-1" },
};

describe("NotificationRequestSchema", () => {
  it("accepts a valid event and trims identifiers and template data", () => {
    expect(
      NotificationRequestSchema.parse({
        ...request,
        eventKey: `  ${request.eventKey}  `,
        recipientIds: [" worker-1 ", "reporter-1"],
        data: { ticketId: " ticket-1 " },
      }),
    ).toEqual(request);
  });

  it("rejects an unknown template, missing ticket id, or unexpected data", () => {
    expect(NotificationRequestSchema.safeParse({ ...request, template: "unknown" }).success).toBe(
      false,
    );
    expect(NotificationRequestSchema.safeParse({ ...request, data: {} }).success).toBe(false);
    expect(
      NotificationRequestSchema.safeParse({ ...request, data: { ticketId: "t", title: "mine" } })
        .success,
    ).toBe(false);
  });

  it("accepts a seat notice with the room, seat and start the student will recognise", () => {
    const seat = {
      eventKey: "m1:reservation-1:check_in_open",
      template: NotificationTemplate.SEAT_CHECK_IN_OPEN,
      recipientIds: ["student-1"],
      data: { roomName: " 图书馆三楼自习室 ", seatCode: "A-05", startLabel: "12月23日 14:00" },
    };

    expect(NotificationRequestSchema.parse(seat).data).toEqual({
      roomName: "图书馆三楼自习室",
      seatCode: "A-05",
      startLabel: "12月23日 14:00",
    });
  });

  it("rejects data that belongs to the other template family", () => {
    const seatData = { roomName: "图书馆三楼自习室", seatCode: "A-05", startLabel: "14:00" };

    expect(
      NotificationRequestSchema.safeParse({
        ...request,
        template: NotificationTemplate.SEAT_NO_SHOW,
        data: { ticketId: "ticket-1" },
      }).success,
    ).toBe(false);
    expect(NotificationRequestSchema.safeParse({ ...request, data: seatData }).success).toBe(false);
    expect(
      NotificationRequestSchema.safeParse({
        ...request,
        template: NotificationTemplate.SEAT_NO_SHOW,
        data: { ...seatData, body: "caller supplied" },
      }).success,
    ).toBe(false);
  });

  it("rejects empty, duplicate, and excessive recipients", () => {
    expect(NotificationRequestSchema.safeParse({ ...request, recipientIds: [] }).success).toBe(
      false,
    );
    const duplicate = NotificationRequestSchema.safeParse({
      ...request,
      recipientIds: ["worker-1", " worker-1 "],
    });
    expect(duplicate.success).toBe(false);
    if (!duplicate.success) {
      expect(duplicate.error.issues).toContainEqual({
        code: "custom",
        path: ["recipientIds", 1],
        message: "recipientIds must be unique",
      });
    }
    expect(
      NotificationRequestSchema.safeParse({
        ...request,
        recipientIds: Array.from({ length: 101 }, (_, index) => `user-${index}`),
      }).success,
    ).toBe(false);
  });
});

describe("notification response contracts", () => {
  const dto = {
    id: "notification-1",
    template: NotificationTemplate.REPAIR_SLA_REWORK_REMINDER,
    title: "返工工单已超时",
    body: "工单 ticket-1 的返工处理已超时，请尽快处理。",
    readAt: null,
    createdAt: "2026-12-20T10:00:00.000Z",
  };

  it("accepts unread and read receipts in ISO timestamps", () => {
    expect(NotificationDtoSchema.parse(dto)).toEqual(dto);
    const read = NotificationDtoSchema.parse({ ...dto, readAt: "2026-12-20T10:05:00.000Z" });
    expect(read.readAt).toBe("2026-12-20T10:05:00.000Z");
  });

  it("rejects a malformed read timestamp and a negative delivery count", () => {
    expect(NotificationDtoSchema.safeParse({ ...dto, readAt: "today" }).success).toBe(false);
    expect(NotificationDeliveryResultSchema.safeParse({ created: -1 }).success).toBe(false);
    expect(NotificationDeliveryResultSchema.parse({ created: 0 })).toEqual({ created: 0 });
  });
});
