import type { ReservationDto } from "@campus/contracts";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { App as AntApp, Button, Table, Tag } from "antd";
import { Link } from "react-router";
import { cancelReservation, fetchMyReservations, fetchMyViolations, fetchSettings } from "./api";
import { LoadError } from "./LoadError";
import { M1Page } from "./M1Page";
import {
  describeViolations,
  groupReservations,
  type HistoryCursor,
  type HistoryTone,
  historyStatus,
  mergePages,
  nextHistoryCursor,
  rebookLink,
} from "./my-reservations.model";
import { describeError, formatWindow, parseFormSettings } from "./reservation.model";
import { UpcomingCard } from "./UpcomingCard";
import { useNow } from "./useNow";

const TONE_COLOR: Record<HistoryTone, string> = {
  plain: "default",
  offline: "orange",
  "no-show": "red",
};

/**
 * REQ-M1-04 (cancel), REQ-M1-05 (check in) and the list half of REQ-M1-07: what is coming up,
 * as cards with their actions, and a folded history whose rows book the same seat again
 * (REQ-M1-07), in design B (REQ-M1-13). The latest 100 come first; older ones load 50 at a
 * time on request (TASK-016).
 */
export function MyReservationsPage() {
  const { message } = AntApp.useApp();
  const queryClient = useQueryClient();
  const now = useNow();
  const reservations = useInfiniteQuery({
    queryKey: ["m1", "reservations", "me", "pages"],
    queryFn: ({ pageParam }) => fetchMyReservations(pageParam),
    initialPageParam: null as HistoryCursor | null,
    getNextPageParam: (_last, pages) => nextHistoryCursor(pages),
    // A page left open picks up check-ins, cancellations and no-shows when the student returns.
    refetchOnWindowFocus: true,
  });
  const settings = useQuery({ queryKey: ["m1", "settings"], queryFn: fetchSettings });
  const violations = useQuery({ queryKey: ["m1", "violations", "me"], queryFn: fetchMyViolations });
  const timezone = parseFormSettings(settings.data ?? []).timezone;

  const cancel = useMutation({
    mutationFn: (id: string) => cancelReservation(id),
    onSuccess: (dto) => {
      message.success(`${dto.roomName} ${dto.seatCode} 号座的预约已取消`);
      queryClient.invalidateQueries({ queryKey: ["m1"] });
    },
    onError: (error: unknown) => {
      message.error(describeError(error, "取消失败，请稍后再试"));
    },
  });

  const groups = groupReservations(mergePages(reservations.data?.pages ?? []), now);

  return (
    <M1Page labelledBy="my-reservations-title" className="reservations-page">
      <header className="m1-head">
        <div>
          <p className="m1-head__crumb">
            <Link to="/m1/rooms">自习室</Link> › 我的预约
          </p>
          <h1 id="my-reservations-title" className="m1-head__title">
            我的预约
          </h1>
          <p className="m1-head__lede">
            开始前 15 分钟会提醒你签到；开始后 15
            分钟还没签到，预约自动取消并记一次违约。来不了就在签到截止前取消，不记违约。
          </p>
        </div>
        {violations.data ? (
          <p
            className="reservations-violations"
            data-testid="violations"
            data-count={violations.data.count}
          >
            <strong>{describeViolations(violations.data)}</strong>
            <span>违约只做记录，不影响继续预约</span>
          </p>
        ) : null}
      </header>

      {reservations.isPending ? <p className="state">正在加载…</p> : null}
      {reservations.isError ? (
        <LoadError
          what="你的预约"
          error={reservations.error}
          onRetry={() => reservations.refetch()}
        />
      ) : null}

      {reservations.data ? (
        <section aria-labelledby="upcoming-title" className="reservations-upcoming">
          <h2 id="upcoming-title" className="reservations__title">
            即将开始 <small>{groups.upcoming.length}</small>
          </h2>
          {groups.upcoming.length === 0 ? (
            <p className="state">
              没有有效预约。去 <Link to="/m1/rooms">自习室</Link> 选个时段挑座位吧。
            </p>
          ) : (
            <ul className="reservation-cards">
              {groups.upcoming.map((r) => (
                <UpcomingCard
                  key={r.id}
                  reservation={r}
                  now={now}
                  timeZone={timezone}
                  cancelling={cancel.isPending && cancel.variables === r.id}
                  onCancel={() => cancel.mutate(r.id)}
                />
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {groups.history.length > 0 ? (
        <details className="reservations-history m1-card">
          <summary className="reservations__title">
            历史记录 <small>{groups.history.length} 条</small>
          </summary>
          <Table<ReservationDto>
            rowKey="id"
            dataSource={groups.history}
            pagination={false}
            size="small"
            columns={[
              { title: "时段", render: (_, r) => formatWindow(r.from, r.to, timezone) },
              {
                title: "自习室",
                render: (_, r) => (
                  <Link to={`/m1/rooms/${r.roomId}`}>
                    {r.roomName}（{r.roomCode}）
                  </Link>
                ),
              },
              { title: "座位", dataIndex: "seatCode" },
              {
                title: "状态",
                render: (_, r) => {
                  const status = historyStatus(r);
                  return <Tag color={TONE_COLOR[status.tone]}>{status.text}</Tag>;
                },
              },
              {
                title: <span className="m1-sr-only">操作</span>,
                align: "right",
                render: (_, r) => (
                  <Link
                    to={rebookLink(r)}
                    className="reservations-history__rebook"
                    data-testid={`rebook-${r.id}`}
                    aria-label={`再约 ${r.roomName} ${r.seatCode} 号座`}
                  >
                    再约
                  </Link>
                ),
              },
            ]}
          />
          <div className="reservations-history__more">
            {reservations.hasNextPage ? (
              <Button
                onClick={() => reservations.fetchNextPage()}
                loading={reservations.isFetchingNextPage}
              >
                加载更早的预约
              </Button>
            ) : (
              <p>以上是你的全部预约。</p>
            )}
            {reservations.isFetchNextPageError ? (
              <p role="alert">没有加载出来，请再点一次。</p>
            ) : null}
          </div>
        </details>
      ) : null}
    </M1Page>
  );
}
