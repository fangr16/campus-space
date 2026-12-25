import { CurrentUser, Internal } from "@campus/auth";
import {
  type ApiResponse,
  type JwtPayload,
  type OccupancyQuery,
  OccupancyQuerySchema,
  type RoomDto,
  type RoomLookupV2,
  type RoomOccupancy,
  type RoomQuery,
  RoomQuerySchema,
  type RoomSeatsResponse,
  type SeatQuery,
  SeatQuerySchema,
} from "@campus/contracts";
import { ZodValidationPipe } from "@campus/nest-common";
import { Controller, Get, Param, Query } from "@nestjs/common";
import { RoomsService } from "./rooms.service";

/** Any authenticated user may browse rooms; visibility is narrowed by RoomsService. */
@Controller("rooms")
export class RoomsController {
  constructor(private readonly rooms: RoomsService) {}

  /** Internal master-data lookup for M2/M3; never trusts a caller-supplied user. */
  @Internal()
  @Get("internal/:id/lookup")
  lookup(@Param("id") id: string): Promise<RoomLookupV2> {
    return this.rooms.lookup(id);
  }

  /** GET /api/m1/rooms?building=&keyword=&from=&to=&page=&pageSize=: one page, total in meta. */
  @Get()
  list(
    @CurrentUser() user: JwtPayload,
    @Query(new ZodValidationPipe(RoomQuerySchema)) query: RoomQuery,
  ): Promise<ApiResponse<RoomDto[]>> {
    return this.rooms.listRooms(user, query);
  }

  /** GET /api/m1/rooms/buildings: the buildings of the rooms the caller may use. */
  @Get("buildings")
  buildings(@CurrentUser() user: JwtPayload): Promise<string[]> {
    return this.rooms.buildings(user);
  }

  /** GET /api/m1/rooms/:id/seats?hasPower=true&from=&to= */
  @Get(":id/seats")
  seats(
    @CurrentUser() user: JwtPayload,
    @Param("id") id: string,
    @Query(new ZodValidationPipe(SeatQuerySchema)) query: SeatQuery,
  ): Promise<RoomSeatsResponse> {
    return this.rooms.listSeats(user, id, query);
  }

  /** GET /api/m1/rooms/:id/occupancy?from=&to= free seats per slot, for the time bar. */
  @Get(":id/occupancy")
  occupancy(
    @CurrentUser() user: JwtPayload,
    @Param("id") id: string,
    @Query(new ZodValidationPipe(OccupancyQuerySchema)) query: OccupancyQuery,
  ): Promise<RoomOccupancy> {
    return this.rooms.occupancy(user, id, query);
  }
}
