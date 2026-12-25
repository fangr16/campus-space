import type { NotificationRequest } from "@campus/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SettingsService } from "../settings/settings.service";
import {
  NotificationRefusedError,
  NotificationRejectedError,
  type Notifier,
  NotifierUnavailableError,
} from "./notifier";
import { SeatNotice } from "./reminder-rules";
import { intervalFromEnv } from "./reminders.module";
import type { PendingNotice, RemindersRepository } from "./reminders.repository";
import { NOTICE_TTL_MS, RemindersService } from "./reminders.service";

const NOW = new Date("2026-12-23T06:00:00.000Z");
const inMinutes = (m: number) => new Date(NOW.getTime() + m * 60_000);

function notice(id: string, kind: string, startInMinutes: number): PendingNotice {
  return {
    id,
    reservationId: `r-${id}`,
    userId: "alice",
    kind,
    createdAt: inMinutes(-1),
    subject: {
      from: inMinutes(startInMinutes),
      bookedAt: inMinutes(-600),
      status: "BOOKED",
      checkedInAt: null,
    },
    roomName: "图书馆三楼自习室",
    seatCode: "A-05",
  };
}

class FakeRepository {
  pending: PendingNotice[] = [];
  sent: string[] = [];
  dropped: string[] = [];
  failures: string[] = [];
  violationsSince: Date | null = null;
  queued = 0;
  watchedSince = inMinutes(-120);
  scans: { now: Date; gapMs: number }[] = [];
  noShowCalls: { now: Date; watchedSince: Date }[] = [];

  async recordScan(now: Date, gapMs: number) {
    this.scans.push({ now, gapMs });
    return this.watchedSince;
  }
  async queueReminders() {
    return this.queued;
  }
  candidates: { id: string; userId: string }[] = [];
  cancelFails = new Set<string>();
  async noShowCandidates(now: Date, watchedSince: Date) {
    this.noShowCalls.push({ now, watchedSince });
    return this.candidates;
  }
  async cancelNoShow(id: string) {
    if (this.cancelFails.has(id)) throw new Error(`row ${id} is broken`);
    return true;
  }
  async pendingNotices() {
    return this.pending;
  }
  async markSent(id: string) {
    this.sent.push(id);
  }
  async markDropped(id: string) {
    this.dropped.push(id);
  }
  async recordFailure(id: string) {
    this.failures.push(id);
  }
  async countViolations(_userId: string, since: Date) {
    this.violationsSince = since;
    return 2;
  }
}

class FakeNotifier implements Notifier {
  requests: NotificationRequest[] = [];
  fail: Error | null = null;
  async send(request: NotificationRequest) {
    if (this.fail) throw this.fail;
    this.requests.push(request);
  }
}

const settings = {
  getReservationSettings: async () => ({ timezone: "Asia/Shanghai" }),
} as unknown as SettingsService;

let repository: FakeRepository;
let notifier: FakeNotifier;
let service: RemindersService;

function build(intervalMs = 0): RemindersService {
  return new RemindersService(
    repository as unknown as RemindersRepository,
    settings,
    notifier,
    { now: () => NOW },
    { intervalMs },
  );
}

