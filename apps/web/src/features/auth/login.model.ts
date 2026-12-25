/** Where a visitor lands after logging in when nothing better is known: the workbench (REQ-M1-14). */
export const DEFAULT_AFTER_LOGIN = "/";

/** One slash, then plain path characters only: no `//`, backslash, `%`, `:` or control chars. */
const IN_SITE_PATH = /^\/(?!\/)[A-Za-z0-9/_\-.~]*$/;

/**
 * The in-app path AppShell sent the visitor away from (`state.from`), so a deep link such as a
 * scanned check-in code still works after logging in. Anything that is not a plain same-site
 * path falls back to the room list, so the state can never redirect off the site.
 */
export function returnPathFrom(state: unknown): string {
  const from = (state as { from?: unknown } | null | undefined)?.from;
  if (
    typeof from !== "string" ||
    !IN_SITE_PATH.test(from) ||
    // No empty or dot segments anywhere, e.g. "/.//evil.example" or "/a/../b".
    from.includes("//") ||
    /(^|\/)\.{1,2}(\/|$)/.test(from) ||
    from === "/login"
  ) {
    return DEFAULT_AFTER_LOGIN;
  }
  return from;
}
