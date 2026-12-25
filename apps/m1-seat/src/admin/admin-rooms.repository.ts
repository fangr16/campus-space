import type {
  AdminRoom,
  AdminRoomDetail,
  ReservationCancelReason,
  RoomInput,
} from "@campus/contracts";
import { Injectable } from "@nestjs/common";
import type { Prisma } from "../../generated/prisma";
import { hashScreenKey, randomToken } from "../check-in/check-in-code";
import { PrismaService } from "../prisma/prisma.service";
import type { SeatNotice } from "../reminders/reminder-rules";
import type { ReservationWindow } from "../reservations/reservation-rules";

export type Tx = Prisma.TransactionClient;

export class RoomNotFoundError extends Error {}

/** The room changed since the version the manager's change was based on. */
export class StaleVersionError extends Error {}

/** The room row as a change sees it, read under its row lock. */
export interface LockedRoom {
  id: string;
  version: number;
  isActive: boolean;
  width: number;
  height: number;
  openFrom: string;
  openTo: string;
}

/** A booked reservation a manager's change may cancel. */
export interface BookedWindow extends ReservationWindow {
  id: string;
}

export type ManagerCancelReason =
  | typeof ReservationCancelReason.RETIRED
  | typeof ReservationCancelReason.HOURS_CHANGED;

/** Layout saves touch every seat of a room; give them longer than a booking. */
const CHANGE_LIMITS = { maxWait: 2_000, timeout: 10_000 };

const ROOM_INCLUDE = {
  _count: { select: { seats: { where: { isActive: true } }, outlets: true } },
  screen: { select: { updatedAt: true } },
} as const;

/**
 * Data access for room management (TASK-014). Every change runs in `change`, which takes the
 * room's row lock: the same lock M2/M3 blocks take and bookings share, so a change never
 * interleaves with a block and a booking never lands in a room or on a seat being retired.
 */
