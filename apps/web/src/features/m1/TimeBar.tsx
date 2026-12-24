import { Segmented } from "antd";
import { useLayoutEffect, useRef } from "react";
import {
  dayOptions,
  minutesToClock,
  type ReservationFormSettings,
  startOptions,
} from "./reservation.model";
import {
  ANY_HOURS,
  busiestStart,
  clampToRoom,
  crowdedHour,
  describeDay,
  type OpeningHours,
  type TimeWindow,
} from "./time-window.model";

interface TimeBarProps {
  window: TimeWindow;
  onChange: (next: TimeWindow) => void;
  settings: ReservationFormSettings;
  now: Date;
  /** The room whose opening hours bound the options; omitted on the room list. */
  room?: OpeningHours;
  /** Free seats per start (minutes since local midnight); draws a bar under each hour. */
  freeByStart?: ReadonlyMap<number, number>;
  seatCount?: number;
  /** The free-seat counts could not be loaded; booking still works without them. */
  occupancyFailed?: boolean;
}

/**
 * Time-first entry point (REQ-M1-11) in design B (REQ-M1-13): day chips, then one button per
 * legal start. On a room page each start carries a bar of how many seats are free then, so a
 * student can avoid the busy hours. The duration is chosen per seat in the selection card.
 */
export function TimeBar({
  window,
  onChange,
  settings,
  now,
  room,
  freeByStart,
  seatCount,
  occupancyFailed = false,
}: TimeBarProps) {
  const hours = room ?? ANY_HOURS;
  const days = dayOptions(now, settings.timezone, settings.bookAheadDays);
  const starts = startOptions(window.day, hours, settings, now);
  const change = (patch: Partial<TimeWindow>) =>
    onChange(clampToRoom({ ...window, ...patch }, hours, settings, now));
  const candidate = freeByStart
    ? busiestStart(new Map([...freeByStart].filter(([start]) => starts.includes(start))))
    : null;
  // "only 39 of 40 left" after the student's own booking would just mislead.
  const busiest = crowdedHour(candidate, seatCount);

  // Centre the chosen start inside the strip (phones, long days). Only the strip scrolls,
  // never the page; it runs again whenever the chosen day or start changes.
  const strip = useRef<HTMLFieldSetElement>(null);
  const chosen = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const box = strip.current;
    const button = chosen.current;
    if (!box || !button) return;
    box.scrollLeft = button.offsetLeft - (box.clientWidth - button.offsetWidth) / 2;
  }, [window.day, window.start]);

  return (
    <fieldset className="time-bar" aria-label="预约时段">
      <Segmented<string>
        className="time-bar__days"
        value={window.day}
        onChange={(day) => change({ day })}
        options={days.map((day) => ({
          value: day,
          label: describeDay(day, now, settings.timezone),
        }))}
        aria-label="日期"
      />
      {starts.length === 0 ? (
        <p className="time-bar__hint">这一天已经没有可约的时段了，换一天看看。</p>
      ) : (
        <fieldset ref={strip} className="time-bar__hours" aria-label="开始时间">
          {starts.map((start) => {
            const free = freeByStart?.get(start);
            const share = free !== undefined && seatCount ? free / seatCount : undefined;
            const selected = start === window.start;
            return (
              <button
                key={start}
                ref={selected ? chosen : undefined}
                type="button"
                className="time-bar__hour"
                aria-pressed={selected}
                aria-label={`${minutesToClock(start)} 开始${free === undefined ? "" : `，空 ${free} 座`}`}
                onClick={() => change({ start })}
              >
                {share === undefined ? null : (
                  <span className="time-bar__bar" aria-hidden="true">
                    <span
                      className="time-bar__fill"
                      style={{ height: `${Math.round(share * 100)}%` }}
                    />
                  </span>
                )}
                <span className="time-bar__clock">{minutesToClock(start)}</span>
              </button>
            );
          })}
        </fieldset>
      )}
      {occupancyFailed ? (
        <p className="time-bar__hint">每个钟点的空座数暂时显示不出来，不影响预约。</p>
      ) : null}
      {busiest ? (
        <p className="time-bar__hint">
          柱子越高，那个钟点空座越多。{minutesToClock(busiest.start)} 最挤，只剩 {busiest.free}{" "}
          个空座。
        </p>
      ) : null}
    </fieldset>
  );
}
