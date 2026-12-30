import {
  type AdminRoom,
  type AdminRoomChange,
  AdminRule,
  type LayoutProblem,
  PERMISSION_LABELS,
  PERMISSIONS_UNAVAILABLE,
  Permission,
  RoleRule,
  type RoomInput,
} from "@campus/contracts";
import { ApiClientError } from "../../../lib/api-client";
import type { NavIcon } from "../m1-nav.model";
import { describeError } from "../reservation.model";

/* Pure helpers of the management pages (TASK-014). */

/** What a page accepts: one permission, or several of which any one is enough (REQ-X-07). */
export type Need = Permission | readonly Permission[];

export const needList = (need: Need): readonly Permission[] =>
  typeof need === "string" ? [need] : need;

/** Whoever edits any part of a room may see the rooms. */
export const ROOM_READERS: readonly Permission[] = [
  Permission.M1_ROOM_MANAGE,
  Permission.M1_LAYOUT_MANAGE,
  Permission.M1_SCREEN_MANAGE,
];

/** Whoever may void violations may also see them. */
export const VIOLATION_READERS: readonly Permission[] = [
  Permission.M1_VIOLATION_READ,
  Permission.M1_VIOLATION_VOID,
];

export interface AdminSection {
  to: string;
  label: string;
  /** What the caller must hold right now to use the section; any one of them (REQ-X-07). */
  need: readonly Permission[];
  /** Where the section sits in the M1 sidebar (TASK-085). */
  group: "manage" | "system";
  icon: NavIcon;
}

/** The management sections in menu order, each behind its permission. */
export const ADMIN_SECTIONS: readonly AdminSection[] = [
  {
    to: "/m1/admin/rooms",
    label: "自习室",
    need: ROOM_READERS,
    group: "manage",
    icon: "room",
  },
  {
    to: "/m1/admin/violations",
    label: "违约记录",
    need: VIOLATION_READERS,
    group: "manage",
    icon: "warning",
  },
  {
    to: "/m1/admin/stats",
    label: "运营统计",
    need: [Permission.M1_STATS_READ],
    group: "manage",
    icon: "chart",
  },
  {
    to: "/m1/admin/settings",
    label: "预约规则",
    need: [Permission.M1_RULES_MANAGE],
    group: "manage",
    icon: "rules",
  },
  {
    to: "/m1/admin/roles",
    label: "角色和权限",
    need: [Permission.ROLE_MANAGE],
    group: "system",
    icon: "roles",
  },
  {
    to: "/m1/admin/users",
    label: "用户",
    need: [Permission.ROLE_MANAGE],
    group: "system",
    icon: "users",
  },
  {
    to: "/m1/admin/audit",
    label: "权限变更记录",
    need: [Permission.AUDIT_READ],
    group: "system",
    icon: "audit",
  },
];

export function sectionsFor(permissions: readonly string[]): AdminSection[] {
  return ADMIN_SECTIONS.filter((section) => section.need.some((p) => permissions.includes(p)));
}

/** Where the way into management leads: the first section the caller may use, if any. */
export function adminHome(permissions: readonly string[]): string | null {
  return sectionsFor(permissions)[0]?.to ?? null;
}

/** What a page needs, in words, for "你没有……的权限": permission names without their notes. */
export function needLabel(need: Need): string {
  return needList(need)
    .map((p) => PERMISSION_LABELS[p].replace(/（.*）$/, ""))
    .join("或");
}

/** "01、02、W1", or the first five and how many more. */
export function listCodes(codes: readonly string[]): string {
  if (codes.length <= 5) return codes.join("、");
  return `${codes.slice(0, 5).join("、")} 等 ${codes.length} 个`;
}

const RULE_TEXT: Record<AdminRule, (codes: string) => string> = {
  [AdminRule.STALE]: () => "别人刚改过这间自习室，请重新加载后再改",
  [AdminRule.ROOM_CODE_TAKEN]: () => "已经有自习室用了这个编号，换一个吧",
  [AdminRule.OUT_OF_BOUNDS]: (codes) => `${codes} 在平面图外面，挪进来或把平面图放大`,
  [AdminRule.DUPLICATE_CODE]: (codes) => `编号 ${codes} 重复了，每个座位、每个插座的编号都要不同`,
  [AdminRule.SEATS_TOO_CLOSE]: (codes) => `座位 ${codes} 挨得太近，两个座位至少隔 2 格`,
  [AdminRule.UNKNOWN_ITEM]: (codes) => `${codes} 已经不在这间自习室了，请重新加载`,
  [AdminRule.SEAT_HAS_HISTORY]: (codes) => `座位 ${codes} 被约过，不能删除，只能停用`,
};

export function describeProblem(problem: LayoutProblem): string {
  return RULE_TEXT[problem.rule](listCodes(problem.codes));
}

/** The refused rule and the items at fault, when a management call names them. */
export function refusedProblem(error: unknown): LayoutProblem | null {
  if (!(error instanceof ApiClientError)) return null;
  const details = error.details as { rule?: unknown; codes?: unknown } | undefined;
  if (typeof details?.rule !== "string" || !(details.rule in RULE_TEXT)) return null;
  const codes = Array.isArray(details.codes)
    ? details.codes.filter((c): c is string => typeof c === "string")
    : [];
  return { rule: details.rule as AdminRule, codes };
}

/** True when someone else changed the room first; the page then offers to reload. */
export function isStale(error: unknown): boolean {
  return refusedProblem(error)?.rule === AdminRule.STALE;
}