beforeEach(() => {
  repository = new FakeRepository();
  notifier = new FakeNotifier();
  service = build();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("RemindersService.scan", () => {
  it("sends a due reminder to the student with the room, seat and local start", async () => {
    repository.pending = [notice("n1", SeatNotice.CHECK_IN_OPEN, 10)];

    const result = await service.scan();

    expect(notifier.requests).toEqual([
      {
        eventKey: "m1:r-n1:seat.check_in_open",
        template: "seat.check_in_open",
        recipientIds: ["alice"],
        data: { roomName: "图书馆三楼自习室", seatCode: "A-05", startLabel: "12月23日 14:10" },
      },
    ]);
    expect(repository.sent).toEqual(["n1"]);
    expect(result).toEqual({ queued: 0, cancelled: 0, sent: 1, dropped: 0, failed: 0 });
  });

  it("records the scan first and cancels only what M1 watched since then", async () => {
    repository.queued = 3;
    repository.candidates = [{ id: "r1", userId: "alice" }];

    expect(await service.scan()).toMatchObject({ queued: 3, cancelled: 1 });
    expect(repository.scans).toEqual([{ now: NOW, gapMs: 5 * 60_000 }]);
    expect(repository.noShowCalls).toEqual([{ now: NOW, watchedSince: inMinutes(-120) }]);
  });

  it("skips a no-show that fails to cancel and still cancels the others", async () => {
    repository.candidates = [
      { id: "broken", userId: "alice" },
      { id: "r2", userId: "bob" },
    ];
    repository.cancelFails.add("broken");

    expect((await service.scan()).cancelled).toBe(1);
  });

  it("still cancels and delivers when queueing the reminders fails", async () => {
    repository.queueReminders = async () => {
      throw new Error("query timed out");
    };
    repository.candidates = [{ id: "r1", userId: "alice" }];
    repository.pending = [notice("n1", SeatNotice.NO_SHOW, -16)];

    expect(await service.scan()).toMatchObject({ queued: 0, cancelled: 1, sent: 1 });
  });

  it("widens the allowed gap between scans when the interval is long", async () => {
    await build(10 * 60_000).scan();

    expect(repository.scans[0]?.gapMs).toBe(30 * 60_000);
  });

  it("drops a reminder that no longer applies and an unknown kind, without sending them", async () => {
    repository.pending = [
      notice("late", SeatNotice.CHECK_IN_LATE, -20),
      notice("odd", "seat.something_else", 5),
    ];

    const result = await service.scan();

    expect(notifier.requests).toEqual([]);
    expect(repository.dropped).toEqual(["late", "odd"]);
    expect(result.dropped).toBe(2);
  });

  it("drops a message that does not fit its template and goes on with the next one", async () => {
    repository.pending = [
      notice("n1", SeatNotice.NO_SHOW, -15),
      notice("n2", SeatNotice.NO_SHOW, -15),
    ];
    let calls = 0;
    notifier.send = async (request) => {
      calls += 1;
      if (calls === 1) throw new NotificationRefusedError("refused");
      notifier.requests.push(request);
    };

    const result = await service.scan();

    expect(repository.dropped).toEqual(["n1"]);
    expect(repository.sent).toEqual(["n2"]);
    expect(result).toMatchObject({ sent: 1, dropped: 1, failed: 0 });
  });

  it("keeps the notice and stops the round when the message center is down, then sends it later", async () => {
    repository.pending = [
      notice("n1", SeatNotice.NO_SHOW, -15),
      notice("n2", SeatNotice.ROOM_REPAIR, 60),
    ];
    notifier.fail = new NotifierUnavailableError("down");

    const down = await service.scan();

    expect(down).toMatchObject({ sent: 0, failed: 1 });
    expect(repository.failures).toEqual(["n1"]);
    expect(repository.sent).toEqual([]);
    expect(repository.dropped).toEqual([]);

    notifier.fail = null;
    const back = await service.scan();

    expect(back.sent).toBe(2);
    expect(repository.sent).toEqual(["n1", "n2"]);
  });

  it("keeps a message D-3 rejects, in case D-3 is older than M1, and goes on with the next", async () => {
    repository.pending = [
      notice("n1", SeatNotice.NO_SHOW, -15),
      notice("n2", SeatNotice.NO_SHOW, -15),
    ];
    let calls = 0;
    notifier.send = async (request) => {
      calls += 1;
      if (calls === 1) throw new NotificationRejectedError("400");
      notifier.requests.push(request);
    };

    const result = await service.scan();

    expect(result).toMatchObject({ sent: 1, dropped: 0, failed: 1 });
    expect(repository.failures).toEqual(["n1"]);
    expect(repository.sent).toEqual(["n2"]);
  });

  it("drops and logs a notice that has waited more than a day, without sending it", async () => {
    const old = {
      ...notice("old", SeatNotice.NO_SHOW, -2000),
      createdAt: new Date(NOW.getTime() - NOTICE_TTL_MS - 1),
    };
    repository.pending = [old, notice("fresh", SeatNotice.NO_SHOW, -15)];

    const result = await service.scan();

    expect(repository.dropped).toEqual(["old"]);
    expect(repository.sent).toEqual(["fresh"]);
    expect(result).toMatchObject({ sent: 1, dropped: 1 });
  });

  it("uses the same event key when it retries, so D-3 keeps one message even if it got the first", async () => {
    repository.pending = [notice("n1", SeatNotice.NO_SHOW, -15)];
    let calls = 0;
    notifier.send = async (request) => {
      notifier.requests.push(request);
      calls += 1;
      // D-3 stored it, but the answer was lost on the way back.
      if (calls === 1) throw new NotifierUnavailableError("timeout");
    };

    await service.scan();
    await service.scan();

    expect(notifier.requests.map((r) => r.eventKey)).toEqual([
      "m1:r-n1:seat.no_show",
      "m1:r-n1:seat.no_show",
    ]);
  });

  it("treats an unexpected error like an outage, so the notice is not lost", async () => {
    repository.pending = [notice("n1", SeatNotice.NO_SHOW, -15)];
    notifier.fail = new Error("boom");

    expect((await service.scan()).failed).toBe(1);
    expect(repository.dropped).toEqual([]);
  });
});

describe("RemindersService.violationSummary", () => {
  it("counts the last 30 days", async () => {
    expect(await service.violationSummary("alice")).toEqual({ count: 2, days: 30 });
    expect(repository.violationsSince).toEqual(new Date("2026-11-23T06:00:00.000Z"));
  });
});

describe("RemindersService timer", () => {
  it("rejects an interval that is not a whole number of milliseconds in range", () => {
    for (const bad of [-1, 1.5, Number.NaN, 2_147_483_648]) {
      expect(() => build(bad).onModuleInit()).toThrow("invalid M1_REMINDER_SCAN_INTERVAL_MS");
    }
  });

  it("does not start a timer when the interval is 0", () => {
    vi.useFakeTimers();
    const scan = vi.spyOn(service, "scan");

    service.onModuleInit();
    vi.advanceTimersByTime(10 * 60_000);

    expect(scan).not.toHaveBeenCalled();
  });

  it("scans on every tick, never two at once, and keeps going after a failed scan", async () => {
    vi.useFakeTimers();
    const timed = build(60_000);
    let release: () => void = () => {};
    const scan = vi
      .spyOn(timed, "scan")
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            release = () => resolve({ queued: 0, cancelled: 0, sent: 0, dropped: 0, failed: 0 });
          }),
      )
      .mockRejectedValueOnce(new Error("database down"))
      .mockResolvedValue({ queued: 0, cancelled: 0, sent: 0, dropped: 0, failed: 0 });
    timed.onModuleInit();

    await vi.advanceTimersByTimeAsync(60_000);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(scan).toHaveBeenCalledTimes(1);
    release();
    await vi.advanceTimersByTimeAsync(60_000);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(scan).toHaveBeenCalledTimes(3);

    timed.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(scan).toHaveBeenCalledTimes(3);
  });
});

describe("intervalFromEnv", () => {
  it("uses one minute when the variable is unset or blank, and 0 turns the scan off", () => {
    expect(intervalFromEnv(undefined)).toBe(60_000);
    expect(intervalFromEnv("  ")).toBe(60_000);
    expect(intervalFromEnv("0")).toBe(0);
    expect(intervalFromEnv("30000")).toBe(30_000);
    expect(Number.isNaN(intervalFromEnv("soon"))).toBe(true);
  });
});
