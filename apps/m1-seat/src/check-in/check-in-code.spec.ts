import { describe, expect, it } from "vitest";
import {
  CODE_STEP_MS,
  checkInWindowRule,
  codeAt,
  hashScreenKey,
  judgeCode,
  stepOf,
  validUntil,
} from "./check-in-code";

const SECRET = "test-secret-0123456789";
const ROOM = "room-1";
const at = (minute: number) => new Date(Date.UTC(2026, 11, 23, 2, minute));

describe("codeAt", () => {
  it("is six digits, stable for the same room and step", () => {
    const code = codeAt(SECRET, ROOM, 100);

    expect(code).toMatch(/^\d{6}$/);
    expect(codeAt(SECRET, ROOM, 100)).toBe(code);
  });

  it("differs between steps, rooms and secrets", () => {
    const base = codeAt(SECRET, ROOM, 100);

    expect(codeAt(SECRET, ROOM, 101)).not.toBe(base);
    expect(codeAt(SECRET, "room-2", 100)).not.toBe(base);
    expect(codeAt("other-secret-0123456789", ROOM, 100)).not.toBe(base);
  });
});

describe("stepOf / validUntil", () => {
  it("changes the code every five minutes", () => {
    expect(CODE_STEP_MS).toBe(5 * 60_000);
    expect(stepOf(at(0))).toBe(stepOf(at(4)));
    expect(stepOf(at(5))).toBe(stepOf(at(0)) + 1);
  });

  it("says when the current code is replaced", () => {
    expect(validUntil(at(2))).toEqual(at(5));
    expect(validUntil(at(5))).toEqual(at(10));
  });
});

describe("judgeCode", () => {
  const now = at(12);
  const step = stepOf(now);

  it("accepts the code on screen and the one it just replaced", () => {
    expect(judgeCode(SECRET, ROOM, codeAt(SECRET, ROOM, step), now)).toBe("ok");
    expect(judgeCode(SECRET, ROOM, codeAt(SECRET, ROOM, step - 1), now)).toBe("ok");
  });

  it("calls an older code from the last hour expired rather than wrong", () => {
    expect(judgeCode(SECRET, ROOM, codeAt(SECRET, ROOM, step - 2), now)).toBe("expired");
    expect(judgeCode(SECRET, ROOM, codeAt(SECRET, ROOM, step - 12), now)).toBe("expired");
  });

  it("calls anything else wrong, including another room's current code", () => {
    expect(judgeCode(SECRET, ROOM, codeAt(SECRET, "room-2", step), now)).toBe("wrong");
    expect(judgeCode(SECRET, ROOM, codeAt(SECRET, ROOM, step + 1), now)).toBe("wrong");
    expect(judgeCode(SECRET, ROOM, codeAt(SECRET, ROOM, step - 13), now)).toBe("wrong");
  });
});

describe("checkInWindowRule", () => {
  const from = at(30);

  const bookedEarly = at(0);

  it("opens 15 minutes before the start and closes 15 minutes after it", () => {
    expect(checkInWindowRule(from, bookedEarly, at(14))).toBe("check-in-not-open");
    expect(checkInWindowRule(from, bookedEarly, at(15))).toBeNull();
    expect(checkInWindowRule(from, bookedEarly, at(45))).toBeNull();
    expect(checkInWindowRule(from, bookedEarly, new Date(at(45).getTime() + 1))).toBe(
      "check-in-closed",
    );
  });

  it("gives a slot booked after its start 15 minutes from the booking", () => {
    const bookedLate = at(44); // 14 minutes after the start
    expect(checkInWindowRule(from, bookedLate, at(50))).toBeNull();
    expect(checkInWindowRule(from, bookedLate, at(59))).toBeNull();
    expect(checkInWindowRule(from, bookedLate, new Date(at(59).getTime() + 1))).toBe(
      "check-in-closed",
    );
  });
});

describe("hashScreenKey", () => {
  it("is deterministic and never returns the key itself", () => {
    expect(hashScreenKey("key-1")).toBe(hashScreenKey("key-1"));
    expect(hashScreenKey("key-1")).not.toBe(hashScreenKey("key-2"));
    expect(hashScreenKey("key-1")).not.toContain("key-1");
  });
});
