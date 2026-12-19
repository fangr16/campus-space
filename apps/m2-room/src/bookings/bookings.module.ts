import { Module } from "@nestjs/common";
import { BookingsController } from "./bookings.controller";
import { BookingsRepository } from "./bookings.repository";
import { BookingsService } from "./bookings.service";
import { HttpRoomLookup } from "./http-room-lookup";
import { RoomLookupPort } from "./room-lookup.port";

@Module({
  controllers: [BookingsController],
  providers: [
    BookingsRepository,
    { provide: RoomLookupPort, useClass: HttpRoomLookup },
    BookingsService,
  ],
})
export class BookingsModule {}
