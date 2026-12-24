import { describe, expect, it } from "vitest";
import {
  type DraftStorage,
  dropDraft,
  keepDraft,
  sessionDrafts,
  takeDraft,
} from "./layout-draft.model";
import type { Draft } from "./layout-editor.model";

function memory(): DraftStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

const draft: Draft = {
  seats: [
    { key: "s1", id: "s1", code: "01", x: 2, y: 2, isActive: true, hasHistory: false, booked: 0 },
  ],
  outlets: [{ key: "new-1", code: "R1", kind: "RAIL", x: 5, y: 4, range: 3 }],
};

describe("layout drafts left on the page", () => {
  it("gives back a draft based on the current version", () => {
    const storage = memory();
    keepDraft(storage, "r1", 4, draft);
    expect(takeDraft(storage, "r1", 4)).toEqual({ kind: "draft", draft });
    expect(takeDraft(storage, "r2", 4)).toBeNull();
  });

  it("reports a draft someone else's save made stale, without touching storage", () => {
    const storage = memory();
    keepDraft(storage, "r1", 4, draft);
    expect(takeDraft(storage, "r1", 5)).toEqual({ kind: "outdated" });
    expect(takeDraft(storage, "r1", 5)).toEqual({ kind: "outdated" });
    dropDraft(storage, "r1");
    expect(takeDraft(storage, "r1", 5)).toBeNull();
  });

  it("forgets a saved or abandoned draft and ignores anything malformed", () => {
    const storage = memory();
    keepDraft(storage, "r1", 4, draft);
    dropDraft(storage, "r1");
    expect(takeDraft(storage, "r1", 4)).toBeNull();
    storage.setItem("m1.layout-draft.r1", "{not json");
    expect(takeDraft(storage, "r1", 4)).toBeNull();
    storage.setItem("m1.layout-draft.r1", JSON.stringify({ version: 4, draft: { seats: [{}] } }));
    expect(takeDraft(storage, "r1", 4)).toBeNull();
  });

  it("keeps working when storage refuses or is missing", () => {
    const broken: DraftStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("full");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    expect(() => keepDraft(broken, "r1", 1, draft)).not.toThrow();
    expect(() => dropDraft(broken, "r1")).not.toThrow();
    expect(takeDraft(broken, "r1", 1)).toBeNull();
    expect(takeDraft(null, "r1", 1)).toBeNull();
    expect(sessionDrafts()).toBeNull();
  });
});
