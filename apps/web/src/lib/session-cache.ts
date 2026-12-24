import type { AuthStore } from "./auth-store";

/**
 * Forgets every cached answer when the signed-in person changes or signs out, so on a shared
 * computer the next person never sees the last one's bookings, tickets or permissions while
 * their own load (TASK-085). Returns the unsubscribe function.
 */
export function clearCacheOnSignOut(
  store: Pick<AuthStore, "getSession" | "subscribe">,
  cache: { clear: () => void },
): () => void {
  let who = store.getSession()?.user.sub ?? null;
  return store.subscribe(() => {
    const next = store.getSession()?.user.sub ?? null;
    if (next !== who) cache.clear();
    who = next;
  });
}
