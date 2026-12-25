import { Internal } from "@campus/auth";
import {
  type RoomBlockRequest,
  RoomBlockRequestSchema,
  type RoomBlockResult,
  type RoomReleaseRequest,
  RoomReleaseRequestSchema,
} from "@campus/contracts";
import { ZodValidationPipe } from "@campus/nest-common";
import { Body, Controller, HttpCode, Post } from "@nestjs/common";
import { SeatStatusService } from "./seat-status.service";

/** Internal endpoints M2 and M3 call with the service token; users can never reach them. */
@Controller("seat-status")
export class SeatStatusController {
  constructor(private readonly seatStatus: SeatStatusService) {}

  /** POST /api/m1/seat-status/block: take every seat of a room offline for [from, to). */
  @Internal()
  @Post("block")
  @HttpCode(200)
  block(
    @Body(new ZodValidationPipe(RoomBlockRequestSchema)) body: RoomBlockRequest,
  ): Promise<RoomBlockResult> {
    return this.seatStatus.block(body);
  }

  /** POST /api/m1/seat-status/release: end a block; unknown blocks affect 0 seats. */
  @Internal()
  @Post("release")
  @HttpCode(200)
  release(
    @Body(new ZodValidationPipe(RoomReleaseRequestSchema)) body: RoomReleaseRequest,
  ): Promise<RoomBlockResult> {
    return this.seatStatus.release(body);
  }
}
