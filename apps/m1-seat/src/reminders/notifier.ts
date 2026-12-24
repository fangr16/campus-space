import { AUTH_OPTIONS, type AuthOptions } from "@campus/auth";
import {
  INTERNAL_TOKEN_HEADER,
  NotificationDeliveryResultSchema,
  type NotificationRequest,
  NotificationRequestSchema,
} from "@campus/contracts";
import { Inject, Injectable } from "@nestjs/common";
import { z } from "zod";

/** Injection token for the port to the D-3 message center. */
export const NOTIFIER = Symbol("NOTIFIER");

export interface Notifier {
  /** Resolves once D-3 has stored the message; D-3 drops replays of the same `eventKey`. */
  send(request: NotificationRequest): Promise<void>;
}

/** The message does not fit its template; M1 can tell without asking D-3, so it never will. */
export class NotificationRefusedError extends Error {}

/**
 * D-3 answered 400 or 422. Usually the message is wrong, but a D-3 that is older than this M1
 * (deployed later) refuses templates it does not know yet, so the caller keeps the message for
 * a while instead of giving up at once.
 */
export class NotificationRejectedError extends Error {}

/** D-3 could not be reached or failed; the same request may succeed later. */
export class NotifierUnavailableError extends Error {}

const SEND_PATH = "/api/platform/notifications/internal/send";
const SEND_TIMEOUT_MS = 3000;
const ENVELOPE = z.object({ success: z.literal(true), data: NotificationDeliveryResultSchema });

/**
 * Sends through D-3's internal endpoint with the service token (REQ-X-04). A 400 or 422 is a
 * verdict on the message; a wrong token, a wrong address or a server error is a configuration
 * or outage problem and is reported as unavailable.
 */
@Injectable()
export class HttpNotifier implements Notifier {
  constructor(@Inject(AUTH_OPTIONS) private readonly auth: AuthOptions) {}

  async send(request: NotificationRequest): Promise<void> {
    const body = NotificationRequestSchema.safeParse(request);
    if (!body.success) throw new NotificationRefusedError("the message does not fit its template");
    const base = process.env.PLATFORM_BASE_URL;
    if (!base) throw new NotifierUnavailableError("PLATFORM_BASE_URL is not configured");
    let response: Response;
    try {
      response = await fetch(`${base}${SEND_PATH}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          [INTERNAL_TOKEN_HEADER]: this.auth.internalToken,
        },
        body: JSON.stringify(body.data),
        // Never follow a redirect: it would carry the internal token to another address.
        redirect: "error",
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
    } catch {
      throw new NotifierUnavailableError("the message center cannot be reached");
    }
    if (response.status === 400 || response.status === 422) {
      throw new NotificationRejectedError(`the message center refused it (${response.status})`);
    }
    if (!response.ok) {
      throw new NotifierUnavailableError(`the message center answered ${response.status}`);
    }
    const json: unknown = await response.json().catch(() => null);
    if (!ENVELOPE.safeParse(json).success) {
      throw new NotifierUnavailableError("the message center answered in an unknown shape");
    }
  }
}
