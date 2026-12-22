import type { AuthOptions } from "@campus/auth";
import { BadGatewayException } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HttpSeatBlocker } from "./http-seat-blocker";

const auth: AuthOptions = { jwtSecret: "secret", internalToken: "int-token", expiresIn: "1h" };

const block = {
  roomId: "room-1",
  source: "M2_ROOM_BOOKING",
  refId: "booking-1",
  from: "2026-12-20T09:00:00.000Z",
  to: "2026-12-20T12:00:00.000Z",
} as const;

let originalBase: string | undefined;

afterEach(() => {
  vi.unstubAllGlobals();
  if (originalBase === undefined) delete process.env.M1_BASE_URL;
  else process.env.M1_BASE_URL = originalBase;
});

function respond(status: number, body: unknown) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });
  vi.stubGlobal("fetch", fetchMock);
  originalBase = process.env.M1_BASE_URL;
  process.env.M1_BASE_URL = "http://m1.test";
  return fetchMock;
}

describe("HttpSeatBlocker", () => {
  it("posts a block with the internal token and validates the result", async () => {
    const fetchMock = respond(201, {
      success: true,
      data: { roomId: "room-1", affectedSeats: 12 },
    });

    await new HttpSeatBlocker(auth).block(block);

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("http://m1.test/api/m1/seat-status/block");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>)["x-internal-token"]).toBe("int-token");
    expect(JSON.parse(String(init.body))).toEqual(block);
  });

  it("posts a release for the same source and refId", async () => {
    const fetchMock = respond(200, { success: true, data: { released: 12 } });

    await new HttpSeatBlocker(auth).release({
      roomId: "room-1",
      source: "M2_ROOM_BOOKING",
      refId: "booking-1",
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("http://m1.test/api/m1/seat-status/release");
    expect(JSON.parse(String(init.body))).toEqual({
      roomId: "room-1",
      source: "M2_ROOM_BOOKING",
      refId: "booking-1",
    });
  });

  it("propagates an upstream failure so the local transaction rolls back", async () => {
    respond(500, { success: false });

    await expect(new HttpSeatBlocker(auth).block(block)).rejects.toBeInstanceOf(
      BadGatewayException,
    );
  });

  it("rejects a malformed response", async () => {
    respond(200, { unexpected: true });

    await expect(new HttpSeatBlocker(auth).block(block)).rejects.toBeInstanceOf(
      BadGatewayException,
    );
  });
});
