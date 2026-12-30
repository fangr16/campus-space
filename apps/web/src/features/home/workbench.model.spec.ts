import {
  type AdminRoom,
  type AdminViolation,
  defaultPermissionsOf,
  NO_OUTCOMES,
  Permission,
  type RepairTicketDto,
  type ReservationDto,
  Role,
  type RoleDto,
  type StatsOverview,
} from "@campus/contracts";
import { describe, expect, it } from "vitest";
import {
  approvalsSummary,
  auditSummary,
  customRoles,
  formatDue,
  greeting,
  myBookingsSummary,
  nextReservation,
  recentViolations,
  roleNames,
  roomsSummary,
  ticketsSummary,
  todayStats,
  workbenchCards,
} from "./workbench.model";

const ALL = Object.values(Permission);

const of = (...roles: Role[]) => [...new Set(roles.flatMap((r) => defaultPermissionsOf(r)))];

describe("workbenchCards (组长 2026-12-24, REQ-X-07)", () => {
  it("gives a student their own cards and messages", () => {
    expect(workbenchCards(of(Role.STUDENT))).toEqual([
      "nextReservation",
      "findSeat",
      "myViolations",
      "myTickets",
      "messages",
    ]);
  });

  it("puts approvals before room management for 李老师 (room manager and approver)", () => {
    expect(workbenchCards(of(Role.ROOM_MANAGER, Role.APPROVER))).toEqual([
      "approvals",
      "myBookings",
      "rooms",
      "violations",
      "messages",
    ]);
  });

  it("gives each other role its own work", () => {
    expect(workbenchCards(of(Role.MAINTAINER))).toEqual(["tickets", "messages"]);
    expect(workbenchCards(of(Role.OPS_MANAGER))).toEqual(["stats", "messages"]);
    expect(workbenchCards(of(Role.APPROVER))).toEqual(["approvals", "myBookings", "messages"]);
  });

  it("gives an administrator every card in deadline order, the student's own last", () => {
    expect(workbenchCards(ALL)).toEqual([
      "approvals",
      "myBookings",
      "tickets",
      "rooms",
      "violations",
      "stats",
      "system",
      "nextReservation",
      "findSeat",
      "myViolations",
      "myTickets",
      "messages",
    ]);
  });

  it("puts a student's own cards after the work of their other roles", () => {
    expect(workbenchCards(of(Role.STUDENT, Role.APPROVER))).toEqual([
      "approvals",
      "myBookings",
      "nextReservation",
      "findSeat",
      "myViolations",
      "myTickets",
      "messages",
    ]);
  });

  it("follows single permissions of a created role, and leaves someone holding nothing messages", () => {
    expect(workbenchCards([Permission.M1_VIOLATION_READ])).toEqual(["violations", "messages"]);
    expect(workbenchCards([Permission.M1_LAYOUT_MANAGE])).toEqual(["rooms", "messages"]);
    expect(workbenchCards([Permission.M3_TICKET_WORK])).toEqual(["tickets", "messages"]);
    expect(workbenchCards([])).toEqual(["messages"]);
    // The change log has its own card only for those who cannot manage roles (TASK-088).
    expect(workbenchCards([Permission.AUDIT_READ])).toEqual(["audit", "messages"]);
    expect(workbenchCards(ALL)).not.toContain("audit");
  });
});

