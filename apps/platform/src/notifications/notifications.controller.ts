import { CurrentUser, Internal } from "@campus/auth";
import {
  type JwtPayload,
  type NotificationDeliveryResult,
  type NotificationDto,
  type NotificationInbox,
  type NotificationRequest,
  NotificationRequestSchema,
} from "@campus/contracts";
import { ZodValidationPipe } from "@campus/nest-common";
import { Body, Controller, Get, HttpCode, Param, Post } from "@nestjs/common";
import { NotificationsService } from "./notifications.service";

@Controller("notifications")
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  /** Internal service delivery; the event key makes retries idempotent. */
  @Internal()
  @Post("internal/send")
  @HttpCode(200)
  send(
    @Body(new ZodValidationPipe(NotificationRequestSchema)) body: NotificationRequest,
  ): Promise<NotificationDeliveryResult> {
    return this.notifications.send(body);
  }

  /** The caller's own inbox, newest first, with its unread count. */
  @Get()
  inbox(@CurrentUser() user: JwtPayload): Promise<NotificationInbox> {
    return this.notifications.inbox(user.sub);
  }

  /** Mark one of the caller's own unread messages as read. */
  @Post(":id/read")
  @HttpCode(200)
  markRead(@CurrentUser() user: JwtPayload, @Param("id") id: string): Promise<NotificationDto> {
    return this.notifications.markRead(user.sub, id);
  }
}
