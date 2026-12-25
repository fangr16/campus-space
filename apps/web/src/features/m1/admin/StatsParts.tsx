import type { OutcomeCounts } from "@campus/contracts";
import { utilization } from "@campus/contracts";
import { Input, Select } from "antd";
import { useEffect, useState } from "react";
import { formatHours, formatRate, headline, rangePresets, rangeProblem } from "./stats.model";

interface StatsFiltersProps {
  from: string;
  to: string;
  today: string;
  onRange: (range: { from: string; to: string }) => void;
  /** Leave out to offer no building filter (a single room's page). */
  building?: {
    value: string | undefined;
    options: readonly string[];
    onChange: (b?: string) => void;
  };
}

/**
 * The one row of filters above everything they scope: preset ranges first, then the two
 * dates, then the building. A pair of dates is asked for only once it makes a valid range.
 */
export function StatsFilters({ from, to, today, onRange, building }: StatsFiltersProps) {
  const [draft, setDraft] = useState({ from, to });
  useEffect(() => setDraft({ from, to }), [from, to]);
  const problem = rangeProblem(draft.from, draft.to);
  const edit = (change: Partial<typeof draft>) => {
    const next = { ...draft, ...change };
    setDraft(next);
    if (!rangeProblem(next.from, next.to)) onRange(next);
  };

  return (
    <div className="stats-filters">
      <fieldset className="stats-presets">
        <legend className="m1-sr-only">常用日期范围</legend>
        {rangePresets(today).map((preset) => (
          <button
            key={preset.label}
            type="button"
            aria-pressed={preset.from === from && preset.to === to}
            onClick={() => onRange(preset)}
          >
            {preset.label}
          </button>
        ))}
      </fieldset>
      <span className="stats-dates">
        <Input
          type="date"
          value={draft.from}
          onChange={(event) => edit({ from: event.target.value })}
          aria-label="开始日期"
        />
        <span aria-hidden="true">至</span>
        <Input
          type="date"
          value={draft.to}
          onChange={(event) => edit({ to: event.target.value })}
          aria-label="结束日期"
        />
      </span>
      {building ? (
        <Select
          allowClear
          placeholder="全部楼宇"
          value={building.value}
          onChange={(value?: string) => building.onChange(value)}
          options={building.options.map((b) => ({ value: b, label: b }))}
          aria-label="按楼宇筛选"
          className="stats-building"
        />
      ) : null}
      {problem ? (
        <p className="stats-filters__problem" role="alert">
          {problem}
        </p>
      ) : null}
    </div>
  );
}

interface StatsHeadlineProps {
  counts: OutcomeCounts;
  usedSeatHours: number;
  openSeatHours: number;
}

/**
 * The check-in rate as the one large figure, the other measures as tiles beside it, and the
 * bookings left out of the rates in words (组长 2026-12-24: 只算结果已知的).
 */
export function StatsHeadline({ counts, usedSeatHours, openSeatHours }: StatsHeadlineProps) {
  const h = headline(counts);
  return (
    <section className="m1-card stats-headline" aria-label="总数">
      <div className="stats-hero">
        <p className="stats-hero__label">签到率</p>
        <p className="stats-hero__value" data-testid="check-in-rate">
          {h.checkInRate}
        </p>
        <p className="stats-hero__note">
          {h.judged > 0
            ? `本该签到、结果已经知道的 ${h.judged} 次预约里，签到了 ${counts.checkedIn} 次`
            : "这段时间还没有能算签到率的预约"}
        </p>
      </div>
      <dl className="stats-tiles">
        <div>
          <dt>预约</dt>
          <dd>
            <span>
              <b>{h.total}</b> 次
            </span>
          </dd>
        </div>
        <div>
          <dt>违约率</dt>
          <dd>
            <b>{h.noShowRate}</b>
            <small>违约 {counts.noShow} 次</small>
          </dd>
        </div>
        <div>
          <dt>取消</dt>
          <dd>
            <span>
              <b>{counts.cancelledByStudent + counts.cancelledBySystem}</b> 次
            </span>
            <small>{h.cancelled}</small>
          </dd>
        </div>
        <div>
          <dt>座位利用率（估算）</dt>
          <dd>
            <b>{formatRate(utilization({ usedSeatHours, openSeatHours }))}</b>
            <small>
              签到用掉 {formatHours(usedSeatHours)} / 开放 {formatHours(openSeatHours)} 座位小时
            </small>
          </dd>
        </div>
      </dl>
      <div className="stats-headline__notes">
        {h.apart ? (
          <p>
            不算进签到率和违约率的：{h.apart}。没法判断是指时间过了、没签到、也没记违约，
            多半是教室没装签到屏幕，或者系统当时没在运行。
          </p>
        ) : null}
        <p>
          利用率按现在的座位数和开放时间估算，没扣掉维修和整间借用的时间；中途加过座位或改过开放时间也会有偏差。
        </p>
      </div>
    </section>
  );
}
