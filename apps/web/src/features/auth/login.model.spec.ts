import { describe, expect, it } from "vitest";
import { DEFAULT_AFTER_LOGIN, returnPathFrom } from "./login.model";

describe("returnPathFrom", () => {
  it("returns to the page that sent the visitor to the login, such as a scanned check-in link", () => {
    expect(returnPathFrom({ from: "/m1/check-in/room-1/042917" })).toBe(
      "/m1/check-in/room-1/042917",
    );
  });

  it("falls back to the room list without a usable path", () => {
    // Everyone lands on the workbench unless a link brought them to a page (REQ-M1-14).
    expect(DEFAULT_AFTER_LOGIN).toBe("/");
    expect(returnPathFrom(undefined)).toBe(DEFAULT_AFTER_LOGIN);
    expect(returnPathFrom({})).toBe(DEFAULT_AFTER_LOGIN);
    expect(returnPathFrom({ from: 42 })).toBe(DEFAULT_AFTER_LOGIN);
    expect(returnPathFrom({ from: "/login" })).toBe(DEFAULT_AFTER_LOGIN);
  });

  it("never leaves the site, whatever was put in the state", () => {
    for (const from of [
      "https://evil.example/x",
      "//evil.example/x",
      "javascript:alert(1)",
      "m1/rooms",
      "/\\evil.example",
      "/%5Cevil.example",
      "/\t/evil.example",
      "/m1/rooms?next=https://evil.example",
      "/.//evil.example",
      "/a/..//evil.example",
      "/m1//rooms",
      "/m1/./rooms",
    ]) {
      expect(returnPathFrom({ from })).toBe(DEFAULT_AFTER_LOGIN);
    }
  });
});
