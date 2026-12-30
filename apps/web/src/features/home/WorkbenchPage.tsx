import "./workbench.css";
import { Permission } from "@campus/contracts";
import { type UseQueryResult, useQuery } from "@tanstack/react-query";
import { Fragment, type ReactNode } from "react";
import { Link } from "react-router";
import { useSession } from "../../lib/app-context";
import { useMyPermissions } from "../../lib/useMyPermissions";
import {
  fetchAdminRooms,
  fetchPermissionAudit,
  fetchRoles,
  fetchStats,
  fetchViolations,
} from "../m1/admin/admin-api";
import { fetchMyReservations, fetchMyViolations, fetchSettings } from "../m1/api";
import { describeStart, describeViolations } from "../m1/my-reservations.model";
import { formatWindow, parseFormSettings } from "../m1/reservation.model";
import { useNow } from "../m1/useNow";
import { fetchNotifications, notificationQueryKey } from "../notifications/api";
import {
  approvalsSummary,
  auditSummary,
  type CardKey,
  customRoles,
  formatDue,
  greeting,
  M2_PATHS,
  myBookingsSummary,
  nextReservation,
  recentViolations,
  roleNames,
  roomsSummary,
  ticketsSummary,
  todayStats,
  workbenchCards,
} from "./workbench.model";
import { fetchMyBookings, fetchMyTickets, fetchPendingApprovals } from "./workbench-api";

interface CardProps<T> {
  id: CardKey;
  title: string;
  /** What failed to load, said as "没能读出{what}". */
  what: string;
  query: UseQueryResult<T>;
  render: (data: T) => ReactNode;
  actions: ReactNode;
}

/**
 * One card: its own load, its own error and retry, so one failure leaves the others. Numbers
 * already shown stay when a later refresh fails, with a note that they may be out of date.
 */
function Card<T>({ id, title, what, query, render, actions }: CardProps<T>) {
  const retry = (
    <button type="button" disabled={query.isFetching} onClick={() => void query.refetch()}>
      {query.isFetching ? "重试中…" : "重试"}
    </button>
  );
  return (
    <section className="wb-card" data-card={id} aria-labelledby={`wb-${id}`}>
      <h2 id={`wb-${id}`} className="wb-card__title">
        {title}
      </h2>
      <div className="wb-card__body">
        {query.data !== undefined ? (
          <>
            {render(query.data)}
            {query.isError ? <p className="wb-note">最新的数字没能读出，这是上次的。</p> : null}
          </>
        ) : query.isError ? (
          <div className="wb-card__error" role="alert">
            <p>没能读出{what}。</p>
            {retry}
          </div>
        ) : (
          <p className="wb-card__wait">正在读取…</p>
        )}
      </div>
      <div className="wb-card__actions">{actions}</div>
    </section>
  );
}

function Figure({ value, unit, note }: { value: ReactNode; unit: string; note?: ReactNode }) {
  return (
    <>
      <p className="wb-figure">
        <b>{value}</b> {unit}
      </p>
      {note ? <p className="wb-note">{note}</p> : null}
    </>
  );
}

const Go = ({ to, children, main }: { to: string; children: ReactNode; main?: boolean }) => (
  <Link to={to} className={main ? "wb-go wb-go--main" : "wb-go"}>
    {children}
  </Link>
);

/**
 * The page everyone lands on after signing in (REQ-M1-14, TASK-085): only the cards that fit
 * the person's permissions (REQ-X-07), deadlines first. Each card reads an existing endpoint;
 * what M2 or M3 cannot answer yet is a way in without a number.
 */
