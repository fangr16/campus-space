import { RequirePermission } from "@campus/auth";
import {
  type AdminRoom,
  type AdminRoomChange,
  type AdminRoomDetail,
  type HoursImpact,
  type HoursImpactQuery,
  HoursImpactQuerySchema,
  Permission,
  type RoomInput,
  RoomInputSchema,
  type RoomLayoutRequest,
  RoomLayoutRequestSchema,
  type RoomVersionRequest,
  RoomVersionRequestSchema,
  type ScreenLink,
  type UpdateRoomRequest,
  UpdateRoomRequestSchema,
} from "@campus/contracts";
import { ZodValidationPipe } from "@campus/nest-common";
import { Body, Controller, Get, Header, HttpCode, Param, Post, Put, Query } from "@nestjs/common";
import { AdminRoomsService } from "./admin-rooms.service";

/** Room management (TASK-014), for whoever holds "管理自习室" right now (TASK-040). */
@Controller("admin/rooms")
// Reading rooms serves whoever edits any part of them; each change needs its own permission.
@RequirePermission(
  Permission.M1_ROOM_MANAGE,
  Permission.M1_LAYOUT_MANAGE,
  Permission.M1_SCREEN_MANAGE,
)
export class AdminRoomsController {
  constructor(private readonly rooms: AdminRoomsService) {}

  /**
   * GET /api/m1/admin/rooms: every room, retired ones last. Who reviews violations needs the
   * list too, to pick a room.
   */
  @RequirePermission(
    Permission.M1_ROOM_MANAGE,
    Permission.M1_LAYOUT_MANAGE,
    Permission.M1_SCREEN_MANAGE,
    Permission.M1_VIOLATION_READ,
    Permission.M1_VIOLATION_VOID,
  )
  @Get()
  list(): Promise<AdminRoom[]> {
    return this.rooms.list();
  }

  /** POST /api/m1/admin/rooms */
  @RequirePermission(Permission.M1_ROOM_MANAGE)
  @Post()
  create(@Body(new ZodValidationPipe(RoomInputSchema)) body: RoomInput): Promise<AdminRoomChange> {
    return this.rooms.create(body);
  }

  /** GET /api/m1/admin/rooms/:id: the room with every seat, outlet and upcoming booking count. */
  @Get(":id")
  detail(@Param("id") id: string): Promise<AdminRoomDetail> {
    return this.rooms.detail(id);
  }

  /** GET /api/m1/admin/rooms/:id/hours-impact?openFrom=&openTo=: what new hours would cancel. */
  @RequirePermission(Permission.M1_ROOM_MANAGE)
  @Get(":id/hours-impact")
  hoursImpact(
    @Param("id") id: string,
    @Query(new ZodValidationPipe(HoursImpactQuerySchema)) query: HoursImpactQuery,
  ): Promise<HoursImpact> {
    return this.rooms.hoursImpact(id, query);
  }

  /** PUT /api/m1/admin/rooms/:id  { version, ...room } */
  @RequirePermission(Permission.M1_ROOM_MANAGE)
  @Put(":id")
  update(
    @Param("id") id: string,
    @Body(new ZodValidationPipe(UpdateRoomRequestSchema)) body: UpdateRoomRequest,
  ): Promise<AdminRoomChange> {
    return this.rooms.update(id, body);
  }

  /** PUT /api/m1/admin/rooms/:id/layout  { version, seats, outlets } */
  @RequirePermission(Permission.M1_LAYOUT_MANAGE)
  @Put(":id/layout")
  layout(
    @Param("id") id: string,
    @Body(new ZodValidationPipe(RoomLayoutRequestSchema)) body: RoomLayoutRequest,
  ): Promise<AdminRoomChange> {
    return this.rooms.saveLayout(id, body);
  }

  /** POST /api/m1/admin/rooms/:id/screen: a new screen link; the answer holds its only copy. */
  @RequirePermission(Permission.M1_SCREEN_MANAGE)
  @Post(":id/screen")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  screen(@Param("id") id: string): Promise<ScreenLink> {
    return this.rooms.issueScreen(id);
  }

  /** POST /api/m1/admin/rooms/:id/retire  { version } */
  @RequirePermission(Permission.M1_ROOM_MANAGE)
  @Post(":id/retire")
  @HttpCode(200)
  retire(
    @Param("id") id: string,
    @Body(new ZodValidationPipe(RoomVersionRequestSchema)) body: RoomVersionRequest,
  ): Promise<AdminRoomChange> {
    return this.rooms.retire(id, body.version);
  }

  /** POST /api/m1/admin/rooms/:id/restore  { version } */
  @RequirePermission(Permission.M1_ROOM_MANAGE)
  @Post(":id/restore")
  @HttpCode(200)
  restore(
    @Param("id") id: string,
    @Body(new ZodValidationPipe(RoomVersionRequestSchema)) body: RoomVersionRequest,
  ): Promise<AdminRoomChange> {
    return this.rooms.restore(id, body.version);
  }
}
