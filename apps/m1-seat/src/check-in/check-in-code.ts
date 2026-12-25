import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { ReservationRule } from "@campus/contracts";

/** The classroom screen shows a new code every five minutes (REQ-M1-05, ADR-0021). */
export const CODE_STEP_MS = 5 * 60_000;
/** Older codes from the last hour are reported as expired instead of wrong. */
const EXPIRED_LOOKBACK_STEPS = 12;
/** Check-in opens this long before the start and closes this long after it. */
export const CHECK_IN_MARGIN_MS = 15 * 60_000;

export function stepOf(now: Date): number {
  return Math.floor(now.getTime() / CODE_STEP_MS);
}

/** When the code shown at `now` is replaced. */
export function validUntil(now: Date): Date {
  return new Date((stepOf(now) + 1) * CODE_STEP_MS);
}

/** Six-digit code for one room and step: HMAC-SHA256 with dynamic truncation, as in TOTP. */
export function codeAt(secret: string, roomId: string, step: number): string {
  const digest = createHmac("sha256", secret).update(`${roomId}:${step}`).digest();
  const offset = (digest.at(-1) ?? 0) & 0x0f;
  const value = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(value % 1_000_000).padStart(6, "0");
}

function same(a: string, b: string): boolean {
  return a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

/**
 * "ok" for the code on screen and the one it just replaced (a student may be typing while it
 * changes); "expired" for older codes of this room from the last hour; otherwise "wrong".
 */
export function judgeCode(
  secret: string,
  roomId: string,
  code: string,
  now: Date,
): "ok" | "expired" | "wrong" {
  const step = stepOf(now);
  if (same(code, codeAt(secret, roomId, step)) || same(code, codeAt(secret, roomId, step - 1))) {
    return "ok";
  }
  for (let back = 2; back <= EXPIRED_LOOKBACK_STEPS; back++) {
    if (same(code, codeAt(secret, roomId, step - back))) return "expired";
  }
  return "wrong";
}

/**
 * When check-in closes: 15 minutes after the start, or 15 minutes after the booking for a slot
 * booked once it had started, whichever is later, so everyone has 15 minutes (组长 2026-12-23).
 */
export function checkInDeadline(from: Date, bookedAt: Date): Date {
  return new Date(Math.max(from.getTime(), bookedAt.getTime()) + CHECK_IN_MARGIN_MS);
}

/** Why check-in is not possible at `now` for a reservation starting at `from`, or null. */
export function checkInWindowRule(
  from: Date,
  bookedAt: Date,
  now: Date,
): typeof ReservationRule.CHECK_IN_NOT_OPEN | typeof ReservationRule.CHECK_IN_CLOSED | null {
  if (now.getTime() < from.getTime() - CHECK_IN_MARGIN_MS) return ReservationRule.CHECK_IN_NOT_OPEN;
  if (now > checkInDeadline(from, bookedAt)) return ReservationRule.CHECK_IN_CLOSED;
  return null;
}

/** Screen keys are stored hashed, like passwords, so a database leak does not open screens. */
export function hashScreenKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

/** Where a classroom screen opens; the key rides in the fragment, which browsers never send. */
export function screenPath(roomId: string, key: string): string {
  return `/m1/screen/${roomId}#key=${key}`;
}

/** A fresh random value for a screen key or a code secret. */
export function randomToken(): string {
  return randomBytes(24).toString("base64url");
}
