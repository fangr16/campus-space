import { AuthModule, authOptionsFromEnv, PermissionsModule } from "@campus/auth";
import { CommonModule } from "@campus/nest-common";
import { Module } from "@nestjs/common";
import { BookingsModule } from "./bookings/bookings.module";
import { ClockModule } from "./clock";
import { PrismaModule } from "./prisma/prisma.module";
import { PrismaService } from "./prisma/prisma.service";

export const SERVICE_NAME = "m2";

/** Root module; integration tests pass explicit auth options instead of reading the env. */
export function createAppModule(options = authOptionsFromEnv()) {
  @Module({
    imports: [
      PrismaModule,
      ClockModule,
      BookingsModule,
      CommonModule.forRoot({
        service: SERVICE_NAME,
        health: {
          inject: [PrismaService],
          build: (prisma: PrismaService) => [() => prisma.ping()],
        },
      }),
      AuthModule.forRoot(options),
      PermissionsModule.forRoot(),
    ],
  })
  class AppModule {}
  return AppModule;
}
