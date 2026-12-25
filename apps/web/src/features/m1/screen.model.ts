/** The screen key travels in the link's fragment (#key=…), which browsers never send to a server. */
export function screenKeyFromHash(hash: string): string {
  return new URLSearchParams(hash.replace(/^#/, "")).get("key") ?? "";
}

/** "042917" as "042 917": two groups read more easily from the back of a room. */
export function formatCode(code: string): string {
  return `${code.slice(0, 3)} ${code.slice(3)}`;
}

/** Whole seconds until the code on screen is replaced; zero once it is due. */
export function secondsLeft(validUntil: string, now: Date): number {
  return Math.max(0, Math.round((new Date(validUntil).getTime() - now.getTime()) / 1000));
}

/**
 * What the QR code opens: the check-in page with room and code in the path. The path survives
 * the login redirect, which keeps only the pathname, so a student who scans signed out still
 * lands on the right check-in after logging in.
 */
export function checkInLink(origin: string, roomId: string, code: string): string {
  return `${origin}/m1/check-in/${encodeURIComponent(roomId)}/${encodeURIComponent(code)}`;
}
