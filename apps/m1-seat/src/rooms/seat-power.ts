import { isCoveredBy, type PowerOutletDto, type SeatDto } from "@campus/contracts";

// The coverage rule lives in contracts so the management editor previews exactly this.
export { type GridPoint, isCoveredBy, squaredDistance } from "@campus/contracts";

/** Returns new seat objects whose hasPowerOutlet is derived from the room's outlets. */
export function withDerivedPower(
  seats: ReadonlyArray<SeatDto>,
  outlets: ReadonlyArray<PowerOutletDto>,
): SeatDto[] {
  return seats.map((seat) => ({
    ...seat,
    hasPowerOutlet: outlets.some((outlet) => isCoveredBy(seat, outlet)),
  }));
}
