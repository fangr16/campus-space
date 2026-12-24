import {
  type RoomStats,
  type RoomStatsQuery,
  type StatsOverview,
  type StatsQuery,
  type StatsRoom,
  statsDays,
} from "@campus/contracts";
import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { CLOCK, type Clock } from "../clock";
import { localDayRange } from "../reservations/reservation-rules";
import { SettingsService } from "../settings/settings.service";
import {
  StatsRepository,
  type StatsRoomRecord,
  type StatsScope,
  type StatsWindow,
} from "./stats.repository";
import {
  dailyRows,
  hourlyRows,
  type KeyTotals,
  NO_TOTALS,
  openSeatHours,
  roundHours,
  sumTotals,
  totalsByKey,
} from "./stats-rules";

interface Range {
  days: string[];
  window: StatsWindow;
  /** Local midnight of every day of the range. */
  dayStarts: Date[];
}

/**
 * Operations statistics (REQ-M1-08, TASK-083) for whoever holds "看运营统计": how a range of
 * local days was booked, by room, by day, by clock hour and, for one room, by seat. Retired
 * rooms appear only when they were booked in the range.
 */
@Injectable()
export class StatsService {
  constructor(
    private readonly stats: StatsRepository,
    private readonly settings: SettingsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async overview(query: StatsQuery): Promise<StatsOverview> {
    const range = await this.range(query);
    const scope: StatsScope = { building: query.building };
    const [rooms, buildings, byRoom, daily, hourly] = await Promise.all([
      this.stats.rooms(scope),
      this.stats.buildings(),
      this.stats.outcomes(range.window, scope, "roomId"),
      this.stats.daily(range.window, scope),
      this.stats.hourly(range.window, scope),
    ]);
    const totals = totalsByKey(byRoom);
    return {
      from: query.from,
      to: query.to,
      days: range.days.length,
      daily: dailyRows(range.days, daily),
      hourly: hourlyRows(hourly),
      buildings,
      rooms: rooms
        .filter((room) => room.isActive || totals.has(room.id))
        .map((room) => this.roomRow(room, totals.get(room.id) ?? NO_TOTALS, range)),
    };
  }

  async room(id: string, query: RoomStatsQuery): Promise<RoomStats> {
    const [record, plan] = await Promise.all([
      this.stats.rooms({ roomId: id }).then((rows) => rows[0]),
      this.stats.roomPlan(id),
    ]);
    if (!record || !plan) throw new NotFoundException("room not found");
    const range = await this.range(query);
    const scope: StatsScope = { roomId: id };
    const [bySeat, daily, hourly] = await Promise.all([
      this.stats.outcomes(range.window, scope, "seatId"),
      this.stats.daily(range.window, scope),
      this.stats.hourly(range.window, scope),
    ]);
    const seats = totalsByKey(bySeat);
    const whole = sumTotals(seats.values());
    return {
      from: query.from,
      to: query.to,
      days: range.days.length,
      daily: dailyRows(range.days, daily),
      hourly: hourlyRows(hourly),
      room: {
        ...this.roomRow(record, whole, range),
        width: plan.width,
        height: plan.height,
      },
      seats: plan.seats.map((seat) => {
        const found = seats.get(seat.id) ?? NO_TOTALS;
        return {
          ...seat,
          counts: found.counts,
          bookedHours: roundHours(found.bookedHours),
          usedHours: roundHours(found.usedHours),
        };
      }),
      outlets: plan.outlets.map((o) => ({
        id: o.id,
        roomId: o.roomId,
        code: o.code,
        kind: o.kind,
        x: o.x,
        y: o.y,
        range: o.range,
      })),
    };
  }

  private async range(query: { from: string; to: string }): Promise<Range> {
    const { timezone } = await this.settings.getReservationSettings();
    const days = statsDays(query.from, query.to);
    const dayStarts = days.map((day) => localDayRange(day, timezone).from);
    const window: StatsWindow = {
      from: localDayRange(query.from, timezone).from,
      to: localDayRange(query.to, timezone).to,
      now: this.clock.now(),
      timeZone: timezone,
    };
    return { days, window, dayStarts };
  }

  private roomRow(room: StatsRoomRecord, totals: KeyTotals, range: Range): StatsRoom {
    return {
      id: room.id,
      code: room.code,
      name: room.name,
      building: room.building,
      isActive: room.isActive,
      openFrom: room.openFrom,
      openTo: room.openTo,
      // A retired room offers no seat, whatever its seats say.
      seats: room.isActive ? room.seats : 0,
      counts: totals.counts,
      usedSeatHours: roundHours(totals.usedHours),
      openSeatHours: openSeatHours(room, range.dayStarts, range.window.now),
    };
  }
}
