import type { AuthOptions } from "@campus/auth";
import { BadGatewayException } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HttpRoomLookup } from "./http-room-lookup";

const auth: AuthOptions = { jwtSecret: "secret", internalToken: "int-token", expiresIn: "1h" };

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

describe("HttpRoomLookup", () => {
  it("queries M1 with the internal token and returns the room", async () => {
    const room = {
      id: "room-1",
      seatIds: ["seat-1", "seat-2"],
      isActive: true,
      seatCount: 2,
      openFrom: "08:00",
      openTo: "22:00",
    };
    const fetchMock = respond(200, { success: true, data: room });

    const result = await new HttpRoomLookup(auth).findRoom("room-1");

    expect(result).toEqual(room);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("http://m1.test/api/m1/rooms/internal/room-1/lookup");
    expect((init.headers as Record<string, string>)["x-internal-token"]).toBe("int-token");
  });

  it("returns null when M1 reports the room as missing", async () => {
    respond(404, { success: false });

    await expect(new HttpRoomLookup(auth).findRoom("missing")).resolves.toBeNull();
  });

  it("rejects a room response without booking validation fields", async () => {
    respond(200, {
      success: true,
      data: { id: "room-1", seatIds: ["seat-1"] },
    });

    await expect(new HttpRoomLookup(auth).findRoom("room-1")).rejects.toBeInstanceOf(
      BadGatewayException,
    );
  });

  it("propagates an upstream failure", async () => {
    respond(500, { success: false });

    await expect(new HttpRoomLookup(auth).findRoom("room-1")).rejects.toBeInstanceOf(
      BadGatewayException,
    );
  });
});
