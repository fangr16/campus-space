import { CurrentUser } from "@campus/auth";
import {
  type CheckInRequest,
  CheckInRequestSchema,
  type JwtPayload,
  type ReservationDto,
  type RoomScreen,
  SCREEN_KEY_HEADER,
} from "@campus/contracts";
import { Public, ZodValidationPipe } from "@campus/nest-common";
import { Body, Controller, Get, Headers, HttpCode, Param, Post } from "@nestjs/common";
import { CheckInService } from "./check-in.service";

@Controller()
export class CheckInController {
  constructor(private readonly checkIns: CheckInService) {}

  /** POST /api/m1/reservations/:id/check-in with the code from the classroom screen. */
  @Post("reservations/:id/check-in")
  @HttpCode(200)
  checkIn(
    @CurrentUser() user: JwtPayload,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(CheckInRequestSchema)) body: CheckInRequest,
  ): Promise<ReservationDto> {
    return this.checkIns.checkIn(user, id, body.code);
  }

  /**
   * GET /api/m1/screens/:roomId for the classroom screen. Public: the screen has no user
   * session, it proves itself with the room's screen key in the x-screen-key header.
   */
  @Public()
  @Get("screens/:roomId")
  screen(
    @Param("roomId") roomId: string,
    @Headers(SCREEN_KEY_HEADER) key: string | undefined,
  ): Promise<RoomScreen> {
    return this.checkIns.screen(roomId, key);
  }
}
