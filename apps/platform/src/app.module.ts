import { AuthModule, authOptionsFromEnv, PermissionsModule } from "@campus/auth";
import { CommonModule } from "@campus/nest-common";
import { Module } from "@nestjs/common";
import { PlatformAuthModule } from "./auth/auth.module";
import { NotificationsModule } from "./notifications/notifications.module";
import { PrismaModule } from "./prisma/prisma.module";
import { PrismaService } from "./prisma/prisma.service";
import { RolesModule } from "./roles/roles.module";
import { RolesRepository } from "./roles/roles.repository";
import { UsersModule } from "./users/users.module";

export const SERVICE_NAME = "platform";

/**
 * Root module. `createAppModule` exists so integration tests can build the same graph with
 * explicit auth options instead of reading the process environment.
 */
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
      // Platform holds the roles itself, so it answers permission checks from its own database.
      PermissionsModule.forRoot({ client: RolesRepository }),
      UsersModule,
      PlatformAuthModule,
      NotificationsModule,
      RolesModule,
    ],
  })
  class AppModule {}
  return AppModule;
}
