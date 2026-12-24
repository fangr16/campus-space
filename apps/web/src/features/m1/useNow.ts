import { useEffect, useState } from "react";

const NOW_REFRESH_MS = 60_000;

/**
 * The current time, moved on once a minute and whenever the tab comes back into view, so a page
 * left open still shows the check-in button when the window opens and stops offering a start
 * that has passed. Between ticks it stays stable, which keeps derived options steady.
 */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const refresh = () => setNow(new Date());
    const timer = globalThis.setInterval(refresh, NOW_REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      globalThis.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return now;
}
