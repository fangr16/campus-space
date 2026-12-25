import {
  type AdminRoom,
  type AdminViolation,
  checkInRate,
  Permission,
  type RepairTicketDto,
  type ReservationDto,
  Role,
  type RoleDto,
  type StatsOverview,
  sumRooms,
  totalOf,
} from "@campus/contracts";
import { checkInState, groupReservations } from "../m1/my-reservations.model";

/* The workbench (REQ-M1-14, TASK-085): which cards a person sees and what each one counts. */

export type CardKey =
  | "approvals"
  | "myBookings"
  | "tickets"
  | "rooms"
  | "violations"
  | "stats"
  | "system"
  | "nextReservation"
  | "findSeat"
  | "myViolations"
  | "myTickets"
  | "messages";

const has = (list: readonly string[], item: string) => list.includes(item);

/**
 * The cards in the order 组长 approved on 2026-12-24: work with a deadline first (approvals
 * expire, tickets escalate), then room management, statistics, system management and the
 * student's own cards; messages for everyone. M2 and M3 still go by token roles, M1 by the
 * permissions platform reports now.
 */
export function workbenchCards(
  roles: readonly string[],
  permissions: readonly string[],
): CardKey[] {
  const admin = has(roles, Role.ADMIN);
  const cards: CardKey[] = [];
  if (admin || has(roles, Role.APPROVER)) cards.push("approvals");
  if (admin || has(roles, Role.APPROVER) || has(roles, Role.ROOM_MANAGER)) cards.push("myBookings");
  if (admin || has(roles, Role.MAINTAINER)) cards.push("tickets");
  if (has(permissions, Permission.M1_ROOM_MANAGE)) cards.push("rooms");
  if (has(permissions, Permission.M1_VIOLATION_VOID)) cards.push("violations");
  if (has(permissions, Permission.M1_STATS_READ)) cards.push("stats");
  if (has(permissions, Permission.ROLE_MANAGE)) cards.push("system");
  if (has(roles, Role.STUDENT))
    cards.push("nextReservation", "findSeat", "myViolations", "myTickets");
  cards.push("messages");
  return cards;
}

/** Where the M2 pages live on main (TASK-025); this branch still has the old placeholder. */
export const M2_PATHS = { approvals: "/m2/approvals", mine: "/m2", create: "/m2/new" } as const;

/** What M2 tells about a booking; only these fields are read. */
export interface BookingSummary {
  status: string;
  expiresAt?: string | null;
}

export function approvalsSummary(pending: readonly BookingSummary[]) {
  const due = pending
    .map((b) => b.expiresAt)
    .filter((at): at is string => Boolean(at))
    .sort();
  return { count: pending.length, earliestDue: due[0] ?? null };
}

export function myBookingsSummary(mine: readonly BookingSummary[]) {
  return {
    pending: mine.filter((b) => b.status === "PENDING").length,
    approved: mine.filter((b) => b.status === "APPROVED").length,
  };
}

const OPEN_WORK: ReadonlySet<string> = new Set([
  "DISPATCHED",
  "IN_PROGRESS",
  "ESCALATED",
  "REWORK",
]);
const FINISHED: ReadonlySet<string> = new Set(["ACCEPTED", "CANCELLED"]);

/**
 * M3 lists the tickets a person reported or was given, and every ticket to an administrator.
 * So how many wait for dispatch is known to administrators only; a maintainer gets null there.
 */
export function ticketsSummary(tickets: readonly RepairTicketDto[], me: string, admin: boolean) {
  return {
    assignedOpen: tickets.filter((t) => t.assigneeId === me && OPEN_WORK.has(t.status)).length,
    inProgress: tickets.filter((t) => OPEN_WORK.has(t.status)).length,
    waiting: admin ? tickets.filter((t) => t.status === "REPORTED").length : null,
    reportedOpen: tickets.filter((t) => t.reporterId === me && !FINISHED.has(t.status)).length,
  };
}

export function roomsSummary(rooms: readonly AdminRoom[]) {
  return {
    active: rooms.filter((r) => r.isActive).length,
    retired: rooms.filter((r) => !r.isActive).length,
  };
}

const WEEK_MS = 7 * 24 * 3_600_000;

/** Violations from the last 7 days that nobody voided; the list holds the latest 200. */
export function recentViolations(violations: readonly AdminViolation[], now: Date): number {
  return violations.filter(
    (v) => v.voided === null && now.getTime() - new Date(v.occurredAt).getTime() <= WEEK_MS,
  ).length;
}

export function todayStats(overview: StatsOverview) {
  const { counts } = sumRooms(overview.rooms);
  return { bookings: totalOf(counts), checkInRate: checkInRate(counts) };
}

export function customRoles(roles: readonly RoleDto[]): number {
  return roles.filter((r) => !r.builtIn).length;
}

/** The student's next reservation and whether it can be checked into now. */
export function nextReservation(reservations: readonly ReservationDto[], now: Date) {
  const next = groupReservations(reservations, now).upcoming[0];
  return next ? { reservation: next, checkIn: checkInState(next, now) } : null;
}

const ROLE_NAMES: Readonly<Record<string, string>> = {
  [Role.STUDENT]: "学生",
  [Role.ROOM_MANAGER]: "教室管理员",
  [Role.OPS_MANAGER]: "运营管理员",
  [Role.APPROVER]: "审批人",
  [Role.MAINTAINER]: "维修人员",
  [Role.ADMIN]: "系统管理员",
};

/** "教室管理员、审批人"; a created role shows its code, since tokens carry no names. */
export function roleNames(roles: readonly string[]): string {
  return roles.length === 0 ? "没有角色" : roles.map((r) => ROLE_NAMES[r] ?? r).join("、");
}

/** "下午好" by the hour in the rooms' zone. */
export function greeting(now: Date, timeZone: string): string {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", hourCycle: "h23" }).format(now),
  );
  if (hour < 5) return "夜深了";
  if (hour < 11) return "早上好";
  if (hour < 13) return "中午好";
  if (hour < 18) return "下午好";
  return "晚上好";
}

/** "12 月 26 日 10:00" in the rooms' zone. */
export function formatDue(iso: string, timeZone: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("zh-CN", {
      timeZone,
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date(iso))
      .map((p) => [p.type, p.value]),
  );
  return `${parts.month} 月 ${parts.day} 日 ${parts.hour}:${parts.minute}`;
}
