import { ReservationCancelReason, SeatBlockRule } from "@campus/contracts";

/** Sources that may take a whole room offline; M1's own reservations never do. */
export type BlockSource = "M2_ROOM_BOOKING" | "M3_REPAIR";

/** A whole-room block requested by another module and not yet released. */
export interface ActiveBlock {
  source: BlockSource;
  refId: string;
  from: Date;
  to: Date;
}

/** One stretch of time during which every seat of the room is held by a single block. */
export interface BlockSegment {
  source: BlockSource;
  refId: string;
  from: Date;
  to: Date;
}

/** Where blocks overlap, a repair wins over a whole-room booking (REQ-X-06). */
const PRIORITY: Record<BlockSource, number> = { M3_REPAIR: 0, M2_ROOM_BOOKING: 1 };

function winner(a: ActiveBlock, b: ActiveBlock): ActiveBlock {
  const byPriority = PRIORITY[a.source] - PRIORITY[b.source];
  if (byPriority !== 0) return byPriority < 0 ? a : b;
  if (a.from.getTime() !== b.from.getTime()) return a.from < b.from ? a : b;
  return a.refId <= b.refId ? a : b;
}

/**
 * Turns possibly overlapping blocks into disjoint segments from `now` on, which is what the
 * seat_statuses table can hold (its exclusion constraint forbids overlaps on a seat). The past
 * is left alone so earlier rows stay as history. Output does not depend on input order.
 */
export function deriveSegments(blocks: readonly ActiveBlock[], now: Date): BlockSegment[] {
  const live = blocks.filter((block) => block.to > now);
  const edges = [
    ...new Set(live.flatMap((b) => [Math.max(b.from.getTime(), now.getTime()), b.to.getTime()])),
  ].sort((a, b) => a - b);
  const segments: BlockSegment[] = [];
  for (let i = 0; i < edges.length - 1; i++) {
    const start = edges[i] as number;
    const end = edges[i + 1] as number;
    const covering = live.filter((b) => b.from.getTime() <= start && b.to.getTime() >= end);
    if (covering.length === 0) continue;
    const top = covering.reduce(winner);
    const last = segments.at(-1);
    if (
      last &&
      last.source === top.source &&
      last.refId === top.refId &&
      last.to.getTime() === start
    ) {
      last.to = new Date(end);
    } else {
      segments.push({
        source: top.source,
        refId: top.refId,
        from: new Date(start),
        to: new Date(end),
      });
    }
  }
  return segments;
}

/**
 * Why a block request must be refused, or null. A room under repair takes no new whole-room
 * booking for any date, since nobody knows when the repair ends; a repeat of a booking the room
 * already holds is accepted so retries stay idempotent. Repairs are never refused.
 */
export function blockRejection(
  source: BlockSource,
  refId: string,
  existing: readonly ActiveBlock[],
  now: Date,
): SeatBlockRule | null {
  if (source !== "M2_ROOM_BOOKING") return null;
  if (existing.some((b) => b.source === source && b.refId === refId)) return null;
  const underRepair = existing.some((b) => b.source === "M3_REPAIR" && b.from <= now && b.to > now);
  return underRepair ? SeatBlockRule.ROOM_UNDER_REPAIR : null;
}

export function cancelReasonFor(source: BlockSource): ReservationCancelReason {
  return source === "M3_REPAIR"
    ? ReservationCancelReason.ROOM_REPAIR
    : ReservationCancelReason.ROOM_BOOKING;
}
