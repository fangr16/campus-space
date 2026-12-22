import { Module } from "@nestjs/common";
import { BookingsController } from "./bookings.controller";
import { BookingsRepository } from "./bookings.repository";
import { BookingsService } from "./bookings.service";
import { EXPIRY_SCAN_OPTIONS, ExpiryService } from "./expiry.service";
import { HttpRoomLookup } from "./http-room-lookup";
import { HttpSeatBlocker } from "./http-seat-blocker";
import { RoomLookupPort } from "./room-lookup.port";
import { SeatBlocker } from "./seat-blocker";

@Module({
  controllers: [BookingsController],
  providers: [
    BookingsRepository,
    { provide: RoomLookupPort, useClass: HttpRoomLookup },
    { provide: SeatBlocker, useClass: HttpSeatBlocker },
    BookingsService,
    {
      provide: EXPIRY_SCAN_OPTIONS,
      useValue: { intervalMs: Number(process.env.M2_EXPIRY_SCAN_INTERVAL_MS ?? 60_000) },
    },
    ExpiryService,
  ],
})
export class BookingsModule {}