describe("what each card counts", () => {
  it("counts pending approvals and finds the earliest deadline", () => {
    expect(
      approvalsSummary([
        { status: "PENDING", expiresAt: "2026-12-27T02:00:00.000Z" },
        { status: "PENDING", expiresAt: "2026-12-26T02:00:00.000Z" },
        { status: "PENDING", expiresAt: null },
      ]),
    ).toEqual({ count: 3, earliestDue: "2026-12-26T02:00:00.000Z" });
    expect(approvalsSummary([])).toEqual({ count: 0, earliestDue: null });
    expect(
      myBookingsSummary([{ status: "PENDING" }, { status: "APPROVED" }, { status: "EXPIRED" }]),
    ).toEqual({ pending: 1, approved: 1 });
  });

  const ticket = (patch: Partial<RepairTicketDto>) =>
    ({
      id: "t",
      reporterId: "s1",
      assigneeId: null,
      status: "REPORTED",
      ...patch,
    }) as RepairTicketDto;

  it("counts a maintainer's open work, and what waits for dispatch only for an administrator", () => {
    const tickets = [
      ticket({ status: "REPORTED" }),
      ticket({ status: "DISPATCHED", assigneeId: "w1" }),
      ticket({ status: "REWORK", assigneeId: "w1" }),
      ticket({ status: "DONE", assigneeId: "w1" }),
      ticket({ status: "IN_PROGRESS", assigneeId: "w2" }),
      ticket({ status: "ACCEPTED", reporterId: "s1" }),
    ];
    expect(ticketsSummary(tickets, "w1", false)).toMatchObject({ assignedOpen: 2, waiting: null });
    expect(ticketsSummary(tickets, "admin", true)).toMatchObject({ waiting: 1, inProgress: 3 });
    // The reporter's tickets not accepted or cancelled yet.
    expect(ticketsSummary(tickets, "s1", false).reportedOpen).toBe(5);
  });

  it("counts open and retired rooms, recent standing violations and custom roles", () => {
    expect(
      roomsSummary([{ isActive: true }, { isActive: true }, { isActive: false }] as AdminRoom[]),
    ).toEqual({ active: 2, retired: 1 });
    const now = new Date("2026-12-24T08:00:00Z");
    const v = (occurredAt: string, voided: unknown = null) =>
      ({ occurredAt, voided }) as AdminViolation;
    expect(
      recentViolations(
        [
          v("2026-12-24T01:00:00Z"),
          v("2026-12-17T09:00:00Z"),
          v("2026-12-17T07:00:00Z"),
          v("2026-12-23T01:00:00Z", { at: "x", byName: "李老师", reason: "屏幕坏了" }),
        ],
        now,
      ),
    ).toBe(2);
    expect(customRoles([{ builtIn: true }, { builtIn: false }] as RoleDto[])).toBe(1);
  });

  it("sums today's bookings and check-in rate over the rooms", () => {
    const room = (checkedIn: number, noShow: number, pending: number) => ({
      counts: { ...NO_OUTCOMES, checkedIn, noShow, pending },
      seats: 10,
      usedSeatHours: 0,
      openSeatHours: 0,
    });
    const overview = { rooms: [room(3, 1, 2), room(1, 0, 0)] } as unknown as StatsOverview;
    expect(todayStats(overview)).toEqual({ bookings: 7, checkInRate: 0.8 });
  });

  it("finds the next reservation and whether it can be checked into", () => {
    const now = new Date("2026-12-24T05:50:00Z");
    const r = (id: string, from: string, to: string) =>
      ({
        id,
        status: "BOOKED",
        from,
        to,
        checkedInAt: null,
        createdAt: "2026-12-24T01:00:00Z",
      }) as ReservationDto;
    const later = r("later", "2026-12-24T08:00:00Z", "2026-12-24T09:00:00Z");
    const soon = r("soon", "2026-12-24T06:00:00Z", "2026-12-24T07:00:00Z");
    expect(nextReservation([later, soon], now)).toMatchObject({
      reservation: { id: "soon" },
      checkIn: "open",
    });
    expect(nextReservation([], now)).toBeNull();
  });
});

describe("words on the page", () => {
  it("names roles in Chinese and created ones by their code", () => {
    expect(roleNames([Role.ROOM_MANAGER, Role.APPROVER])).toBe("教室管理员、审批人");
    expect(roleNames(["e2e_voider"])).toBe("e2e_voider");
    expect(roleNames([])).toBe("没有角色");
  });

  it("greets by the hour in Shanghai and formats a deadline", () => {
    const at = (h: number) => new Date(Date.UTC(2026, 11, 24, h - 8));
    expect(greeting(at(9), "Asia/Shanghai")).toBe("早上好");
    expect(greeting(at(12), "Asia/Shanghai")).toBe("中午好");
    expect(greeting(at(15), "Asia/Shanghai")).toBe("下午好");
    expect(greeting(at(20), "Asia/Shanghai")).toBe("晚上好");
    expect(greeting(at(3), "Asia/Shanghai")).toBe("夜深了");
    expect(formatDue("2026-12-26T02:00:00.000Z", "Asia/Shanghai")).toBe("12 月 26 日 10:00");
  });
});

describe("the change-log card (TASK-088)", () => {
  it("counts the changes of the last 7 days and shows the latest", () => {
    const entry = (id: string, at: string) => ({
      id,
      at,
      actorName: "系统管理员",
      action: "role.update",
      target: "librarian",
      summary: "权限：+作废违约",
    });
    const now = new Date("2026-12-30T08:00:00Z");
    const entries = [
      entry("c", "2026-12-30T07:00:00Z"),
      entry("b", "2026-12-23T08:00:00Z"),
      entry("a", "2026-12-20T08:00:00Z"),
    ];
    expect(auditSummary(entries, now)).toEqual({ recent: 2, latest: entries[0] });
    expect(auditSummary([], now)).toEqual({ recent: 0, latest: null });
  });
});
