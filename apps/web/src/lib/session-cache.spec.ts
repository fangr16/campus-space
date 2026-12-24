import { describe, expect, it, vi } from "vitest";
import { createAuthStore, memoryStorage } from "./auth-store";
import { clearCacheOnSignOut } from "./session-cache";

const user = (sub: string) => ({
  accessToken: `token-${sub}`,
  user: { sub, username: sub, displayName: sub, roles: [], departmentId: null },
});

describe("clearCacheOnSignOut (TASK-085)", () => {
  it("forgets cached answers when someone signs out or another person signs in", () => {
    const store = createAuthStore(memoryStorage());
    const cache = { clear: vi.fn() };
    const stop = clearCacheOnSignOut(store, cache);

    store.signIn(user("admin"));
    expect(cache.clear).toHaveBeenCalledTimes(1);
    store.signOut();
    expect(cache.clear).toHaveBeenCalledTimes(2);
    store.signIn(user("student"));
    expect(cache.clear).toHaveBeenCalledTimes(3);

    stop();
    store.signOut();
    expect(cache.clear).toHaveBeenCalledTimes(3);
  });

  it("keeps the cache when the same person signs in again with a fresh token", () => {
    const store = createAuthStore(memoryStorage());
    store.signIn(user("student"));
    const cache = { clear: vi.fn() };
    clearCacheOnSignOut(store, cache);
    store.signIn(user("student"));
    expect(cache.clear).not.toHaveBeenCalled();
  });
});
