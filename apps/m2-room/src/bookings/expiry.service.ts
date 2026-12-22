import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import { CLOCK, type Clock } from "../clock";
import { canTransition } from "./booking-status";
import { BookingsRepository } from "./bookings.repository";

export const EXPIRY_SCAN_OPTIONS = Symbol("EXPIRY_SCAN_OPTIONS");
export interface ExpiryScanOptions {
  intervalMs: number;
}

@Injectable()
export class ExpiryService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ExpiryService.name);
  private timer?: ReturnType<typeof setInterval>;
  private scanning = false;

  constructor(
    private readonly bookings: BookingsRepository,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(EXPIRY_SCAN_OPTIONS) private readonly options: ExpiryScanOptions,
  ) {}

  onModuleInit(): void {
    const { intervalMs } = this.options;
    if (!Number.isSafeInteger(intervalMs) || intervalMs < 0 || intervalMs > 2_147_483_647) {
      throw new Error("invalid M2_EXPIRY_SCAN_INTERVAL_MS");
    }
    if (intervalMs === 0) return;
    this.timer = setInterval(() => {
      if (this.scanning) return;
      this.scanning = true;
      void this.scan()
        .catch((error: unknown) => {
          this.logger.error(
            "expiry scan failed",
            error instanceof Error ? error.stack : String(error),
          );
        })
        .finally(() => {
          this.scanning = false;
        });
    }, intervalMs);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async scan(): Promise<number> {
    if (!canTransition("PENDING", "EXPIRED")) throw new Error("invalid expiry transition");
    const count = await this.bookings.expirePending(this.clock.now());
    this.logger.log(`expiry scan processed ${count} bookings`);
    return count;
  }
}
