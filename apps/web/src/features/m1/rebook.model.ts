import type { NextSlot } from "@campus/contracts";
import { ApiClientError } from "../../lib/api-client";
import {
  describeError,
  localDay,
  localMinutes,
  type ReservationFormSettings,
} from "./reservation.model";
import { describeWindow, type TimeWindow, writeWindow } from "./time-window.model";

/** "再约" from the history (REQ-M1-07): which seat, and how long the last reservation was. */
export interface RebookRequest {
  seatId: string;
  minutes: number;
}

const PARAM_SEAT = "rebook";
const PARAM_MINUTES = "minutes";

/** Reads `?rebook=<seatId>&minutes=<n>`; null when absent or malformed. */
export function readRebook(params: URLSearchParams): RebookRequest | null {
  const seatId = params.get(PARAM_SEAT) ?? "";
  const minutes = Number(params.get(PARAM_MINUTES));
  if (!seatId || !Number.isInteger(minutes) || minutes <= 0) return null;
  return { seatId, minutes };
}

/** The params without the rebook request, moved to `window` when one was found. */
export function settleRebook(params: URLSearchParams, window: TimeWindow | null): URLSearchParams {
  const next = window ? writeWindow(params, window) : new URLSearchParams(params);
  next.delete(PARAM_SEAT);
  next.delete(PARAM_MINUTES);
  return next;
}

/** What the suggestion came to: a window to show, nothing free, a seat that is gone, or an error. */
export type RebookOutcome =
  | { kind: "found"; window: TimeWindow; slots: number; shortened: boolean }
  | { kind: "none"; minutes: number }
  | { kind: "gone" }
  | { kind: "failed"; message: string };

export function rebookOutcome(
  request: RebookRequest,
  result: { data?: NextSlot; error?: unknown },
  settings: ReservationFormSettings,
): RebookOutcome {
  if (result.error !== undefined && result.error !== null) {
    if (result.error instanceof ApiClientError && result.error.status === 404) {
      return { kind: "gone" };
    }
    return { kind: "failed", message: describeError(result.error, "没能找到推荐的时段") };
  }
  const slot = result.data?.slot;
  if (!slot) return { kind: "none", minutes: request.minutes };
  const from = new Date(slot.from);
  const minutes = (new Date(slot.to).getTime() - from.getTime()) / 60_000;
  return {
    kind: "found",
    window: {
      day: localDay(from, settings.timezone),
      start: localMinutes(from, settings.timezone),
    },
    slots: Math.round(minutes / settings.slotMinutes),
    shortened: minutes < request.minutes,
  };
}

const hours = (minutes: number) => `${minutes / 60} 小时`;

/** The note above the floor plan that says what "再约" did. */
export function describeRebook(outcome: RebookOutcome, settings: ReservationFormSettings): string {
  switch (outcome.kind) {
    case "found": {
      const when = describeWindow(outcome.window, settings, outcome.slots);
      const shortened = outcome.shortened
        ? `现在每次最多 ${settings.maxHours} 小时，已按 ${settings.maxHours} 小时选。`
        : "";
      return `已选好原来的座位和它最近能约的时段：${when}。${shortened}想换时间可以在上面改。`;
    }
    case "none":
      return `原来的座位最近 ${settings.bookAheadDays} 天都没有连续 ${hours(outcome.minutes)}的空档，换个时间或座位吧。`;
    case "gone":
      return "原来的座位已经撤掉了，换一个座位吧。";
    case "failed":
      return `${outcome.message}。也可以自己选一个时间。`;
  }
}
