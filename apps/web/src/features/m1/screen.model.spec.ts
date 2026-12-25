import { describe, expect, it } from "vitest";
import { checkInLink, formatCode, screenKeyFromHash, secondsLeft } from "./screen.model";

describe("screenKeyFromHash", () => {
  it("reads the key from the link's fragment, which the browser never sends to a server", () => {
    expect(screenKeyFromHash("#key=abc-123_x")).toBe("abc-123_x");
    expect(screenKeyFromHash("#foo=1&key=k2")).toBe("k2");
  });

  it("returns an empty key when the fragment has none", () => {
    expect(screenKeyFromHash("")).toBe("");
    expect(screenKeyFromHash("#other=1")).toBe("");
  });
});

describe("formatCode", () => {
  it("splits six digits into two groups so they read across a room", () => {
    expect(formatCode("042917")).toBe("042 917");
  });
});

describe("secondsLeft", () => {
  it("counts down to the next code and never goes negative", () => {
    const now = new Date("2026-12-23T02:03:30.000Z");
    expect(secondsLeft("2026-12-23T02:05:00.000Z", now)).toBe(90);
    expect(secondsLeft("2026-12-23T02:03:00.000Z", now)).toBe(0);
  });
});

describe("checkInLink", () => {
  it("puts room and code in the path so they survive the login redirect", () => {
    expect(checkInLink("https://campus.example", "room 1", "042917")).toBe(
      "https://campus.example/m1/check-in/room%201/042917",
    );
  });
});