@Injectable()
export class AdminRoomsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** For reads outside a change, such as the hours preview. */
  get reader(): PrismaService {
    return this.prisma;
  }

  async listRooms(): Promise<AdminRoom[]> {
    const rows = await this.prisma.room.findMany({
      orderBy: [{ isActive: "desc" }, { building: "asc" }, { code: "asc" }],
      include: ROOM_INCLUDE,
    });
    return rows.map(toAdminRoom);
  }

  /** The room with every seat (retired ones too), its outlets and its bookings not ended at `now`. */
  async findDetail(roomId: string, now: Date): Promise<AdminRoomDetail | null> {
    const row = await this.prisma.room.findUnique({ where: { id: roomId }, include: ROOM_INCLUDE });
    if (!row) return null;
    const [seats, outlets, history, booked] = await Promise.all([
      this.prisma.seat.findMany({ where: { roomId }, orderBy: { code: "asc" } }),
      this.prisma.powerOutlet.findMany({ where: { roomId }, orderBy: { code: "asc" } }),
      this.prisma.reservation.groupBy({
        by: ["seatId"],
        where: { roomId },
        _count: { _all: true },
      }),
      this.prisma.reservation.groupBy({
        by: ["seatId"],
        where: { roomId, status: "BOOKED", to: { gt: now } },
        _count: { _all: true },
      }),
    ]);
    const used = new Set(history.map((h) => h.seatId));
    const ahead = new Map(booked.map((b) => [b.seatId, b._count._all]));
    return {
      room: toAdminRoom(row),
      seats: seats.map((s) => ({
        id: s.id,
        code: s.code,
        x: s.x,
        y: s.y,
        isActive: s.isActive,
        hasHistory: used.has(s.id),
        booked: ahead.get(s.id) ?? 0,
      })),
      outlets: outlets.map((o) => ({
        id: o.id,
        roomId: o.roomId,
        code: o.code,
        kind: o.kind,
        x: o.x,
        y: o.y,
        range: o.range,
      })),
      booked: booked.reduce((sum, b) => sum + b._count._all, 0),
    };
  }

  /** Creates the room; a taken code surfaces as Prisma's unique violation (P2002). */
  async createRoom(input: RoomInput): Promise<string> {
    const row = await this.prisma.room.create({ data: input, select: { id: true } });
    return row.id;
  }

  /**
   * Runs `work` under the room's row lock if the room is still at `version`, then bumps the
   * version. Throws RoomNotFoundError or StaleVersionError before `work` runs.
   */
  change<T>(
    roomId: string,
    version: number,
    work: (tx: Tx, room: LockedRoom) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<LockedRoom[]>`
        SELECT "id", "version", "isActive", "width", "height", "openFrom", "openTo"
        FROM "rooms" WHERE "id" = ${roomId} FOR UPDATE`;
      const room = rows[0];
      if (!room) throw new RoomNotFoundError();
      if (room.version !== version) throw new StaleVersionError();
      const result = await work(tx, room);
      await tx.room.update({ where: { id: roomId }, data: { version: { increment: 1 } } });
      return result;
    }, CHANGE_LIMITS);
  }

  /**
   * Gives the room a new classroom screen keyed by `key` (stored hashed) with a new code secret,
   * so the previous link and its codes stop working at once (REQ-M1-05). Null for no such room.
   * Not a change of the room: it takes no version, and when two managers issue at once the
   * later link is the one that works.
   */
  async issueScreen(roomId: string, key: string): Promise<Date | null> {
    const room = await this.prisma.room.findUnique({ where: { id: roomId }, select: { id: true } });
    if (!room) return null;
    const screen = { keyHash: hashScreenKey(key), secret: randomToken() };
    const row = await this.prisma.roomScreen.upsert({
      where: { roomId },
      create: { roomId, ...screen },
      update: screen,
      select: { updatedAt: true },
    });
    return row.updatedAt;
  }

  async updateRoom(tx: Tx, roomId: string, input: RoomInput): Promise<void> {
    await tx.room.update({ where: { id: roomId }, data: input });
  }

  async setActive(tx: Tx, roomId: string, isActive: boolean): Promise<void> {
    await tx.room.update({ where: { id: roomId }, data: { isActive } });
  }

  /** Every seat (retired too) and outlet of the room, for checking the plan against a new size. */
  async placements(tx: Tx, roomId: string) {
    const [seats, outlets] = await Promise.all([
      tx.seat.findMany({
        where: { roomId },
        select: { code: true, x: true, y: true, isActive: true },
      }),
      tx.powerOutlet.findMany({ where: { roomId }, select: { code: true, x: true, y: true } }),
    ]);
    return { seats, outlets };
  }

  /** Booked reservations of the room, or of the given seats, that have not ended at `now`. */
  bookedAhead(
    db: Tx | PrismaService,
    scope: { roomId: string; seatIds?: readonly string[] },
    now: Date,
  ): Promise<BookedWindow[]> {
    return db.reservation.findMany({
      where: {
        roomId: scope.roomId,
        ...(scope.seatIds ? { seatId: { in: [...scope.seatIds] } } : {}),
        status: "BOOKED",
        to: { gt: now },
      },
      select: { id: true, from: true, to: true },
    });
  }

  /**
   * Cancels the given booked reservations because a manager retired their room or seat, or moved
   * the opening hours off them (REQ-M1-02): under way or not, never a no-show. The seat status is
   * released and each student gets a notice, delivered by the reminder scan after commit. Called
   * under the room lock, so only a student's own cancel can get there first. Returns how many
   * this call cancelled.
   */
  async cancelBooked(
    tx: Tx,
    ids: readonly string[],
    why: { reason: ManagerCancelReason; notice: SeatNotice },
    now: Date,
  ): Promise<number> {
    if (ids.length === 0) return 0;
    const list = [...ids];
    // Re-check BOOKED: the student may have cancelled one of these since we read them.
    await tx.reservation.updateMany({
      where: { id: { in: list }, status: "BOOKED" },
      data: { status: "CANCELLED", cancelReason: why.reason, cancelledAt: now },
    });
    await tx.seatStatus.deleteMany({ where: { source: "M1_RESERVATION", refId: { in: list } } });
    const cancelled = await tx.reservation.findMany({
      where: { id: { in: list }, cancelReason: why.reason, cancelledAt: now },
      select: { id: true, userId: true },
    });
    await tx.reservationNotice.createMany({
      data: cancelled.map((r) => ({ reservationId: r.id, userId: r.userId, kind: why.notice })),
      skipDuplicates: true,
    });
    return cancelled.length;
  }
}

interface RoomRow extends RoomInput {
  id: string;
  isActive: boolean;
  version: number;
  _count: { seats: number; outlets: number };
  screen: { updatedAt: Date } | null;
}

function toAdminRoom(row: RoomRow): AdminRoom {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    building: row.building,
    floor: row.floor,
    openFrom: row.openFrom,
    openTo: row.openTo,
    departmentId: row.departmentId,
    width: row.width,
    height: row.height,
    isActive: row.isActive,
    seatCount: row._count.seats,
    outletCount: row._count.outlets,
    screenIssuedAt: row.screen?.updatedAt.toISOString() ?? null,
    version: row.version,
  };
}
