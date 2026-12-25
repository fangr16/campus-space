import type { AuthOptions } from "@campus/auth";
import type { NotificationRequest } from "@campus/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  HttpNotifier,
  NotificationRefusedError,
  NotificationRejectedError,
  NotifierUnavailableError,
} from "./notifier";

const request: NotificationRequest = {
  eventKey: "m1:r-1:seat.no_show",
  template: "seat.no_show",
  recipientIds: ["alice"],
  data: { roomName: "图书馆三楼自习室", seatCode: "A-05", startLabel: "12月23日 14:00" },
};
const notifier = new HttpNotifier({ internalToken: "int-token" } as AuthOptions);
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

let fetchMock: ReturnType<typeof vi.fn>;
const originalBase = process.env.PLATFORM_BASE_URL;

beforeEach(() => {
  process.env.PLATFORM_BASE_URL = "http://platform.test";
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  process.env.PLATFORM_BASE_URL = originalBase;
});

describe("HttpNotifier", () => {
  it("posts the message to D-3 with the internal token and accepts its envelope", async () => {
    fetchMock.mockResolvedValue(reply(200, { success: true, data: { created: 1 } }));

    await notifier.send(request);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("http://platform.test/api/platform/notifications/internal/send");
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({ "x-internal-token": "int-token" });
    expect(JSON.parse(init.body as string)).toEqual(request);
  });

  it("reports a 400 or 422 as a rejection by D-3, kept apart from an outage", async () => {
    for (const status of [400, 422]) {
      fetchMock.mockResolvedValueOnce(reply(status, { success: false }));
      await expect(notifier.send(request)).rejects.toBeInstanceOf(NotificationRejectedError);
    }
  });

  it("refuses a message that does not fit its template without calling D-3", async () => {
    const tooLong = { ...request, data: { ...request.data, roomName: "x".repeat(101) } };

    await expect(notifier.send(tooLong)).rejects.toBeInstanceOf(NotificationRefusedError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports a wrong token, a server error, a network failure or an odd answer as unavailable", async () => {
    fetchMock
      .mockResolvedValueOnce(reply(401, { success: false }))
      .mockResolvedValueOnce(reply(503, { success: false }))
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValueOnce(reply(200, { success: true, data: { created: "one" } }))
      .mockResolvedValueOnce(new Response("not json", { status: 200 }));

    for (let i = 0; i < 5; i++) {
      await expect(notifier.send(request)).rejects.toBeInstanceOf(NotifierUnavailableError);
    }
  });

  it("reports a missing message-center address as unavailable", async () => {
    delete process.env.PLATFORM_BASE_URL;

    await expect(notifier.send(request)).rejects.toBeInstanceOf(NotifierUnavailableError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
