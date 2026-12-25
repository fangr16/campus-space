import { Module } from "@nestjs/common";
import { RoleManagerGuard } from "./role-manager.guard";
import { RolesController, UserRolesController } from "./roles.controller";
import { RolesRepository } from "./roles.repository";
import { RolesService } from "./roles.service";

/** Role and permission management (TASK-040). */
@Module({
  controllers: [RolesController, UserRolesController],
  providers: [RolesRepository, RolesService, RoleManagerGuard],
})
export class RolesModule {}
