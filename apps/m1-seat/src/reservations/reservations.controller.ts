import { CurrentUser } from "@campus/auth";
import {
  type CreateReservationRequest,
  CreateReservationRequestSchema,
  type JwtPayload,
  type MyReservationsQuery,
  MyReservationsQuerySchema,
  type NextSlot,
  type NextSlotQuery,
  NextSlotQuerySchema,
  type ReservationDto,
} from "@campus/contracts";
import { ZodValidationPipe } from "@campus/nest-common";
import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from "@nestjs/common";
import { ReservationsService } from "./reservations.service";

/** Any signed-in user may reserve; visibility of the room is enforced by the service. */
@Controller("reservations")
export class ReservationsController {
  constructor(private readonly reservations: ReservationsService) {}

  /** POST /api/m1/reservations  { seatId, from, to } */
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