export function WorkbenchPage() {
  const session = useSession();
  const me = session?.user.sub ?? "";
  const roles = session?.user.roles ?? [];
  const mine = useMyPermissions();
  // Only who sees every ticket can count those still waiting for a maintainer.
  const seesAllTickets = mine.has(Permission.M3_TICKET_READ_ALL);
  const now = useNow();
  const settings = useQuery({ queryKey: ["m1", "settings"], queryFn: fetchSettings });
  const timeZone = parseFormSettings(settings.data ?? []).timezone;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone }).format(now);
  const cards = workbenchCards(mine.permissions);
  const show = (key: CardKey) => cards.includes(key);

  const approvals = useQuery({
    queryKey: ["m2", "bookings", "pending-approvals"],
    queryFn: fetchPendingApprovals,
    enabled: show("approvals"),
  });
  const bookings = useQuery({
    queryKey: ["m2", "bookings", "mine"],
    queryFn: fetchMyBookings,
    enabled: show("myBookings"),
  });
  const tickets = useQuery({
    queryKey: ["m3", "tickets"],
    queryFn: fetchMyTickets,
    enabled: show("tickets") || show("myTickets"),
  });
  const rooms = useQuery({
    queryKey: ["m1", "admin", "rooms"],
    queryFn: fetchAdminRooms,
    enabled: show("rooms"),
  });
  const violations = useQuery({
    queryKey: ["m1", "admin", "violations", {}],
    queryFn: () => fetchViolations({}),
    enabled: show("violations"),
  });
  const stats = useQuery({
    queryKey: ["m1", "admin", "stats", { from: today, to: today }],
    queryFn: () => fetchStats({ from: today, to: today }),
    enabled: show("stats") && settings.isFetched,
  });
  const roleList = useQuery({
    queryKey: ["platform", "roles"],
    queryFn: fetchRoles,
    enabled: show("system"),
  });
  const auditLog = useQuery({
    queryKey: ["platform", "permission-audit"],
    queryFn: fetchPermissionAudit,
    enabled: show("audit"),
  });
  const reservations = useQuery({
    queryKey: ["m1", "reservations", "me"],
    queryFn: () => fetchMyReservations(),
    enabled: show("nextReservation"),
  });
  const myViolations = useQuery({
    queryKey: ["m1", "violations", "me"],
    queryFn: fetchMyViolations,
    enabled: show("myViolations"),
  });
  const inbox = useQuery({
    queryKey: notificationQueryKey(me || "anonymous"),
    queryFn: fetchNotifications,
    enabled: Boolean(session),
  });

  const content: Record<CardKey, () => ReactNode> = {
    approvals: () => (
      <Card
        id="approvals"
        title="待我审批"
        what="待审批的整教室申请"
        query={approvals}
        render={(list) => {
          const s = approvalsSummary(list);
          return (
            <Figure
              value={s.count}
              unit="条"
              note={
                s.count === 0
                  ? "没有要审批的申请"
                  : s.earliestDue
                    ? `最早 ${formatDue(s.earliestDue, timeZone)} 到期，过期自动撤销`
                    : null
              }
            />
          );
        }}
        actions={
          <Go to={M2_PATHS.approvals} main>
            去审批
          </Go>
        }
      />
    ),
    myBookings: () => (
      <Card
        id="myBookings"
        title="我的整教室申请"
        what="你的整教室申请"
        query={bookings}
        render={(list) => {
          const s = myBookingsSummary(list);
          return <Figure value={s.pending} unit="条待审批" note={`已通过 ${s.approved} 条`} />;
        }}
        actions={
          <>
            <Go to={M2_PATHS.mine}>查看</Go>
            <Go to={M2_PATHS.create}>新建申请</Go>
          </>
        }
      />
    ),
    tickets: () => (
      <Card
        id="tickets"
        title="报修工单"
        what="报修工单"
        query={tickets}
        render={(list) => {
          const s = ticketsSummary(list, me, seesAllTickets);
          return seesAllTickets ? (
            <Figure value={s.waiting ?? 0} unit="张等派单" note={`处理中 ${s.inProgress} 张`} />
          ) : (
            <Figure
              value={s.assignedOpen}
              unit="张派给我、还没修完"
              note="等派单的工单在工单页里看"
            />
          );
        }}
        actions={
          <Go to="/m3" main>
            去处理
          </Go>
        }
      />
    ),
    rooms: () => (
      <Card
        id="rooms"
        title="自习室"
        what="自习室"
        query={rooms}
        render={(list) => {
          const s = roomsSummary(list);
          return (
            <Figure
              value={s.active}
              unit="间开放中"
              note={s.retired ? `已注销 ${s.retired} 间` : null}
            />
          );
        }}
        actions={<Go to="/m1/admin/rooms">管理自习室</Go>}
      />
    ),
    violations: () => (
      <Card
        id="violations"
        title="违约记录"
        what="违约记录"
        query={violations}
        render={(list) => (
          <Figure value={recentViolations(list, now)} unit="条" note="最近 7 天还有效的违约" />
        )}
        actions={<Go to="/m1/admin/violations">查看违约</Go>}
      />
    ),
    stats: () => (
      <Card
        id="stats"
        title="今天的自习室"
        what="今天的统计"
        query={stats}
        render={(overview) => {
          const s = todayStats(overview);
          return (
            <Figure
              value={s.bookings}
              unit="次预约"
              note={`签到率 ${s.checkInRate === null ? "—" : `${Number((s.checkInRate * 100).toFixed(1))}%`}`}
            />
          );
        }}
        actions={<Go to="/m1/admin/stats">运营统计</Go>}
      />
    ),
    system: () => (
      <Card
        id="system"
        title="角色和权限"
        what="角色"
        query={roleList}
        render={(list) => (
          <Figure value={customRoles(list)} unit="个自建角色" note="另有 6 个内置角色" />
        )}
        actions={
          <>
            <Go to="/m1/admin/roles">角色和权限</Go>
            <Go to="/m1/admin/users">用户</Go>
            <Go to="/m1/admin/audit">变更记录</Go>
          </>
        }
      />
    ),
    audit: () => (
      <Card
        id="audit"
        title="权限变更记录"
        what="权限变更记录"
        query={auditLog}
        render={(list) => {
          const s = auditSummary(list, new Date());
          return (
            <Figure
              value={s.recent}
              unit="次变更（近 7 天）"
              note={s.latest ? `最近：${s.latest.target}，${s.latest.summary}` : "还没有变更"}
            />
          );
        }}
        actions={<Go to="/m1/admin/audit">查看记录</Go>}
      />
    ),
    nextReservation: () => (
      <Card
        id="nextReservation"
        title="下一个预约"
        what="你的预约"
        query={reservations}
        render={(list) => {
          const next = nextReservation(list, now);
          if (!next) return <p className="wb-note">还没有预约。</p>;
          const r = next.reservation;
          return (
            <>
              <p className="wb-figure wb-figure--text">
                <b>
                  {r.roomName} {r.seatCode} 号座
                </b>
              </p>
              <p className="wb-note">
                {formatWindow(r.from, r.to, timeZone)} ·{" "}
                <span data-checkin={next.checkIn ?? undefined}>
                  {next.checkIn === "open"
                    ? "现在可以签到"
                    : next.checkIn === "done"
                      ? "已签到"
                      : describeStart(r.from, r.to, now)}
                </span>
              </p>
            </>
          );
        }}
        actions={
          <Go to="/m1/reservations" main>
            我的预约
          </Go>
        }
      />
    ),
    findSeat: () => (
      <section className="wb-card" data-card="findSeat" aria-labelledby="wb-findSeat">
        <h2 id="wb-findSeat" className="wb-card__title">
          找座位
        </h2>
        <div className="wb-card__body">
          <p className="wb-note">先选什么时候来，再挑一间有空位的自习室。</p>
        </div>
        <div className="wb-card__actions">
          <Go to="/m1/rooms" main>
            去找座位
          </Go>
        </div>
      </section>
    ),
    myViolations: () => (
      <Card
        id="myViolations"
        title="我的违约"
        what="你的违约次数"
        query={myViolations}
        render={(summary) => (
          <Figure
            value={summary.count}
            unit="次"
            note={`${describeViolations(summary)}；只做记录，不影响预约`}
          />
        )}
        actions={<Go to="/m1/reservations">查看预约记录</Go>}
      />
    ),
    myTickets: () => (
      <Card
        id="myTickets"
        title="我的报修"
        what="你的报修"
        query={tickets}
        render={(list) => (
          <Figure value={ticketsSummary(list, me, seesAllTickets).reportedOpen} unit="张还没完成" />
        )}
        actions={<Go to="/m3">报修工单</Go>}
      />
    ),
    messages: () => (
      <Card
        id="messages"
        title="消息"
        what="消息"
        query={inbox}
        render={(data) => <Figure value={data.unreadCount} unit="条未读" />}
        actions={<Go to="/notifications">消息中心</Go>}
      />
    ),
  };

  return (
    <div className="wb">
      <header className="wb-head">
        <p className="wb-head__date">
          {new Intl.DateTimeFormat("zh-CN", {
            timeZone,
            month: "long",
            day: "numeric",
            weekday: "long",
          }).format(now)}
        </p>
        <h1 className="wb-head__title">
          {session?.user.displayName}，{greeting(now, timeZone)}
        </h1>
        <p className="wb-head__roles">{roleNames(roles)}</p>
      </header>
      {mine.error ? (
        <p className="wb-warn" role="status">
          暂时无法确认你的管理权限，自习室管理的卡片稍后再看。
        </p>
      ) : null}
      {mine.ready ? (
        <div className="wb-grid">
          {cards.map((key) => (
            <Fragment key={key}>{content[key]()}</Fragment>
          ))}
        </div>
      ) : (
        <p className="wb-card__wait">正在确认你能用哪些功能…</p>
      )}
    </div>
  );
}
