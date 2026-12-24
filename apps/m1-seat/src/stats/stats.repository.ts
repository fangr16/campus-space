import { type Outcome, ReservationCancelReason } from "@campus/contracts";
import { Injectable } from "@nestjs/common";
import { Prisma } from "../../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import type { OutcomeRow } from "./stats-rules";

/** Reservations that started in [from, to), judged as of `now`, with days cut in `timeZone`. */
export interface StatsWindow {
  from: Date;
  to: Date;
  now: Date;
  timeZone: string;
}

/** Which rooms to count: one room, the rooms of one building, or every room. */
export interface StatsScope {
  roomId?: string;
  building?: string;
}

export interface StatsRoomRecord {
  id: string;
  code: string;
  name: string;
  building: string;
  isActive: boolean;
  openFrom: string;
  openTo: string;
  /** Active seats today. */
  seats: number;
}

/** Columns are UTC timestamps without zone, as Prisma writes them; cast parameters the same way. */
const utc = (at: Date) => Prisma.sql`(${at.toISOString()}::timestamptz AT TIME ZONE 'UTC')`;
/** A UTC column as wall-clock time in the zone. */
const local = (column: Prisma.Sql, timeZone: string) =>
  Prisma.sql`((${column} AT TIME ZONE 'UTC') AT TIME ZONE ${timeZone})`;
const outcome = (name: Outcome) => name;

const ROOM_SELECT = {
  id: true,
  code: true,
  name: true,
  building: true,
  isActive: true,
  openFrom: true,
  openTo: true,
  _count: { select: { seats: { where: { isActive: true } } } },
} as const;

/**
 * Read-only counts for the operations statistics (REQ-M1-08, TASK-083). The database groups the
 * reservations; no reservation row and no student leaves it. Every query judges reservations
 * with the same CASE (see `classified`), so the totals of all views agree.
 */
