import "./stats.css";
import { Permission, sumRooms } from "@campus/contracts";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Button, Table } from "antd";
import { Link, useSearchParams } from "react-router";
import { useMyPermissions } from "../../../lib/useMyPermissions";
import { fetchSettings } from "../api";
import { LoadError } from "../LoadError";
import { parseFormSettings } from "../reservation.model";
import { AdminFrame } from "./AdminFrame";
import { adminKeys, fetchStats } from "./admin-api";
import { StackedColumns } from "./StackedColumns";
import { StatsFilters, StatsHeadline } from "./StatsParts";
import {
  BAR_SERIES,
  compareRate,
  csvFileName,
  dailyColumns,
  formatRange,
  formatRate,
  hourlyColumns,
  hourSpan,
  type RoomRow,
  readStatsQuery,
  roomRows,
  statsCsv,
  todayIn,
  writeStatsQuery,
} from "./stats.model";

const HOUR_SERIES = BAR_SERIES.filter((s) => s.key !== "cancelled");

/** Hands the viewer a file made in the page, e.g. the room table as CSV. */
function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  // Revoked once the browser has taken the file; revoking at once can cancel the download.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Operations statistics (REQ-M1-08) for holders of "看运营统计": a range of days, optionally one
 * building, read as the check-in rate first, then by day, by clock hour and by room. Only totals
 * appear; no student does (组长 2026-12-24).
 */
export function AdminStatsPage() {
  const allowed = useMyPermissions().has(Permission.M1_STATS_READ);
  const settings = useQuery({ queryKey: ["m1", "settings"], queryFn: fetchSettings });
  const today = todayIn(parseFormSettings(settings.data ?? []).timezone);
  const [params, setParams] = useSearchParams();
  const query = readStatsQuery(params, today);
  const stats = useQuery({
    queryKey: adminKeys.stats(query),
    queryFn: () => fetchStats(query),
    // "Today" depends on M1's zone, so the default range waits for the settings.
    enabled: allowed && settings.isFetched,
    placeholderData: keepPreviousData,
  });
  const filter = (change: Parameters<typeof writeStatsQuery>[1]) =>
    setParams((prev) => writeStatsQuery(prev, change), { replace: true });
  const data = stats.data;
  const totals = data ? sumRooms(data.rooms) : null;
  const busy = stats.isFetching && stats.isPlaceholderData;
  const range = writeStatsQuery(new URLSearchParams(), query).toString();

  return (
    <AdminFrame
      title="运营统计"
      need={Permission.M1_STATS_READ}
      lede="按开始时间统计所选日期里的预约，日期按北京时间算。只有汇总数字，看不到具体学生。"
    >
      <StatsFilters
        from={query.from}
        to={query.to}
        today={today}
        onRange={filter}
        building={{
          value: query.building,
          options: data?.buildings ?? [],
          onChange: (building) => filter({ building }),
        }}
      />

      {stats.isError ? (
        <LoadError what="运营统计" error={stats.error} onRetry={() => stats.refetch()} />
      ) : !data || !totals ? (
        <p className="state">正在统计…</p>
      ) : (
        <div className="stats-body" data-busy={busy || undefined}>
          <p className="stats-scope">
            {formatRange(data.from, data.to)}，共 {data.days} 天
            {query.building ? `，${query.building}` : "，全部楼宇"}，{data.rooms.length} 间自习室、
            {totals.seats} 个座位
          </p>
          <StatsHeadline
            counts={totals.counts}
            usedSeatHours={totals.usedSeatHours}
            openSeatHours={totals.openSeatHours}
          />

          <div className="stats-charts">
            <section className="m1-card stats-card" aria-labelledby="stats-daily">
              <h2 id="stats-daily" className="stats-card__title">
                每天的预约
              </h2>
              <p className="stats-card__sub">每根柱子是那天开始的预约，按结果分颜色。</p>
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
                平均每天这个钟点约出去几个座位（共 {totals.seats} 个）。取消的不算。
              </p>
              <StackedColumns
                label="各钟点平均约出去的座位"
                columns={hourlyColumns(
                  data.hourly,
                  data.days,
                  hourSpan(
                    data.hourly,
                    data.rooms.filter((room) => room.isActive),
                  ),
                )}
                series={HOUR_SERIES}
                unit="个座位"
                busy={busy}
              />
            </section>
          </div>

          <section className="m1-card stats-card" aria-labelledby="stats-rooms">
            <header className="stats-card__head">
              <div>
                <h2 id="stats-rooms" className="stats-card__title">
                  各自习室
                </h2>
                <p className="stats-card__sub">点名称看每个座位。表头可以排序。</p>
              </div>
              <Button
                onClick={() => download(csvFileName(query), statsCsv(data.rooms), "text/csv")}
                disabled={data.rooms.length === 0}
              >
                导出表格（CSV）
              </Button>
            </header>
            <Table<RoomRow>
              rowKey="id"
              size="middle"
              dataSource={roomRows(data.rooms)}
              pagination={{ pageSize: 20, hideOnSinglePage: true, showSizeChanger: false }}
              scroll={{ x: 820 }}
              locale={{ emptyText: "这里还没有自习室" }}
              columns={[
                {
                  title: "自习室",
                  key: "room",
                  render: (_, row) => (
                    <span className="stats-room">
                      <Link to={`/m1/admin/stats/rooms/${encodeURIComponent(row.id)}?${range}`}>
                        {row.code} {row.name}
                      </Link>
                      {row.isActive ? null : <span className="admin-flag">已注销</span>}
                    </span>
                  ),
                  sorter: (a, b) => a.code.localeCompare(b.code),
                },
                {
                  title: "楼宇",
                  dataIndex: "building",
                  sorter: (a, b) => a.building.localeCompare(b.building, "zh-CN"),
                },
                {
                  title: "座位",
                  dataIndex: "seats",
                  align: "right",
                  sorter: (a, b) => a.seats - b.seats,
                },
                {
                  title: "预约",
                  dataIndex: "total",
                  align: "right",
                  sorter: (a, b) => a.total - b.total,
                },
                {
                  title: "签到率",
                  key: "checkInRate",
                  align: "right",
                  render: (_, row) => formatRate(row.checkInRate),
                  sorter: (a, b, order) => compareRate(a.checkInRate, b.checkInRate, order),
                },
                {
                  title: "违约率",
                  key: "noShowRate",
                  align: "right",
                  render: (_, row) => formatRate(row.noShowRate),
                  sorter: (a, b, order) => compareRate(a.noShowRate, b.noShowRate, order),
                },
                {
                  title: "取消",
                  dataIndex: "cancelled",
                  align: "right",
                  sorter: (a, b) => a.cancelled - b.cancelled,
                },
                {
                  title: "利用率（估算）",
                  key: "utilization",
                  align: "right",
                  render: (_, row) => formatRate(row.utilization),
                  sorter: (a, b, order) => compareRate(a.utilization, b.utilization, order),
                },
              ]}
            />
          </section>
        </div>
      )}
    </AdminFrame>
  );
}
