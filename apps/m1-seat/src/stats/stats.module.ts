import { Module } from "@nestjs/common";
import { SettingsModule } from "../settings/settings.module";
import { StatsController } from "./stats.controller";
import { StatsRepository } from "./stats.repository";
import { StatsService } from "./stats.service";

/** Operations statistics under /api/m1/admin/stats (REQ-M1-08, TASK-083). */
@Module({
  imports: [SettingsModule],
  controllers: [StatsController],
  providers: [StatsService, StatsRepository],
})
export class StatsModule {}
