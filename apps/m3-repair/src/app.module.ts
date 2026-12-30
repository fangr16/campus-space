import { AuthModule, authOptionsFromEnv, PermissionsModule } from "@campus/auth";
import { CommonModule } from "@campus/nest-common";
import { Module } from "@nestjs/common";
import { ClockModule } from "./clock";
import { PrismaModule } from "./prisma/prisma.module";
import { PrismaService } from "./prisma/prisma.service";
import { NotifierModule } from "./tickets/notifier";
import { TicketsModule } from "./tickets/tickets.module";

export const SERVICE_NAME = "m3";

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
      PermissionsModule.forRoot(),
      ClockModule,
      NotifierModule,
      TicketsModule,
    ],
  })
  class AppModule {}
  return AppModule;
}
