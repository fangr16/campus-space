import type { AdminViolation, AdminViolationQuery } from "@campus/contracts";
import { formatMoment } from "./admin.model";

/** The page's filters live in the URL, so a filtered list can be shared or reloaded. */
export function readViolationQuery(params: URLSearchParams): AdminViolationQuery {
  const read = (key: string) => params.get(key)?.trim() || undefined;
  const day = read("day");
  return {
    roomId: read("roomId"),
    day: day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : undefined,
    student: read("student"),
  };
}

export function writeViolationQuery(
  params: URLSearchParams,
  change: Partial<AdminViolationQuery>,
): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const [key, value] of Object.entries(change)) {
    if (value) next.set(key, value);
    else next.delete(key);
  }
  return next;
}

/** "张同学（2023001）"; bookings made before names were recorded show a dash. */
export function studentLabel(violation: AdminViolation): string {
  const { displayName, username } = violation.student;
  if (displayName && username) return `${displayName}（${username}）`;
  return displayName ?? username ?? "—";
}

export function voidLabel(violation: AdminViolation, timeZone: string): string {
  const { voided } = violation;
  if (!voided) return "有效";
  return `已作废：${voided.reason}（${voided.byName}，${formatMoment(voided.at, timeZone)}）`;
}

/** A reason the server will take: two to two hundred characters once trimmed. */
export function validReason(reason: string): boolean {
  const length = reason.trim().length;
  return length >= 2 && length <= 200;
}
