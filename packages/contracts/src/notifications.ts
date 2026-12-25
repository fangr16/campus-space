import { z } from "zod";

/** M3 repair templates; their data is `NotificationDataSchema`. */
const REPAIR_TEMPLATES = ["repair.sla_escalated", "repair.sla_rework_reminder"] as const;

/** M1 seat templates (REQ-M1-06, REQ-X-06, REQ-M1-02); their data is `SeatNoticeDataSchema`. */
const SEAT_TEMPLATES = [
  "seat.check_in_open",
  "seat.check_in_late",
  "seat.no_show",
  "seat.cancelled_room_repair",
  "seat.cancelled_room_booking",
  "seat.cancelled_retired",
  "seat.cancelled_hours_changed",
] as const;

/** Single-channel in-app templates owned by D. Callers choose a key, never raw content. */
export const NotificationTemplate = {
  REPAIR_SLA_ESCALATED: "repair.sla_escalated",
  REPAIR_SLA_REWORK_REMINDER: "repair.sla_rework_reminder",
  /** 15 minutes before the start: check-in is open. */
  SEAT_CHECK_IN_OPEN: "seat.check_in_open",
  /** 10 minutes into the check-in window without check-in: cancelled when it closes. */
  SEAT_CHECK_IN_LATE: "seat.check_in_late",
  /** 15 minutes after the start without check-in: cancelled and one no-show recorded. */
  SEAT_NO_SHOW: "seat.no_show",
  /** The room was taken offline by a repair (M3) or a whole-room booking (M2); no no-show. */
  SEAT_CANCELLED_ROOM_REPAIR: "seat.cancelled_room_repair",
  SEAT_CANCELLED_ROOM_BOOKING: "seat.cancelled_room_booking",
  /** A manager retired the room or the seat; no no-show. */
  SEAT_CANCELLED_RETIRED: "seat.cancelled_retired",
  /** A manager changed the room's opening hours so they no longer cover it; no no-show. */
  SEAT_CANCELLED_HOURS_CHANGED: "seat.cancelled_hours_changed",
} as const satisfies Record<
  string,
  (typeof REPAIR_TEMPLATES)[number] | (typeof SEAT_TEMPLATES)[number]
>;
export type NotificationTemplate = (typeof NotificationTemplate)[keyof typeof NotificationTemplate];
export const NotificationTemplateSchema = z.enum([...REPAIR_TEMPLATES, ...SEAT_TEMPLATES]);

/** Data of the repair templates. */
export const NotificationDataSchema = z
  .object({ ticketId: z.string().trim().min(1).max(100) })
  .strict();

/** Data of the seat templates: what the student needs to recognise the reservation. */
export const SeatNoticeDataSchema = z
  .object({
    roomName: z.string().trim().min(1).max(100),
    seatCode: z.string().trim().min(1).max(20),
    /** The start as the student reads it, e.g. "12月23日 14:00", formatted by M1 in its zone. */
    startLabel: z.string().trim().min(1).max(40),
  })
  .strict();
export type SeatNoticeData = z.infer<typeof SeatNoticeDataSchema>;

const delivery = {
  eventKey: z.string().trim().min(1).max(200),
  recipientIds: z.array(z.string().trim().min(1).max(100)).min(1).max(100),
};

/**
 * Internal delivery request. `eventKey` is stable across retries of the same business event;
 * `data` must match the template's family.
 */
export const NotificationRequestSchema = z
  .union([
    z.object({ ...delivery, template: z.enum(REPAIR_TEMPLATES), data: NotificationDataSchema }),
    z.object({ ...delivery, template: z.enum(SEAT_TEMPLATES), data: SeatNoticeDataSchema }),
  ])
  .superRefine((value, context) => {
    const seen = new Set<string>();
    value.recipientIds.forEach((recipientId, index) => {
      if (seen.has(recipientId)) {
        context.addIssue({
          code: "custom",
          path: ["recipientIds", index],
          message: "recipientIds must be unique",
        });
      }
      seen.add(recipientId);
    });
  });
export type NotificationRequest = z.infer<typeof NotificationRequestSchema>;

export const NotificationDeliveryResultSchema = z.object({
  created: z.number().int().nonnegative(),
});
export type NotificationDeliveryResult = z.infer<typeof NotificationDeliveryResultSchema>;

export const NotificationDtoSchema = z.object({
  id: z.string(),
  template: NotificationTemplateSchema,
  title: z.string().min(1),
  body: z.string().min(1),
  readAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});
export type NotificationDto = z.infer<typeof NotificationDtoSchema>;

export const NotificationInboxSchema = z.object({
  items: z.array(NotificationDtoSchema),
  unreadCount: z.number().int().nonnegative(),
});
export type NotificationInbox = z.infer<typeof NotificationInboxSchema>;
