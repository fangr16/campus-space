import { Permission } from "@campus/contracts";
import { ApiClientError } from "../../lib/api-client";
import type { Booking, DecisionInput } from "./api";

export const STATUS_LABEL: Record<Booking["status"], { text: string; color: string }> = {
  PENDING: { text: "待审批", color: "gold" },
  APPROVED: { text: "已批准", color: "green" },
  REJECTED: { text: "已驳回", color: "red" },
  CANCELLED: { text: "已撤销", color: "default" },
  EXPIRED: { text: "已过期", color: "default" },
};

export const canCancel = (status: Booking["status"]) =>
  status === "PENDING" || status === "APPROVED";

/** Mirrors the M2 endpoints: deciding needs m2.booking.approve (REQ-X-07). */
export const canDecide = (permissions: readonly string[]) =>
  permissions.includes(Permission.M2_BOOKING_APPROVE);

/** Applying, and listing or cancelling one's own applications, need m2.booking.apply. */
export const canSubmit = (permissions: readonly string[]) =>
  permissions.includes(Permission.M2_BOOKING_APPLY);

export function decisionInput(
  decision: DecisionInput["decision"],
  comment = "",
): DecisionInput | null {
  const trimmed = comment.trim();
  if (decision === "REJECTED" && !trimmed) return null;
  return trimmed ? { decision, comment: trimmed } : { decision };
}

/** Match the M2 service default room timezone, independent of the browser timezone. */
export const ROOM_TIMEZONE = "Asia/Shanghai";

export function formatBookingTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "时间未知";
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: ROOM_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

/** datetime-local fields represent Shanghai wall time. */
export function bookingTimes(from: string, to: string): { from: string; to: string } | null {
  const pattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
  if (!pattern.test(from) || !pattern.test(to)) return null;
  const start = new Date(`${from}:00+08:00`);
  const end = new Date(`${to}:00+08:00`);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || start >= end)
    return null;
  return { from: start.toISOString(), to: end.toISOString() };
}

export function bookingError(error: unknown): string {
  if (error instanceof ApiClientError) {
    if (error.status === 400) return "输入信息不符合要求，请检查时段、人数和用途。";
    if (error.status === 409) return "时段冲突或申请状态已变化，请刷新后重试。";
    if (error.status === 403) return "当前账号无权执行此操作。";
    if (error.status === 404) return "申请或教室不存在，请刷新后重试。";
  }
  return "操作失败，请稍后重试。";
}
