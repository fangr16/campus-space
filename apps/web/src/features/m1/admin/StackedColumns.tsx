import { type KeyboardEvent, useEffect, useState } from "react";
import {
  type BarSeries,
  type Column,
  columnTotal,
  formatTick,
  formatValue,
  niceTicks,
} from "./stats.model";

interface StackedColumnsProps {
  /** Names the chart for screen readers, e.g. "每天的预约". */
  label: string;
  columns: readonly Column[];
  series: readonly BarSeries[];
  /** Unit after a value in the tooltip and the table, e.g. "次". */
  unit: string;
  /** Holds the previous picture, dimmed, while new numbers load. */
  busy?: boolean;
}

/**
 * Stacked columns in HTML (REQ-M1-08): the first series sits on the baseline, segments are
 * parted by a 2px gap of the card, the top end is rounded. Each column is its own hover target
 * and shows every series of that column. The chart takes one tab stop; arrow keys, Home and End
 * move between columns and Escape hides the tip. The same numbers are in the table below, so
 * the tip is never the only way to read them.
 */
export function StackedColumns({ label, columns, series, unit, busy }: StackedColumnsProps) {
  const [active, setActive] = useState<number | null>(null);
  const [focusable, setFocusable] = useState(0);
  const current = Math.min(focusable, Math.max(0, columns.length - 1));
  useEffect(() => {
    if (active === null) return;
    const hide = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") setActive(null);
    };
    window.addEventListener("keydown", hide);
    return () => window.removeEventListener("keydown", hide);
  }, [active]);
  const move = (event: KeyboardEvent<HTMLDivElement>, from: number) => {
    const to =
      event.key === "ArrowRight"
        ? from + 1
        : event.key === "ArrowLeft"
          ? from - 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? columns.length - 1
              : null;
    if (to === null || to < 0 || to >= columns.length) return;
    event.preventDefault();
    setFocusable(to);
    (event.currentTarget.parentElement?.children[to] as HTMLElement | undefined)?.focus();
  };
  const ticks = niceTicks(Math.max(0, ...columns.map((c) => columnTotal(c.values))));
  const top = ticks.at(-1) ?? 1;
  const step = ticks[1] ?? 1;
  const shown = active === null ? undefined : columns[active];
  const place =
    active === null
      ? undefined
      : active < columns.length / 4
        ? "start"
        : active >= (columns.length * 3) / 4
          ? "end"
          : "middle";
  const describe = (column: Column) =>
    `${column.title}：${series
      .map((s) => `${s.label} ${formatValue(column.values[s.key])} ${unit}`)
      .join("，")}`;

  return (
    <figure className="stack-chart" data-busy={busy || undefined} aria-label={label}>
      <ul className="stack-chart__legend">
        {series.map((s) => (
          <li key={s.key}>
            <i style={{ background: s.color }} aria-hidden="true" />
            {s.label}
          </li>
        ))}
      </ul>

      <div className="stack-chart__plot">
        <div className="stack-chart__grid" aria-hidden="true">
          {ticks.map((tick) => (
            <span key={tick} style={{ bottom: `${(tick / top) * 100}%` }}>
              {formatTick(tick, step)}
            </span>
          ))}
        </div>
        <div className="stack-chart__columns" style={{ ["--columns" as string]: columns.length }}>
          {columns.map((column, i) => (
            <div
              key={column.key}
              className="stack-chart__column"
              data-active={active === i || undefined}
              role="img"
              tabIndex={i === current ? 0 : -1}
              aria-label={describe(column)}
              onMouseEnter={() => setActive(i)}
              onMouseLeave={() => setActive(null)}
              onFocus={() => {
                setFocusable(i);
                setActive(i);
              }}
              onBlur={() => setActive(null)}
              onKeyDown={(event) => move(event, i)}
            >
              <span className="stack-chart__slot">
                <span
                  className="stack-chart__bar"
                  style={{ height: `${(columnTotal(column.values) / top) * 100}%` }}
                >
                  {series.map((s) =>
                    column.values[s.key] > 0 ? (
                      <span
                        key={s.key}
                        className="stack-chart__segment"
                        style={{ flexGrow: column.values[s.key], background: s.color }}
                      />
                    ) : null,
                  )}
                </span>
              </span>
              <span
                className="stack-chart__axis"
                data-minor={column.minor || undefined}
                aria-hidden="true"
              >
                {column.axisLabel}
              </span>
            </div>
          ))}
        </div>
        {shown && place ? (
          <div
            className="stack-chart__tip"
            data-place={place}
            style={{ ["--at-ratio" as string]: ((active ?? 0) + 0.5) / columns.length }}
            aria-hidden="true"
          >
            <p className="stack-chart__tip-title">{shown.title}</p>
            {series.map((s) => (
              <p key={s.key} className="stack-chart__tip-row">
                <i style={{ background: s.color }} />
                <b>{formatValue(shown.values[s.key])}</b> {s.label}
              </p>
            ))}
          </div>
        ) : null}
      </div>

      <details className="stack-chart__table">
        <summary>看数字</summary>
        <div className="stack-chart__table-scroll">
          <table>
            <thead>
              <tr>
                <th scope="col">{label}</th>
                {series.map((s) => (
                  <th key={s.key} scope="col">
                    {s.label}
                  </th>
                ))}
                <th scope="col">合计</th>
              </tr>
            </thead>
            <tbody>
              {columns.map((column) => (
                <tr key={column.key}>
                  <th scope="row">{column.title}</th>
                  {series.map((s) => (
                    <td key={s.key}>{formatValue(column.values[s.key])}</td>
                  ))}
                  <td>{formatValue(columnTotal(column.values))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="stack-chart__unit">单位：{unit}</p>
      </details>
    </figure>
  );
}
