import type { PermissionChecker } from "@campus/auth";
import { type JwtPayload, Permission } from "@campus/contracts";
import { ServiceUnavailableException } from "@nestjs/common";

/**
 * Which rooms a caller may see (REQ-M1-02): holders of `m1.room.read_all` see every room
 * (REQ-X-07); everyone else sees campus-wide rooms plus the rooms of their own department.
 */
export type RoomVisibility = { all: true } | { all: false; departmentIds: string[] };

/**
 * The caller's visibility, asking platform for the permission. When platform cannot answer the
 * caller sees what everyone sees: listing rooms keeps working and nothing private shows.
 */
export async function visibilityOf(
  permissions: Pick<PermissionChecker, "has">,
  user: JwtPayload,
): Promise<RoomVisibility> {
  let seesAll = false;
  try {
    seesAll = await permissions.has(user.sub, Permission.M1_ROOM_READ_ALL);
  } catch (error: unknown) {
    if (!(error instanceof ServiceUnavailableException)) throw error;
  }
  if (seesAll) return { all: true };
  return { all: false, departmentIds: user.departmentId ? [user.departmentId] : [] };
}

/** Pure check used both for list filtering and for single-room access. */
export function canSeeRoom(visibility: RoomVisibility, roomDepartmentId: string | null): boolean {
  if (visibility.all) return true;
  if (roomDepartmentId === null) return true;
  return visibility.departmentIds.includes(roomDepartmentId);
}

/** "HH:mm" to minutes since midnight. Input is validated by contracts' ClockTimeSchema. */
export function clockToMinutes(clock: string): number {
  const [h, m] = clock.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

/** True when [from, to) lies inside the room's opening hours of a single day. */
export function isWithinOpeningHours(
  room: { openFrom: string; openTo: string },
  from: string,
  to: string,
): boolean {
  const open = clockToMinutes(room.openFrom);
  const close = clockToMinutes(room.openTo);
  const start = clockToMinutes(from);
  const end = clockToMinutes(to);
  return start < end && start >= open && end <= close;
}