@Injectable()
export class StatsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Rooms in scope with their active seat count, by building and code. */
  async rooms(scope: StatsScope): Promise<StatsRoomRecord[]> {
    const where: Prisma.RoomWhereInput = {};
    if (scope.roomId) where.id = scope.roomId;
    if (scope.building) where.building = scope.building;
    const rows = await this.prisma.room.findMany({
      where,
      select: ROOM_SELECT,
      orderBy: [{ building: "asc" }, { code: "asc" }],
    });
    return rows.map(({ _count, ...room }) => ({ ...room, seats: _count.seats }));
  }

  async buildings(): Promise<string[]> {
    const rows = await this.prisma.room.findMany({
      distinct: ["building"],
      select: { building: true },
      orderBy: { building: "asc" },
    });
    return rows.map((r) => r.building);
  }

  /** The room with every seat it ever had and its outlets, or null. */
  roomPlan(id: string) {
    return this.prisma.room.findUnique({
      where: { id },
      select: {
        width: true,
        height: true,
        seats: {
          select: { id: true, code: true, x: true, y: true, isActive: true },
          orderBy: { code: "asc" },
        },
        outlets: { orderBy: { code: "asc" } },
      },
    });
  }

  /**
   * Outcome counts and seat-hours grouped by room or by seat. Checked-in hours count only on
   * seats open today, matching the open seat-hours they are divided by.
   */
  async outcomes(
    window: StatsWindow,
    scope: StatsScope,
    by: "roomId" | "seatId",
  ): Promise<OutcomeRow[]> {
    return this.prisma.$queryRaw<OutcomeRow[]>`
      WITH c AS (${this.classified(window, scope)})
      SELECT c.${Prisma.raw(`"${by}"`)} AS "key", c."outcome", COUNT(*)::int AS "n",
        (SUM(EXTRACT(EPOCH FROM c."to" - c."from")) / 3600)::float8 AS "plannedHours",
        (COALESCE(SUM(GREATEST(0, EXTRACT(EPOCH FROM LEAST(c."to", ${utc(window.now)}) - c."from")))
          FILTER (WHERE c."outcome" = ${outcome("checkedIn")} AND c."openToday"), 0) / 3600)::float8
          AS "usedHours"
      FROM c GROUP BY 1, 2`;
  }

  /** Outcome counts per local day the reservations started on. */
  daily(
    window: StatsWindow,
    scope: StatsScope,
  ): Promise<{ day: string; outcome: Outcome; n: number }[]> {
    return this.prisma.$queryRaw`
      WITH c AS (${this.classified(window, scope)})
      SELECT to_char(${local(Prisma.sql`c."from"`, window.timeZone)}, 'YYYY-MM-DD') AS "day",
        c."outcome", COUNT(*)::int AS "n"
      FROM c GROUP BY 1, 2`;
  }

  /**
   * Seat-hours per local clock hour and outcome, each booking split over the hours it covers;
   * cancelled bookings left out.
   */
  hourly(
    window: StatsWindow,
    scope: StatsScope,
  ): Promise<{ hour: number; outcome: Outcome; seatHours: number }[]> {
    return this.prisma.$queryRaw`
      WITH c AS (${this.classified(window, scope)}),
      held AS (
        SELECT c."outcome",
          ${local(Prisma.sql`c."from"`, window.timeZone)} AS "start",
          ${local(Prisma.sql`c."to"`, window.timeZone)} AS "end"
        FROM c
        WHERE c."outcome" NOT IN (${outcome("cancelledByStudent")}, ${outcome("cancelledBySystem")})
      )
      SELECT EXTRACT(HOUR FROM h)::int AS "hour", held."outcome",
        (SUM(EXTRACT(EPOCH FROM LEAST(held."end", h + interval '1 hour') - GREATEST(held."start", h)))
          / 3600)::float8 AS "seatHours"
      FROM held
      CROSS JOIN LATERAL generate_series(
        date_trunc('hour', held."start"), held."end" - interval '1 millisecond', interval '1 hour'
      ) AS h
      GROUP BY 1, 2`;
  }

  /**
   * Reservations of the window and scope with what became of each (OutcomeCounts in contracts):
   * a no-show is voided when its violation is; a booking over without check-in or violation is
   * unjudged. `openToday` marks bookings of seats still open, the only ones utilization counts.
   * `status IN (...)` names both statuses so the (status, from) index serves the range.
   */
  private classified(window: StatsWindow, scope: StatsScope): Prisma.Sql {
    const inScope = scope.roomId
      ? Prisma.sql`AND r."roomId" = ${scope.roomId}`
      : scope.building
        ? Prisma.sql`AND ro."building" = ${scope.building}`
        : Prisma.empty;
    const noShow = ReservationCancelReason.NO_SHOW;
    return Prisma.sql`
      SELECT r."roomId", r."seatId", r."from", r."to",
        (ro."isActive" AND s."isActive") AS "openToday",
        CASE
          WHEN r."status" = 'CANCELLED' AND r."cancelReason" = ${noShow} AND v."voidedAt" IS NOT NULL
            THEN ${outcome("noShowVoided")}
          WHEN r."status" = 'CANCELLED' AND r."cancelReason" = ${noShow} THEN ${outcome("noShow")}
          WHEN r."status" = 'CANCELLED' AND r."cancelReason" = ${ReservationCancelReason.USER}
            THEN ${outcome("cancelledByStudent")}
          WHEN r."status" = 'CANCELLED' THEN ${outcome("cancelledBySystem")}
          WHEN r."checkedInAt" IS NOT NULL THEN ${outcome("checkedIn")}
          WHEN r."to" <= ${utc(window.now)} THEN ${outcome("unjudged")}
          ELSE ${outcome("pending")}
        END AS "outcome"
      FROM "reservations" r
      JOIN "rooms" ro ON ro."id" = r."roomId"
      JOIN "seats" s ON s."id" = r."seatId"
      LEFT JOIN "violations" v ON v."reservationId" = r."id"
      WHERE r."status" IN ('BOOKED', 'CANCELLED')
        AND r."from" >= ${utc(window.from)} AND r."from" < ${utc(window.to)}
        ${inScope}`;
  }
}
