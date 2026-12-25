import {
  MY_RESERVATIONS_FIRST,
  MY_RESERVATIONS_MORE,
  ReservationCancelReason,
  type ReservationDto,
  type ViolationSummary,
} from "@campus/contracts";

export interface ReservationGroups {
  /** Still valid and not yet over, soonest first. */
  upcoming: ReservationDto[];
  /** Cancelled or finished, latest first: every one loaded so far. */
  history: ReservationDto[];
}

/** Where an older page of "我的预约" starts: after the last reservation already shown. */
export interface HistoryCursor {
  before: string;
  beforeId: string;
  limit: number;
}

/**
 * The page after those loaded (TASK-016): the first asks for 100, each later one for 50
 * (组长 2026-12-24); a page shorter than it asked for was the last.
 */
export function nextHistoryCursor(
  pages: ReadonlyArray<readonly ReservationDto[]>,
): HistoryCursor | undefined {
  const last = pages.at(-1);
  const end = last?.at(-1);
  if (!last || !end) return undefined;
  const asked = pages.length === 1 ? MY_RESERVATIONS_FIRST : MY_RESERVATIONS_MORE;
  if (last.length < asked) return undefined;
  return { before: end.from, beforeId: end.id, limit: MY_RESERVATIONS_MORE };
}

/** The loaded pages as one list, each reservation once even if a refetch shifted a page. */
export function mergePages(pages: ReadonlyArray<readonly ReservationDto[]>): ReservationDto[] {
  const seen = new Set<string>();
  const all: ReservationDto[] = [];
  for (const page of pages) {
    for (const r of page) {
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      all.push(r);
    }
  }
  return all;
}

/** Splits the list the API returns (newest first) into what matters now and what is past. */
export function groupReservations(
  reservations: ReadonlyArray<ReservationDto>,
  now: Date,
): ReservationGroups {
  const isUpcoming = (r: ReservationDto) =>
    r.status === "BOOKED" && new Date(r.to).getTime() > now.getTime();
  const upcoming = reservations
    .filter(isUpcoming)
    .sort((a, b) => new Date(a.from).getTime() - new Date(b.from).getTime());
  const history = reservations
    .filter((r) => !isUpcoming(r))
    .sort((a, b) => new Date(b.from).getTime() - new Date(a.from).getTime());
  return { upcoming, history };
}

