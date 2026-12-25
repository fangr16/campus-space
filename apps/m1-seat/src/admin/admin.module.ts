import { Module } from "@nestjs/common";
import { SeatStatusModule } from "../seat-status/seat-status.module";
import { SettingsModule } from "../settings/settings.module";
import { AdminLayoutRepository } from "./admin-layout.repository";
import { AdminRoomsController } from "./admin-rooms.controller";
import { AdminRoomsRepository } from "./admin-rooms.repository";
import { AdminRoomsService } from "./admin-rooms.service";
import { AdminViolationsController } from "./admin-violations.controller";
import { AdminViolationsRepository } from "./admin-violations.repository";
import { AdminViolationsService } from "./admin-violations.service";

/** M1 management endpoints under /api/m1/admin (TASK-014). */
@Module({
  imports: [SettingsModule, SeatStatusModule],
  controllers: [AdminRoomsController, AdminViolationsController],
  providers: [
    AdminRoomsService,
    AdminRoomsRepository,
    AdminLayoutRepository,
    AdminViolationsService,
    AdminViolationsRepository,
  ],
})
export class AdminModule {}
