import { Module } from "@nestjs/common";
import { BookingsController } from "./bookings.controller";
import { BookingsRepository } from "./bookings.repository";
import { BookingsService } from "./bookings.service";
import { EXPIRY_SCAN_OPTIONS, ExpiryService } from "./expiry.service";
import { HttpRoomLookup } from "./http-room-lookup";
import { RoomLookupPort } from "./room-lookup.port";

@Module({
  controllers: [BookingsController],
  providers: [
    BookingsRepository,
    { provide: RoomLookupPort, useClass: HttpRoomLookup },
    BookingsService,
    {
      provide: EXPIRY_SCAN_OPTIONS,
      useValue: { intervalMs: Number(process.env.M2_EXPIRY_SCAN_INTERVAL_MS ?? 60_000) },
    },
    ExpiryService,
  ],
})
export class BookingsModule {}
