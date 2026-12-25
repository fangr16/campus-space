import { Module } from "@nestjs/common";
import { SeatStatusController } from "./seat-status.controller";
import { SeatStatusRepository } from "./seat-status.repository";
import { SeatStatusService } from "./seat-status.service";

@Module({
  controllers: [SeatStatusController],
  providers: [SeatStatusService, SeatStatusRepository],
})
export class SeatStatusModule {}
