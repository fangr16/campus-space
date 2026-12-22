import { afterEach, describe, expect, it, vi } from "vitest";
import type { BookingsRepository } from "./bookings.repository";
import { ExpiryService } from "./expiry.service";

const instant = new Date("2026-12-19T00:00:00Z");

function setup(intervalMs = 0) {
  const expirePending = vi.fn().mockResolvedValue(2);
  const clock = { now: vi.fn(() => instant) };
  const service = new ExpiryService({ expirePending } as unknown as BookingsRepository, clock, {
    intervalMs,
  });
  return { service, expirePending, clock };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("expiry scanner", () => {
  it("uses the injected time and reports the number changed", async () => {
    const { service, expirePending, clock } = setup();
    await expect(service.scan()).resolves.toBe(2);
    expect(clock.now).toHaveBeenCalledOnce();
    expect(expirePending).toHaveBeenCalledWith(instant);
    expirePending.mockResolvedValue(0);
    await expect(service.scan()).resolves.toBe(0);
  });

  it("disables the timer at zero but permits manual scans", async () => {
    vi.useFakeTimers();
    const { service, expirePending } = setup(0);
    service.onModuleInit();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(expirePending).not.toHaveBeenCalled();
    await service.scan();
    expect(expirePending).toHaveBeenCalledOnce();
    service.onModuleDestroy();
  });

  it("runs on the interval and clears the timer on destroy", async () => {
    vi.useFakeTimers();
    const { service, expirePending } = setup(60_000);
    service.onModuleInit();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(expirePending).toHaveBeenCalledTimes(1);
    service.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(expirePending).toHaveBeenCalledTimes(1);
  });

  it("rejects invalid intervals", () => {
    for (const interval of [-1, 1.5, Number.NaN, 2_147_483_648]) {
      expect(() => setup(interval).service.onModuleInit()).toThrow(
        "invalid M2_EXPIRY_SCAN_INTERVAL_MS",
      );
    }
  });
});