const OTHER_TEXT: Readonly<Record<string, (codes: string) => string>> = {
  [RoleRule.CODE_TAKEN]: () => "已经有角色用了这个代码，换一个吧",
  [RoleRule.BUILT_IN]: () => "内置角色不能改名，也不能删除",
  [RoleRule.ADMIN_FIXED]: () => "系统管理员始终拥有全部权限，不能改",
  [RoleRule.LAST_ADMIN]: () => "这是最后一个系统管理员，不能去掉他的管理员角色",
  [RoleRule.UNKNOWN_ROLE]: (codes) => `角色 ${codes} 已经不存在了，请刷新后再试`,
  [RoleRule.INHERIT_CYCLE]: (through) => `经过 ${through} 会绕回这个角色自己，不能这样继承`,
  [RoleRule.INHERIT_ADMIN]: () => "不能继承系统管理员，那样会把管理角色的权力也交出去",
  [RoleRule.ROLES_CONFLICT]: (pairs) =>
    `${pairs} 是互斥角色，同一个人不能同时有，一个角色也不能同时继承两边`,
  [RoleRule.CONFLICT_HELD]: (users) =>
    `${users} 已经同时有这两个角色，先到用户页去掉其中一个，再设互斥`,
  [PERMISSIONS_UNAVAILABLE]: () => "暂时无法确认权限，请稍后再试",
};

/** What to tell a manager when a call fails; never the server's English message. */
export function describeAdminError(error: unknown, fallback = "没有保存成功，请稍后再试"): string {
  const problem = refusedProblem(error);
  if (problem) return describeProblem(problem);
  if (error instanceof ApiClientError) {
    const details = error.details as Record<string, unknown> | undefined;
    const text = typeof details?.rule === "string" ? OTHER_TEXT[details.rule] : undefined;
    if (text) return text(listCodes(namedIn(details ?? {})));
  }
  if (error instanceof ApiClientError && error.status === 400) {
    return "填写的内容不符合要求，请检查后再保存";
  }
  return describeError(error, fallback);
}

/** What a saved change did to bookings, or null when it touched none. */
export function describeChange(change: Pick<AdminRoomChange, "cancelled">): string | null {
  return change.cancelled > 0
    ? `已保存，取消了 ${change.cancelled} 条预约，学生会收到站内消息，不记违约。`
    : null;
}

/** True when saving `values` would move the room's opening hours. */
export function hoursChanged(
  room: Pick<AdminRoom, "openFrom" | "openTo">,
  values: Pick<RoomFormValues, "openFrom" | "openTo">,
): boolean {
  return room.openFrom !== values.openFrom || room.openTo !== values.openTo;
}

/** The room form's fields; `scope` picks between campus-wide and one department. */
export interface RoomFormValues {
  code: string;
  name: string;
  building: string;
  floor: number;
  openFrom: string;
  openTo: string;
  scope: "campus" | "department";
  departmentId: string;
  width: number;
  height: number;
}

export const NEW_ROOM: RoomFormValues = {
  code: "",
  name: "",
  building: "",
  floor: 1,
  openFrom: "08:00",
  openTo: "22:00",
  scope: "campus",
  departmentId: "",
  width: 18,
  height: 12,
};

export function toFormValues(room: AdminRoom): RoomFormValues {
  return {
    code: room.code,
    name: room.name,
    building: room.building,
    floor: room.floor,
    openFrom: room.openFrom,
    openTo: room.openTo,
    scope: room.departmentId ? "department" : "campus",
    departmentId: room.departmentId ?? "",
    width: room.width,
    height: room.height,
  };
}

export function toRoomInput(values: RoomFormValues): RoomInput {
  return {
    code: values.code.trim(),
    name: values.name.trim(),
    building: values.building.trim(),
    floor: values.floor,
    openFrom: values.openFrom,
    openTo: values.openTo,
    departmentId: values.scope === "department" ? values.departmentId.trim() : null,
    width: values.width,
    height: values.height,
  };
}

/** Half-hour clock times for the opening-hours pickers, plus `current` if it is off the grid. */
export function clockOptions(current?: string): string[] {
  const times = Array.from({ length: 48 }, (_, i) => {
    const hours = String(Math.floor(i / 2)).padStart(2, "0");
    return `${hours}:${i % 2 === 0 ? "00" : "30"}`;
  });
  return current && !times.includes(current) ? [...times, current].sort() : times;
}

/** Distinct non-empty values, sorted the way Chinese readers expect, for autocomplete. */
export function suggestions(values: ReadonlyArray<string | null>): string[] {
  const unique = [...new Set(values.filter((v): v is string => Boolean(v)))];
  return unique.sort((a, b) => a.localeCompare(b, "zh-CN"));
}

/** Filters the managers' room list by code, name or building. */
export function matchRoom(room: AdminRoom, keyword: string): boolean {
  const needle = keyword.trim().toLowerCase();
  if (!needle) return true;
  return [room.code, room.name, room.building].some((text) => text.toLowerCase().includes(needle));
}

/** "12月24日 09:30" in the room zone, for when a link was issued or a violation voided. */
export function formatMoment(iso: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("zh-CN", {
    timeZone,
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("month")}月${get("day")}日 ${get("hour")}:${get("minute")}`;
}

/** What a role refusal names: the roles, the people holding both, the role on the circle, the pairs. */
function namedIn(details: Record<string, unknown>): string[] {
  const list = (value: unknown) => (Array.isArray(value) ? value : null);
  const named =
    list(details.codes) ??
    list(details.users) ??
    (typeof details.through === "string" ? [details.through] : null) ??
    list(details.pairs)?.map((pair) => (Array.isArray(pair) ? pair.join(" 和 ") : pair));
  return (named ?? []).map(String);
}
