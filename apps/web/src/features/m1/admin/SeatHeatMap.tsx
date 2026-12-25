import { checkInRate, type RoomStats, type StatsSeat, totalOf } from "@campus/contracts";
import { useState } from "react";
import { minMapWidthPx, roomViewBox, SEAT_SIZE } from "../seat-map.model";
import { formatHours, formatRate, heatFill, heatInk, heatLevel } from "./stats.model";

interface SeatHeatMapProps {
  stats: RoomStats;
}

function describe(seat: StatsSeat): string {
  if (!seat.isActive && totalOf(seat.counts) === 0) return `${seat.code} 号座（已停用）：没有预约`;
  const state = seat.isActive ? "" : "（已停用）";
  return `${seat.code} 号座${state}：约出去 ${formatHours(seat.bookedHours)} 小时，预约 ${totalOf(
    seat.counts,
  )} 次，签到率 ${formatRate(checkInRate(seat.counts))}`;
}

/**
 * The room's floor plan with each seat shaded by the hours it was booked in the range
 * (组长 2026-12-24: 平面图上按颜色深浅): one green from barely tinted to strong, the scale under
 * the plan. Pointing at or focusing a seat shows its numbers beside the plan; the seat table
 * holds them all.
 */
export function SeatHeatMap({ stats }: SeatHeatMapProps) {
  const [active, setActive] = useState<StatsSeat | null>(null);
  const { room, seats, outlets } = stats;
  const max = Math.max(0, ...seats.map((s) => s.bookedHours));

  return (
    <figure className="heat-map" aria-label={`${room.name} 各座位被约的小时数，颜色越深约得越多`}>
      <div className="heat-map__viewport">
        <svg
          className="heat-map__svg"
          viewBox={roomViewBox(room)}
          style={{ minWidth: Math.min(minMapWidthPx(room), 640) }}
        >
          <title>{room.name} 座位平面图</title>
          <rect
            className="heat-map__floor"
            x={0}
            y={0}
            width={room.width}
            height={room.height}
            rx={0.4}
          />
          {outlets.map((outlet) => (
            <circle
              key={outlet.id}
              className="heat-map__outlet"
              cx={outlet.x}
              cy={outlet.y}
              r={0.22}
            />
          ))}
          {seats.map((seat) => {
            const level = heatLevel(seat.bookedHours, max);
            return (
              // biome-ignore lint/a11y/useSemanticElements: a seat is an SVG group; a <button> cannot sit inside the plan.
              <g
                key={seat.id}
                className="heat-map__seat"
                data-seat-code={seat.code}
                data-retired={!seat.isActive || undefined}
                data-ink={heatInk(level)}
                data-active={active?.id === seat.id || undefined}
                transform={`translate(${seat.x - SEAT_SIZE / 2} ${seat.y - SEAT_SIZE / 2})`}
                role="button"
                tabIndex={0}
                aria-label={describe(seat)}
                aria-pressed={active?.id === seat.id}
                onMouseEnter={() => setActive(seat)}
                onFocus={() => setActive(seat)}
                onClick={() => setActive(seat)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    setActive(seat);
                  }
                }}
              >
                <title>{describe(seat)}</title>
                <rect
                  width={SEAT_SIZE}
                  height={SEAT_SIZE}
                  rx={0.32}
                  style={{
                    fill: seat.isActive || seat.bookedHours > 0 ? heatFill(level) : undefined,
                  }}
                />
                <text x={SEAT_SIZE / 2} y={SEAT_SIZE / 2}>
                  {seat.code}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      <figcaption className="heat-map__aside">
        <p className="heat-map__readout" role="status">
          {active ? describe(active) : "把鼠标移到座位上，或用 Tab 键选座位，看它的数字。"}
        </p>
        <div className="heat-map__scale">
          <span
            className="heat-map__ramp"
            style={{ background: `linear-gradient(90deg, ${heatFill(0)}, ${heatFill(1)})` }}
            aria-hidden="true"
          />
          <span className="heat-map__ends">
            <span>0 小时</span>
            <span>{formatHours(max)} 小时</span>
          </span>
        </div>
        <p className="heat-map__note">
          约出去的小时数：签到了、约了没来和还没结束的都算，取消的不算。虚线框是已停用的座位，
          黄点是插座。
        </p>
      </figcaption>
    </figure>
  );
}
