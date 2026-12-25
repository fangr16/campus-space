import type { Draft } from "./layout-editor.model";

/*
 * Unsaved floor plans survive leaving the page in the same tab (TASK-014): the app's router
 * cannot hold navigation back, so the editor keeps its draft here and offers it again on return.
 * Storage is a convenience: when the browser refuses it, the editor still works, it only forgets.
 */

export type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** What was waiting for a room: a draft to continue, or one made stale by a later save. */
export type Waiting = { kind: "draft"; draft: Draft } | { kind: "outdated" } | null;

const keyOf = (roomId: string) => `m1.layout-draft.${roomId}`;

/** This tab's session storage, or null where there is none (tests, blocked storage). */
export function sessionDrafts(): DraftStorage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

function isItem(value: unknown): boolean {
  const item = value as { key?: unknown; code?: unknown; x?: unknown; y?: unknown } | null;
  return (
    typeof item?.key === "string" &&
    typeof item.code === "string" &&
    Number.isInteger(item.x) &&
    Number.isInteger(item.y)
  );
}

function isDraft(value: unknown): value is Draft {
  const draft = value as { seats?: unknown; outlets?: unknown } | null;
  return (
    Array.isArray(draft?.seats) &&
    Array.isArray(draft.outlets) &&
    draft.seats.every(isItem) &&
    draft.outlets.every(isItem)
  );
}

/** Remembers the draft against the room version it was based on. */
export function keepDraft(
  storage: DraftStorage | null,
  roomId: string,
  version: number,
  draft: Draft,
): void {
  try {
    storage?.setItem(keyOf(roomId), JSON.stringify({ version, draft }));
  } catch {
    // Full or blocked storage: the draft stays on the page and is only lost on leaving it.
  }
}

export function dropDraft(storage: DraftStorage | null, roomId: string): void {
  try {
    storage?.removeItem(keyOf(roomId));
  } catch {
    // Nothing to clean up when storage cannot be reached.
  }
}

/**
 * The draft left for this room, if it was based on `version`; one based on an older version can
 * no longer be saved and is reported as outdated. Reading changes nothing (React may call it
 * twice): the editor drops what it does not continue as soon as nothing is unsaved.
 */
export function takeDraft(storage: DraftStorage | null, roomId: string, version: number): Waiting {
  let raw: string | null = null;
  try {
    raw = storage?.getItem(keyOf(roomId)) ?? null;
  } catch {
    return null;
  }
  if (!raw) return null;
  let parsed: { version?: unknown; draft?: unknown };
  try {
    parsed = JSON.parse(raw) as { version?: unknown; draft?: unknown };
  } catch {
    return null;
  }
  if (!isDraft(parsed.draft)) return null;
  if (parsed.version !== version) return { kind: "outdated" };
  return { kind: "draft", draft: parsed.draft };
}
