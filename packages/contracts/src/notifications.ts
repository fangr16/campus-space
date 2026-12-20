import { z } from "zod";

/** Single-channel in-app templates owned by D. Callers choose a key, never raw content. */
export const NotificationTemplate = {
  REPAIR_SLA_ESCALATED: "repair.sla_escalated",
  REPAIR_SLA_REWORK_REMINDER: "repair.sla_rework_reminder",
} as const;
export type NotificationTemplate = (typeof NotificationTemplate)[keyof typeof NotificationTemplate];
export const NotificationTemplateSchema = z.enum(
  Object.values(NotificationTemplate) as [NotificationTemplate, ...NotificationTemplate[]],
);

export const NotificationDataSchema = z
  .object({ ticketId: z.string().trim().min(1).max(100) })
  .strict();

/** Internal delivery request. `eventKey` is stable across retries of the same business event. */
export const NotificationRequestSchema = z
  .object({
    eventKey: z.string().trim().min(1).max(200),
    template: NotificationTemplateSchema,
    recipientIds: z.array(z.string().trim().min(1).max(100)).min(1).max(100),
    data: NotificationDataSchema,
  })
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
