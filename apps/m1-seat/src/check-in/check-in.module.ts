import { Module } from "@nestjs/common";
import { CheckInController } from "./check-in.controller";
import { CheckInRepository } from "./check-in.repository";
import { CheckInService } from "./check-in.service";

@Module({
  controllers: [CheckInController],
  providers: [CheckInService, CheckInRepository],
})
export class CheckInModule {}
