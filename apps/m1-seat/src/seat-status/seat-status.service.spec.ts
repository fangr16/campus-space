import type { RoomBlockRequest } from "@campus/contracts";
import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { beforeEach, describe, expect, it } from "vitest";
import type { BlockSegment } from "./room-blocks";
import {
  type BlockRecord,
  type NewBlock,
  RoomNotFoundError,
  type SeatStatusRepository,
  type Tx,
} from "./seat-status.repository";
import { SeatStatusService } from "./seat-status.service";

const NOW = new Date("2026-12-23T06:00:00.000Z");
const FOREVER = "2099-12-31T23:59:59.999Z";

/** In-memory stand-in for the repository; the real one is covered by seat-status.int-spec.ts. */
class FakeRepository {
  blocks: (BlockRecord & { released: boolean })[] = [];
  cancelled: { roomId: string; reason: string }[] = [];
  rewrites: { roomId: string; segments: readonly BlockSegment[] }[] = [];

  async withRoomLock<T>(roomId: string, work: (tx: Tx) => Promise<T>): Promise<T> {
    if (roomId === "missing") throw new RoomNotFoundError();
    return work({} as Tx);
  }
  async findBlock(_tx: Tx, source: string, refId: string) {
    return this.blocks.find((b) => b.source === source && b.refId === refId) ?? null;
  }
  async activeBlocks(_tx: Tx, roomId: string) {
    return this.blocks.filter((b) => b.roomId === roomId && !b.released);
  }
  async saveBlock(_tx: Tx, block: NewBlock, _exists: boolean) {
    this.blocks = this.blocks.filter(
      (b) => !(b.source === block.source && b.refId === block.refId),
    );
    this.blocks.push({ ...block, released: false });
  }
  async releaseBlock(_tx: Tx, roomId: string, source: string, refId: string) {
    const block = this.blocks.find(
      (b) => b.roomId === roomId && b.source === source && b.refId === refId && !b.released,
    );
    if (block) block.released = true;
    return Boolean(block);
  }
  async cancelReservationsIn(_tx: Tx, roomId: string, _window: unknown, reason: string) {
    this.cancelled.push({ roomId, reason });
  }
  async rewriteBlockedRows(_tx: Tx, roomId: string, segments: readonly BlockSegment[]) {
    this.rewrites.push({ roomId, segments });
    return 3;
  }
}

let repository: FakeRepository;
let service: SeatStatusService;

beforeEach(() => {
  repository = new FakeRepository();
  service = new SeatStatusService(repository as unknown as SeatStatusRepository, {
    now: () => NOW,
  });
});

const repair: RoomBlockRequest = {
  roomId: "room-1",
  source: "M3_REPAIR",
  refId: "ticket-1",
  from: NOW.toISOString(),
  to: FOREVER,
};
const booking: RoomBlockRequest = {
  roomId: "room-1",
  source: "M2_ROOM_BOOKING",
  refId: "booking-1",
  from: "2026-12-24T02:00:00.000Z",
  to: "2026-12-24T04:00:00.000Z",
};

const ruleOf = async (promise: Promise<unknown>) => {
  const error = await promise.catch((e: unknown) => e);
  return (error as { getResponse: () => { rule?: string } }).getResponse().rule;
};

describe("SeatStatusService.block", () => {
  it("saves the block, cancels reservations with the source's reason and rewrites the seats", async () => {
    const result = await service.block(repair);

    expect(result).toEqual({ roomId: "room-1", affectedSeats: 3 });
    expect(repository.cancelled).toEqual([{ roomId: "room-1", reason: "room-repair" }]);
    expect(repository.rewrites).toEqual([
      {
        roomId: "room-1",
        segments: [{ source: "M3_REPAIR", refId: "ticket-1", from: NOW, to: new Date(FOREVER) }],
      },
    ]);
  });

  it("rejects a window that ends before it starts without touching the room", async () => {
    const backwards = { ...booking, from: booking.to, to: booking.from };

    await expect(service.block(backwards)).rejects.toBeInstanceOf(BadRequestException);
    expect(await ruleOf(service.block(backwards))).toBe("invalid-window");
    expect(repository.blocks).toEqual([]);
  });

  it("rejects an empty window that ends the moment it starts", async () => {
    expect(await ruleOf(service.block({ ...booking, to: booking.from }))).toBe("invalid-window");
    expect(repository.blocks).toEqual([]);
  });

  it("refuses a booking while the room is under repair and keeps the repair as it was", async () => {
    await service.block(repair);

    await expect(service.block(booking)).rejects.toBeInstanceOf(ConflictException);
    expect(await ruleOf(service.block(booking))).toBe("room-under-repair");
    expect(repository.blocks.map((b) => b.refId)).toEqual(["ticket-1"]);
  });

  it("refuses to move a ticket's block to another room", async () => {
    await service.block(repair);

    expect(await ruleOf(service.block({ ...repair, roomId: "room-2" }))).toBe("room-mismatch");
  });

  it("reports a reference that another room claimed at the same moment as a room mismatch", async () => {
    repository.saveBlock = async () => {
      throw Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
    };

    expect(await ruleOf(service.block(repair))).toBe("room-mismatch");
  });

  it("reports an unknown room as 404", async () => {
    await expect(service.block({ ...repair, roomId: "missing" })).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe("SeatStatusService.release", () => {
  it("releases the block and rewrites the seats without it", async () => {
    await service.block(booking);
    await service.block(repair);

    const result = await service.release({
      roomId: "room-1",
      source: "M3_REPAIR",
      refId: "ticket-1",
    });

    expect(result).toEqual({ roomId: "room-1", affectedSeats: 3 });
    expect(repository.rewrites.at(-1)?.segments.map((s) => s.refId)).toEqual(["booking-1"]);
  });

  it("refuses to release a reference from a room it does not block, keeping it held", async () => {
    await service.block(repair);

    expect(
      await ruleOf(service.release({ roomId: "room-2", source: "M3_REPAIR", refId: "ticket-1" })),
    ).toBe("room-mismatch");
    expect(repository.blocks.find((b) => b.refId === "ticket-1")?.released).toBe(false);
  });

  it("affects no seats and rewrites nothing for a block that is not active", async () => {
    const result = await service.release({ roomId: "room-1", source: "M3_REPAIR", refId: "nope" });

    expect(result).toEqual({ roomId: "room-1", affectedSeats: 0 });
    expect(repository.rewrites).toEqual([]);
  });

  it("passes other failures through unchanged", async () => {
    repository.withRoomLock = async () => {
      throw new Error("database down");
    };

    await expect(
      service.release({ roomId: "room-1", source: "M3_REPAIR", refId: "ticket-1" }),
    ).rejects.toThrow("database down");
  });
});
