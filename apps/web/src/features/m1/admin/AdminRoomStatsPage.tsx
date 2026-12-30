import "./stats.css";
import { checkInRate, Permission, type StatsSeat, totalOf } from "@campus/contracts";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Table } from "antd";
import { Link, useParams, useSearchParams } from "react-router";
import { useMyPermissions } from "../../../lib/useMyPermissions";
import { fetchSettings } from "../api";
import { LoadError } from "../LoadError";
import { parseFormSettings } from "../reservation.model";
import { AdminFrame } from "./AdminFrame";
import { adminKeys, fetchRoomStats } from "./admin-api";
import { SeatHeatMap } from "./SeatHeatMap";
import { StackedColumns } from "./StackedColumns";
import { StatsFilters, StatsHeadline } from "./StatsParts";
import {
  BAR_SERIES,
  compareRate,
  dailyColumns,
  formatHours,
  formatRange,
  formatRate,
  hourlyColumns,
  hourSpan,
  readStatsQuery,
  todayIn,
  writeStatsQuery,
} from "./stats.model";

const HOUR_SERIES = BAR_SERIES.filter((s) => s.key !== "cancelled");

/**
 * One room of the operations statistics (REQ-M1-08): the same measures as the overview for this
 * room alone, and its floor plan shaded seat by seat (组长 2026-12-24: 平面图上按颜色深浅).
 */
export function AdminRoomStatsPage() {
  const { id = "" } = useParams();
  const allowed = useMyPermissions().has(Permission.M1_STATS_READ);
  const settings = useQuery({ queryKey: ["m1", "settings"], queryFn: fetchSettings });
  const today = todayIn(parseFormSettings(settings.data ?? []).timezone);
  const [params, setParams] = useSearchParams();
  const { from, to, building } = readStatsQuery(params, today);
  const query = { from, to };
  const stats = useQuery({
    queryKey: adminKeys.roomStats(id, query),
    queryFn: () => fetchRoomStats(id, query),
    enabled: allowed && id !== "" && settings.isFetched,
    placeholderData: keepPreviousData,
  });
  const data = stats.data;
  const busy = stats.isFetching && stats.isPlaceholderData;
  // Back to the overview as it was left, the building filter included.
  const back = `/m1/admin/stats?${writeStatsQuery(new URLSearchParams(), { from, to, building })}`;

  return (
    <AdminFrame
      title={data ? `${data.room.code} ${data.room.name}` : "自习室统计"}
      need={Permission.M1_STATS_READ}
      lede={
        <>
          <Link to={back}>← 回到运营统计</Link>
          {data
            ? ` · ${data.room.building} · 开放 ${data.room.openFrom}–${data.room.openTo}`
            : null}
          {data && !data.room.isActive ? " · 已注销" : null}
        </>
      }
    >
      <StatsFilters
        from={from}
        to={to}
        today={today}
        onRange={(range) => setParams((prev) => writeStatsQuery(prev, range), { replace: true })}
      />

      {stats.isError ? (
        <LoadError what="这间自习室的统计" error={stats.error} onRetry={() => stats.refetch()} />
      ) : !data ? (
        <p className="state">正在统计…</p>
      ) : (
        <div className="stats-body" data-busy={busy || undefined}>
          <p className="stats-scope">
            {formatRange(data.from, data.to)}，共 {data.days} 天，{data.room.seats} 个座位
          </p>
          <StatsHeadline
            counts={data.room.counts}
            usedSeatHours={data.room.usedSeatHours}
            openSeatHours={data.room.openSeatHours}
          />

          <section className="m1-card stats-card" aria-labelledby="stats-seats">
            <h2 id="stats-seats" className="stats-card__title">
              每个座位
            </h2>
            <p className="stats-card__sub">颜色越深，这段时间被约得越多。</p>
            <SeatHeatMap stats={data} />
            <Table<StatsSeat>
              rowKey="id"
              size="small"
              dataSource={data.seats}
              pagination={{ pageSize: 10, hideOnSinglePage: true, showSizeChanger: false }}
              locale={{ emptyText: "这间自习室还没有座位" }}
              className="stats-seat-table"
              columns={[
                {
                  title: "座位",
                  key: "code",
                  render: (_, seat) => (
                    <>
                      {seat.code}
                      {seat.isActive ? null : <span className="admin-flag">已停用</span>}
                    </>
                  ),
                  sorter: (a, b) => a.code.localeCompare(b.code, "zh-CN", { numeric: true }),
                },
                {
                  title: "约出去（小时）",
                  key: "bookedHours",
                  align: "right",
                  render: (_, seat) => formatHours(seat.bookedHours),
                  sorter: (a, b) => a.bookedHours - b.bookedHours,
                  defaultSortOrder: "descend",
                },
                {
                  title: "预约",
                  key: "total",
                  align: "right",
                  render: (_, seat) => totalOf(seat.counts),
                  sorter: (a, b) => totalOf(a.counts) - totalOf(b.counts),
                },
                {
                  title: "签到率",
                  key: "checkInRate",
                  align: "right",
                  render: (_, seat) => formatRate(checkInRate(seat.counts)),
                  sorter: (a, b, order) =>
                    compareRate(checkInRate(a.counts), checkInRate(b.counts), order),
                },
                {
                  title: "违约",
                  key: "noShow",
                  align: "right",
                  render: (_, seat) => seat.counts.noShow,
                  sorter: (a, b) => a.counts.noShow - b.counts.noShow,
                },
              ]}
            />
          </section>

          <div className="stats-charts">
            <section className="m1-card stats-card" aria-labelledby="stats-daily">
              <h2 id="stats-daily" className="stats-card__title">
                每天的预约
              </h2>
              <StackedColumns
                label="每天的预约"
                columns={dailyColumns(data.daily)}
                series={BAR_SERIES}
                unit="次"
                busy={busy}
              />
            </section>
            <section className="m1-card stats-card" aria-labelledby="stats-hourly">
              <h2 id="stats-hourly" className="stats-card__title">
                一天里各钟点
              </h2>
              <p className="stats-card__sub">
                平均每天这个钟点约出去几个座位（共 {data.room.seats} 个）。取消的不算。
              </p>
              <StackedColumns
                label="各钟点平均约出去的座位"
                columns={hourlyColumns(data.hourly, data.days, hourSpan(data.hourly, [data.room]))}
                series={HOUR_SERIES}
                unit="个座位"
                busy={busy}
              />
            </section>
          </div>
        </div>
      )}
    </AdminFrame>
  );
}
