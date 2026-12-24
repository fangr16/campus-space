import { Module } from "@nestjs/common";
import { SettingsModule } from "../settings/settings.module";
import { HttpNotifier, NOTIFIER } from "./notifier";
import { RemindersRepository } from "./reminders.repository";
import { REMINDER_SCAN_OPTIONS, RemindersService } from "./reminders.service";
import { ViolationsController } from "./violations.controller";

const DEFAULT_INTERVAL_MS = 60_000;

/** An unset or blank variable means the default; "0" turns the scan off. */
export function intervalFromEnv(raw: string | undefined): number {
  return raw === undefined || raw.trim() === "" ? DEFAULT_INTERVAL_MS : Number(raw);
}

@Module({
  imports: [SettingsModule],
  controllers: [ViolationsController],
  providers: [
    RemindersRepository,
    RemindersService,
    { provide: NOTIFIER, useClass: HttpNotifier },
    {
      provide: REMINDER_SCAN_OPTIONS,
      useFactory: () => ({ intervalMs: intervalFromEnv(process.env.M1_REMINDER_SCAN_INTERVAL_MS) }),
    },
  ],
})
export class RemindersModule {}
