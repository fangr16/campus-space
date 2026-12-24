import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaService } from "../prisma/prisma.service";
import { LOCK_BUDGET_MS, SeatStatusRepository } from "./seat-status.repository";

const conflict = () =>
  Object.assign(new Error("23P01 exclusion constraint"), { meta: { code: "23P01" } });

/** A database whose transactions each take `ms` and then trip the exclusion constraint. */
function slowConflicts(ms: number) {
  const $transaction = vi.fn(
    async (_work: unknown, _limits: { maxWait: number; timeout: number }) => {
      vi.setSystemTime(Date.now() + ms);
      throw conflict();
    },
  );
  return {
    repository: new SeatStatusRepository({ $transaction } as unknown as PrismaService),
    $transaction,
  };
}

describe("SeatStatusRepository.withRoomLock", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-24T02:00:00.000Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("gives every attempt only what is left of the budget, waits included", async () => {
    const { repository, $transaction } = slowConflicts(100);
    await expect(repository.withRoomLock("r1", async () => 1)).rejects.toThrow("23P01");
    expect($transaction).toHaveBeenCalledTimes(3);
    const limits = $transaction.mock.calls.map(([, l]) => l.maxWait + l.timeout);
    expect(limits).toEqual([LOCK_BUDGET_MS, LOCK_BUDGET_MS - 100, LOCK_BUDGET_MS - 200]);
  });

  it("stops retrying once too little of the budget is left to finish before the caller gives up", async () => {
    const { repository, $transaction } = slowConflicts(1_300);
    await expect(repository.withRoomLock("r1", async () => 1)).rejects.toThrow("23P01");
    expect($transaction).toHaveBeenCalledTimes(2);
    expect(Date.now() - new Date("2026-12-24T02:00:00.000Z").getTime()).toBeLessThan(3_000);
  });
});
