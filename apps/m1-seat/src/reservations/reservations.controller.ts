import { CurrentUser, RequirePermission } from "@campus/auth";
import {
  type CreateReservationRequest,
  CreateReservationRequestSchema,
  type JwtPayload,
  type MyReservationsQuery,
  MyReservationsQuerySchema,
  type NextSlot,
  type NextSlotQuery,
  NextSlotQuerySchema,
  Permission,
  type ReservationDto,
} from "@campus/contracts";
import { ZodValidationPipe } from "@campus/nest-common";
import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from "@nestjs/common";
import { ReservationsService } from "./reservations.service";

/**
 * Booking needs `m1.reservation.create` (REQ-X-07); one's own reservations need nothing more.
 * Visibility of the room is enforced by the service.
 */
@Controller("reservations")
export class ReservationsController {
  constructor(private readonly reservations: ReservationsService) {}

  /** POST /api/m1/reservations  { seatId, from, to } */
  @RequirePermission(Permission.M1_RESERVATION_CREATE)
  @Post()
  @HttpCode(201)
  create(
    @CurrentUser() user: JwtPayload,
    @Body(new ZodValidationPipe(CreateReservationRequestSchema)) body: CreateReservationRequest,
  ): Promise<ReservationDto> {
    return this.reservations.create(user, body);
  }

  /** GET /api/m1/reservations/me?limit=&before=&beforeId=: latest first, older ones on request. */
  @Get("me")
  mine(
    @CurrentUser() user: JwtPayload,
    @Query(new ZodValidationPipe(MyReservationsQuerySchema)) query: MyReservationsQuery,
  ): Promise<ReservationDto[]> {
    return this.reservations.listMine(user, query);
  }

  /** GET /api/m1/reservations/next-slot?seatId=&minutes= the earliest window for "再约". */
  @Get("next-slot")
  nextSlot(
    @CurrentUser() user: JwtPayload,
    @Query(new ZodValidationPipe(NextSlotQuerySchema)) query: NextSlotQuery,
  ): Promise<NextSlot> {
    return this.reservations.nextSlot(user, query);
  }

  /** DELETE /api/m1/reservations/:id (own reservation, until its check-in closes) */
  @Delete(":id")
  @HttpCode(200)
  cancel(@CurrentUser() user: JwtPayload, @Param("id") id: string): Promise<ReservationDto> {
    return this.reservations.cancel(user, id);
  }
}
