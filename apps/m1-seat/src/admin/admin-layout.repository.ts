import { Injectable } from "@nestjs/common";
import { deriveSegments } from "../seat-status/room-blocks";
import { SeatStatusRepository } from "../seat-status/seat-status.repository";
import type { Tx } from "./admin-rooms.repository";
import type { LayoutPlan, StoredOutlet, StoredSeat } from "./layout-plan";

/** Floor-plan writes of a layout save; always called inside AdminRoomsRepository.change. */
@Injectable()
export class AdminLayoutRepository {
  constructor(private readonly blocks: SeatStatusRepository) {}

  async stored(tx: Tx, roomId: string): Promise<{ seats: StoredSeat[]; outlets: StoredOutlet[] }> {
    const [seats, outlets, used] = await Promise.all([
      tx.seat.findMany({
        where: { roomId },
        select: { id: true, code: true, x: true, y: true, isActive: true },
      }),
      tx.powerOutlet.findMany({
        where: { roomId },
        select: { id: true, code: true, kind: true, x: true, y: true, range: true },
      }),
      tx.reservation.findMany({
        where: { roomId },
        distinct: ["seatId"],
        select: { seatId: true },
      }),
    ]);
    const reserved = new Set(used.map((r) => r.seatId));
    return { seats: seats.map((s) => ({ ...s, hasHistory: reserved.has(s.id) })), outlets };
  }

  /**
   * Applies the plan. Codes may pass between seats in one save (01 and 02 swapped), so renamed
   * seats and outlets first take a temporary code no real one can have (codes never contain
   * "~"); the per-room unique index then never sees two items with one code.
   */
  async apply(tx: Tx, roomId: string, plan: LayoutPlan): Promise<void> {
    if (plan.deleteSeatIds.length > 0) {
      await tx.seat.deleteMany({ where: { roomId, id: { in: plan.deleteSeatIds } } });
    }
    if (plan.deleteOutletIds.length > 0) {
      await tx.powerOutlet.deleteMany({ where: { roomId, id: { in: plan.deleteOutletIds } } });
    }
    for (const seat of plan.updateSeats.filter((s) => s.renamed)) {
      await tx.seat.update({ where: { id: seat.id }, data: { code: `~${seat.id}` } });
    }
    for (const outlet of plan.updateOutlets.filter((o) => o.renamed)) {
      await tx.powerOutlet.update({ where: { id: outlet.id }, data: { code: `~${outlet.id}` } });
    }
    for (const { id, renamed: _, ...fields } of plan.updateSeats) {
      await tx.seat.update({ where: { id }, data: fields });
    }
    for (const { id, renamed: _, ...fields } of plan.updateOutlets) {
      await tx.powerOutlet.update({ where: { id }, data: fields });
    }
    if (plan.createSeats.length > 0) {
      await tx.seat.createMany({ data: plan.createSeats.map((s) => ({ roomId, ...s })) });
    }
    if (plan.createOutlets.length > 0) {
      await tx.powerOutlet.createMany({ data: plan.createOutlets.map((o) => ({ roomId, ...o })) });
    }
  }

  /**
   * Seats added while a repair or a whole-room booking holds the room are held too (REQ-X-01,
   * REQ-X-02): the room's BLOCKED rows are derived again, now covering the new seats.
   */
  async holdNewSeats(tx: Tx, roomId: string, now: Date): Promise<void> {
    const active = await this.blocks.activeBlocks(tx, roomId);
    if (active.length === 0) return;
    await this.blocks.rewriteBlockedRows(tx, roomId, deriveSegments(active, now), now);
  }
}
