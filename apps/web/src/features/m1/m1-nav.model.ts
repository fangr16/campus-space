import { Permission } from "@campus/contracts";
import { ADMIN_SECTIONS } from "./admin/admin.model";

/* The M1 sidebar (REQ-M1-14, TASK-085): which ways the signed-in person sees. */

/** Which picture marks a page; every page has one, headings never do. */
export type NavIcon =
  | "search"
  | "calendar"
  | "room"
  | "warning"
  | "chart"
  | "rules"
  | "roles"
  | "users"
  | "audit";

export interface NavItem {
  to: string;
  label: string;
  icon: NavIcon;
}

export interface NavGroup {
  key: "booking" | "manage" | "system";
  label: string;
  items: NavItem[];
}

/**
 * Finding and holding seats is for holders of `m1.reservation.create` (REQ-X-07); by default
 * only students hold it (组长 2026-12-24: 只给有学生角色的人).
 */
export function seesBooking(permissions: readonly string[]): boolean {
  return permissions.includes(Permission.M1_RESERVATION_CREATE);
}

/**
 * The sidebar's groups in order: booking for students, the management pages the person holds a
 * permission for, and system management for administrators. Empty groups are left out, so a
 * student sees one group, an administrator two and someone without roles none. There is no
 * link to the workbench: the site title in the header goes there (组长 2026-12-24).
 */
export function m1NavGroups(permissions: readonly string[]): NavGroup[] {
  const sections = (group: "manage" | "system") =>
    ADMIN_SECTIONS.filter(
      (s) => s.group === group && s.need.some((p) => permissions.includes(p)),
    ).map(({ to, label, icon }) => ({ to, label, icon }));
  const groups: NavGroup[] = [
    {
      key: "booking",
      label: "自习座位",
      items: seesBooking(permissions)
        ? [
            { to: "/m1/rooms", label: "找座位", icon: "search" },
            { to: "/m1/reservations", label: "我的预约", icon: "calendar" },
          ]
        : [],
    },
    { key: "manage", label: "自习室管理", items: sections("manage") },
    { key: "system", label: "系统管理", items: sections("system") },
  ];
  return groups.filter((g) => g.items.length > 0);
}
