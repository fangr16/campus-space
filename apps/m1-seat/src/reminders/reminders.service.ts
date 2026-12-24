import { VIOLATION_WINDOW_DAYS, type ViolationSummary } from "@campus/contracts";
import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import { CLOCK, type Clock } from "../clock";
import { SettingsService } from "../settings/settings.service";
import {
  NOTIFIER,
  NotificationRefusedError,
  NotificationRejectedError,
  type Notifier,
} from "./notifier";
import { availabilityGap, isSeatNotice, isStale, startLabel } from "./reminder-rules";
import type { PendingNotice } from "./reminders.repository";
import { RemindersRepository } from "./reminders.repository";

export const REMINDER_SCAN_OPTIONS = Symbol("REMINDER_SCAN_OPTIONS");
export interface ReminderScanOptions {
  /** Milliseconds between scans; 0 turns the timer off (tests, manual scans). */
  intervalMs: number;
}

export interface ScanResult {
  queued: number;
  cancelled: number;
  sent: number;
  dropped: number;
  failed: number;
}

/** Notices handed to D-3 per scan; the rest wait for the next one. */
const DELIVERY_BATCH = 100;
const DAY_MS = 86_400_000;
/** A notice D-3 has not taken within a day is dropped and logged, whatever the reason. */
export const NOTICE_TTL_MS = DAY_MS;

type Delivery = Pick<ScanResult, "sent" | "dropped" | "failed">;
/** What became of one notice; `rejected` and `unavailable` both count as failed. */
type Outcome = "sent" | "dropped" | "rejected" | "unavailable";

/**
 * REQ-M1-06 on a timer: every scan queues the reminders that are due, cancels no-shows, then
 * delivers queued notices to the message center. Safe to run on several instances at once:
 * queueing skips duplicates, cancellation re-checks the row and D-3 drops repeated event keys.
 */
@Injectable()
export class RemindersService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RemindersService.name);
  private timer?: ReturnType<typeof setInterval>;
  private scanning = false;

  constructor(
    private readonly repository: RemindersRepository,
    private readonly settings: SettingsService,
    @Inject(NOTIFIER) private readonly notifier: Notifier,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(REMINDER_SCAN_OPTIONS) private readonly options: ReminderScanOptions,
  ) {}

  onModuleInit(): void {
    const { intervalMs } = this.options;
    if (!Number.isSafeInteger(intervalMs) || intervalMs < 0 || intervalMs > 2_147_483_647) {
      throw new Error("invalid M1_REMINDER_SCAN_INTERVAL_MS");
    }
    if (intervalMs === 0) return;
    this.timer = setInterval(() => this.tick(), intervalMs);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /**
   * One pass at the clock's now. Each step runs even when an earlier one failed, so a broken
   * reminder query cannot stop cancellations or delivery; failures are logged and retried by the
   * next scan.
   */
  async scan(): Promise<ScanResult> {
    const now = this.clock.now();
    const watchedSince = await this.repository.recordScan(
      now,
      availabilityGap(this.options.intervalMs),
    );
    const queued = await this.step("queue reminders", 0, () => this.repository.queueReminders(now));
    const cancelled = await this.step("cancel no-shows", 0, () =>
      this.cancelNoShows(now, watchedSince),
    );
    const delivery = await this.step("deliver notices", { sent: 0, dropped: 0, failed: 0 }, () =>
      this.deliver(now),
    );
    const result = { queued, cancelled, ...delivery };
    if (Object.values(result).some((n) => n > 0)) {
      this.logger.log(`reminder scan ${JSON.stringify(result)}`);
    }
    return result;
  }

  /** The caller's no-shows in the last 30 days; shown to them, never used to refuse a booking. */
  async violationSummary(userId: string): Promise<ViolationSummary> {
    const since = new Date(this.clock.now().getTime() - VIOLATION_WINDOW_DAYS * DAY_MS);
    const count = await this.repository.countViolations(userId, since);
    return { count, days: VIOLATION_WINDOW_DAYS };
  }

  private async step<T>(name: string, fallback: T, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error: unknown) {
      this.logger.error(
        `reminder scan: ${name} failed`,
        error instanceof Error ? error.stack : error,
      );
      return fallback;
    }
  }

  /** One reservation that fails to cancel is logged and skipped; the rest still go through. */
  private async cancelNoShows(now: Date, watchedSince: Date): Promise<number> {
    let cancelled = 0;
    for (const { id, userId } of await this.repository.noShowCandidates(now, watchedSince)) {
      try {
        if (await this.repository.cancelNoShow(id, userId, now)) cancelled += 1;
      } catch (error: unknown) {
        this.logger.error(
          `no-show ${id} not cancelled`,
          error instanceof Error ? error.stack : error,
        );
      }
    }
    return cancelled;
  }

  private tick(): void {
    if (this.scanning) return;
    this.scanning = true;
    void this.scan()
      .catch((error: unknown) => {
        this.logger.error("reminder scan failed", error instanceof Error ? error.stack : error);
      })
      .finally(() => {
        this.scanning = false;
      });
  }

  /**
   * Hands queued notices to D-3, least-tried first. A notice is dropped when it no longer applies,
   * cannot fit its template, or has waited longer than NOTICE_TTL_MS. A D-3 rejection is retried
   * on later scans, in case D-3 is older than M1; an outage stops the round, so the rest wait for
   * the next scan instead of each waiting for a timeout.
   */
  private async deliver(now: Date): Promise<Delivery> {
    const result: Delivery = { sent: 0, dropped: 0, failed: 0 };
    const notices = await this.repository.pendingNotices(DELIVERY_BATCH);
    if (notices.length === 0) return result;
    const { timezone } = await this.settings.getReservationSettings();
    for (const notice of notices) {
      const outcome = await this.deliverOne(notice, timezone, now);
      if (outcome === "sent" || outcome === "dropped") {
        result[outcome] += 1;
        continue;
      }
      result.failed += 1;
      if (outcome === "unavailable") break;
    }
    return result;
  }

  private async deliverOne(notice: PendingNotice, timeZone: string, now: Date): Promise<Outcome> {
    const { kind } = notice;
    const expired = now.getTime() - notice.createdAt.getTime() > NOTICE_TTL_MS;
    if (!isSeatNotice(kind) || isStale(kind, notice.subject, now) || expired) {
      if (expired) this.logger.error(`notice ${notice.id} dropped after a day undelivered`);
      await this.repository.markDropped(notice.id, now);
      return "dropped";
    }
    try {
      await this.notifier.send({
        eventKey: `m1:${notice.reservationId}:${kind}`,
        template: kind,
        recipientIds: [notice.userId],
        data: {
          roomName: notice.roomName,
          seatCode: notice.seatCode,
          startLabel: startLabel(notice.subject.from, timeZone),
        },
      });
      await this.repository.markSent(notice.id, now);
      return "sent";
    } catch (error: unknown) {
      const reason = error instanceof Error ? error.message : String(error);
      if (error instanceof NotificationRefusedError) {
        this.logger.error(`notice ${notice.id} dropped: ${reason}`);
        await this.repository.markDropped(notice.id, now);
        return "dropped";
      }
      this.logger.warn(`notice ${notice.id} waits for the next scan: ${reason}`);
      await this.repository.recordFailure(notice.id);
      return error instanceof NotificationRejectedError ? "rejected" : "unavailable";
    }
  }
}
