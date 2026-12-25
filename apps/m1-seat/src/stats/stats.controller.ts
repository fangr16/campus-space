import {
  Permission,
  type RoomStats,
  type RoomStatsQuery,
  RoomStatsQuerySchema,
  type StatsOverview,
  type StatsQuery,
  StatsQuerySchema,
} from "@campus/contracts";
import { ZodValidationPipe } from "@campus/nest-common";
import { Controller, Get, Param, Query } from "@nestjs/common";
import { RequirePermission } from "../permissions/permission.guard";
import { StatsService } from "./stats.service";

/** Operations statistics (REQ-M1-08, TASK-083), for whoever holds "看运营统计" right now. */
@Controller("admin/stats")
@RequirePermission(Permission.M1_STATS_READ)
export class StatsController {
  constructor(private readonly stats: StatsService) {}

  /** GET /api/m1/admin/stats?from=&to=&building= */
  @Get()
  overview(
    @Query(new ZodValidationPipe(StatsQuerySchema)) query: StatsQuery,
  ): Promise<StatsOverview> {
    return this.stats.overview(query);
  }

  /** GET /api/m1/admin/stats/rooms/:id?from=&to= */
  @Get("rooms/:id")
  room(
    @Param("id") id: string,
    @Query(new ZodValidationPipe(RoomStatsQuerySchema)) query: RoomStatsQuery,
  ): Promise<RoomStats> {
    return this.stats.room(id, query);
  }
}
