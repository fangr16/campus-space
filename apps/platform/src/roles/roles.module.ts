import { Module } from "@nestjs/common";
import { MyPermissionsController, RolesController, UserRolesController } from "./roles.controller";
import { RolesRepository } from "./roles.repository";
import { RolesService } from "./roles.service";

/** Role and permission management (TASK-040). */
@Module({
  controllers: [RolesController, UserRolesController, MyPermissionsController],
  providers: [RolesRepository, RolesService],
})
export class RolesModule {}
