import { AuthModule, authOptionsFromEnv } from "@campus/auth";
import { CommonModule } from "@campus/nest-common";
import { Module } from "@nestjs/common";
import { AdminModule } from "./admin/admin.module";
import { CheckInModule } from "./check-in/check-in.module";
import { ClockModule } from "./clock";
import { PermissionsModule } from "./permissions/permissions.module";
import { PrismaModule } from "./prisma/prisma.module";
import { PrismaService } from "./prisma/prisma.service";
import { RemindersModule } from "./reminders/reminders.module";
import { ReservationsModule } from "./reservations/reservations.module";
import { RoomsModule } from "./rooms/rooms.module";
import { SeatStatusModule } from "./seat-status/seat-status.module";
import { SettingsModule } from "./settings/settings.module";
import { StatsModule } from "./stats/stats.module";

export const SERVICE_NAME = "m1";

/** Root module; integration tests pass explicit auth options instead of reading the env. */
export function createAppModule(options = authOptionsFromEnv()) {
  @Module({
    imports: [
      PrismaModule,
      CommonModule.forRoot({
        service: SERVICE_NAME,
        health: {
          inject: [PrismaService],
          build: (prisma: PrismaService) => [() => prisma.ping()],
        },
      }),
      AuthModule.forRoot(options),
      ClockModule,
      PermissionsModule,
      RoomsModule,
      SettingsModule,
      ReservationsModule,
      SeatStatusModule,
      CheckInModule,
      RemindersModule,
      AdminModule,
      StatsModule,
    ],
  })
  class AppModule {}
  return AppModule;
}