/** "2 小时后开始" / "30 分钟后开始" / "进行中" for an upcoming card. */
export function describeStart(fromIso: string, toIso: string, now: Date): string {
  const from = new Date(fromIso).getTime();
  if (from <= now.getTime()) {
    return new Date(toIso).getTime() > now.getTime() ? "进行中" : "已结束";
  }
  const minutes = Math.round((from - now.getTime()) / 60_000);
  if (minutes < 60) return `${minutes} 分钟后开始`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时后开始`;
  return `${Math.floor(hours / 24)} 天后开始`;
}

const OFFLINE_REASON: Partial<Record<string, string>> = {
  [ReservationCancelReason.ROOM_REPAIR]: "自习室维修",
  [ReservationCancelReason.ROOM_BOOKING]: "自习室被整间借用",
  [ReservationCancelReason.RETIRED]: "座位停用",
  [ReservationCancelReason.HOURS_CHANGED]: "开放时间调整",
};

/** How a history row is coloured: plain, taken away by another module, or a no-show. */
export type HistoryTone = "plain" | "offline" | "no-show";

/**
 * Status text in the history table. When M2 or M3 took the room offline or a manager retired
 * the seat, the student sees why (REQ-X-06, REQ-M1-02), and a no-show says it was cancelled and
 * recorded (REQ-M1-06); their own
 * cancellations and unknown reasons keep the plain label.
 */
export function historyStatus(reservation: ReservationDto): { text: string; tone: HistoryTone } {
  if (reservation.status === "BOOKED") return { text: "已结束", tone: "plain" };
  if (reservation.cancelReason === ReservationCancelReason.NO_SHOW) {
    // A manager may void the violation (REQ-M1-06 item 11); then it no longer counts.
    return reservation.violationVoided
      ? { text: "未签到，已自动取消（违约已作废）", tone: "plain" }
      : { text: "未签到，已自动取消（记违约）", tone: "no-show" };
  }
  const why = reservation.cancelReason ? OFFLINE_REASON[reservation.cancelReason] : undefined;
  return why ? { text: `已取消：${why}`, tone: "offline" } : { text: "已取消", tone: "plain" };
}

/** "近 30 天违约 2 次": the student's own record, which never stops them booking (REQ-M1-06). */
export function describeViolations({ count, days }: ViolationSummary): string {
  return count === 0 ? `近 ${days} 天没有违约` : `近 ${days} 天违约 ${count} 次`;
}

/** Check-in opens this long before the start and closes this long after it (REQ-M1-05). */
export const CHECK_IN_MARGIN_MS = 15 * 60_000;

/**
 * When check-in closes, in ms: 15 minutes after the start, or after the booking for a slot
 * booked once it had started (the server's checkInDeadline).
 */
function checkInDeadline(reservation: ReservationDto): number {
  const from = new Date(reservation.from).getTime();
  return Math.max(from, new Date(reservation.createdAt).getTime()) + CHECK_IN_MARGIN_MS;
}

/**
 * Why the student cannot cancel at `now`, or null when they can: until check-in closes, and
 * after checking in only until the start, never a violation (REQ-M1-04). Mirrors the server's
 * cancelRule.
 */
export function whyNotCancel(reservation: ReservationDto, now: Date): string | null {
  if (reservation.status !== "BOOKED") return "这条预约已经取消或结束了";
  if (reservation.checkedInAt && now.getTime() >= new Date(reservation.from).getTime()) {
    return "已经签到，开始后不能取消";
  }
  if (now.getTime() > checkInDeadline(reservation)) return "签到已截止，不能再取消";
  return null;
}

export function canCancel(reservation: ReservationDto, now: Date): boolean {
  return whyNotCancel(reservation, now) === null;
}

/** What cancelling offers: why it is not possible (null when it is) and the warning before it. */
export interface CancelPrompt {
  blocked: string | null;
  warning: string;
}

export const CANCEL_WARNING = "取消后座位会放给别人，不能恢复。";

export function cancelPrompt(reservation: ReservationDto, now: Date): CancelPrompt {
  const started = new Date(reservation.from).getTime() <= now.getTime();
  return {
    blocked: whyNotCancel(reservation, now),
    warning: started ? "预约已经开始，现在取消不记违约，座位会放给别人。" : CANCEL_WARNING,
  };
}

/** The seat page with "再约" (REQ-M1-07): the same seat, as long as last time. */
export function rebookLink(reservation: ReservationDto): { pathname: string; search: string } {
  const minutes = Math.round(
    (new Date(reservation.to).getTime() - new Date(reservation.from).getTime()) / 60_000,
  );
  const search = new URLSearchParams({ rebook: reservation.seatId, minutes: String(minutes) });
  return { pathname: `/m1/rooms/${reservation.roomId}`, search: `?${search.toString()}` };
}

export type CheckInState = "not-open" | "open" | "closed" | "done";

/** Where a booked reservation stands for check-in at `now`; null for cancelled ones. */
export function checkInState(reservation: ReservationDto, now: Date): CheckInState | null {
  if (reservation.status !== "BOOKED") return null;
  if (reservation.checkedInAt) return "done";
  if (now.getTime() < new Date(reservation.from).getTime() - CHECK_IN_MARGIN_MS) return "not-open";
  if (now.getTime() > checkInDeadline(reservation)) return "closed";
  return "open";
}

/** The caller's reservation in `roomId` that can be checked into now, for a scanned QR code. */
export function checkInTarget(
  reservations: ReadonlyArray<ReservationDto>,
  roomId: string,
  now: Date,
): ReservationDto | undefined {
  return reservations.find((r) => r.roomId === roomId && checkInState(r, now) === "open");
}

/** "10:05": an instant as local hours and minutes, e.g. when the student checked in. */
export function formatClock(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
}
