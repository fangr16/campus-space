import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DERIVED_DATA, ORIGINAL_DATA, requirementMarkdown } from "./requirement.fixture";
import { BOARD_FILE, findRoot, runCheck, writeBoard, writeIndexes } from "./workspace";

let root: string;

function write(relative: string, content: string): void {
  const path = join(root, relative);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

function messages(): string[] {
  return runCheck(root).map((p) => `${p.file}: ${p.message}`);
}

const TASKS =
  "| ID | 任务 | 需求 |\n|---|---|---|\n| TASK-010 | 预约 | REQ-M1-04 |\n| TASK-019 | 交互 | REQ-M1-11 |\n";
const SOURCES = "# 任务书附件 1\n\n### O-2 预约功能\n\n原文……\n";
const LEGACY_M2 = "# M2\n\n| ID | 需求 |\n|---|---|\n| REQ-M2-01 | 申请 |\n";

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "requirements-"));
  write("pnpm-workspace.yaml", "packages: []\n");
  write("docs/plan/tasks.md", TASKS);
  write("docs/requirements/m1.md", "# M1 旧表\n\n| ID | 需求 |\n|---|---|\n| REQ-M1-04 | 预约 |\n");
  write("docs/requirements/m2.md", LEGACY_M2);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function migrateM1(): void {
  write("docs/requirements/sources/assignment-m1.md", SOURCES);
  write("docs/requirements/m1/REQ-M1-04.md", requirementMarkdown(ORIGINAL_DATA));
  write("docs/requirements/m1/REQ-M1-11.md", requirementMarkdown(DERIVED_DATA));
}

describe("writeBoard (TASK-086)", () => {
  it("writes one page with migrated files and legacy tables, stamped in Beijing time", () => {
    migrateM1();

    expect(writeBoard(root, new Date("2026-12-24T12:05:00Z"))).toBe(BOARD_FILE);
    const page = readFileSync(join(root, BOARD_FILE), "utf8");
    expect(BOARD_FILE).toBe("reports/requirements-board.html");
    expect(page).toContain('"id":"REQ-M1-04"');
    expect(page).toContain('"id":"REQ-M1-11"');
    expect(page).toContain('"id":"REQ-M2-01"');
    expect(page).toContain('"generatedAt":"2026-12-24 20:05"');
    expect(page).toContain('"id":"TASK-019"');
  });

  it("also works before any module has migrated", () => {
    writeBoard(root);
    const page = readFileSync(join(root, BOARD_FILE), "utf8");
    expect(page).toContain('"id":"REQ-M1-04","module":"m1","kind":"table"');
  });
});

describe("runCheck", () => {
  it("leaves a repository with only legacy tables untouched", () => {
    expect(messages()).toEqual([]);
  });

  it("asks for regeneration when a migrated module's index is stale", () => {
    migrateM1();

    expect(messages()).toEqual(["docs/requirements/m1.md: out of date, run `pnpm req:index`"]);
  });

  it("passes once the indexes are regenerated, and regeneration is stable", () => {
    migrateM1();

    expect(writeIndexes(root)).toEqual(["docs/requirements/m1.md"]);
    const first = readFileSync(join(root, "docs/requirements/m1.md"), "utf8");
    writeIndexes(root);

    expect(messages()).toEqual([]);
    expect(readFileSync(join(root, "docs/requirements/m1.md"), "utf8")).toBe(first);
    expect(first).toContain("[REQ-M1-11](m1/REQ-M1-11.md)");
  });

  it("treats an index checked out with Windows line endings as fresh", () => {
    migrateM1();
    writeIndexes(root);
    const path = join(root, "docs/requirements/m1.md");
    writeFileSync(path, readFileSync(path, "utf8").replace(/\n/g, "\r\n"));

    expect(messages()).toEqual([]);
  });

  it("includes the module's hand-written notes in the index", () => {
    migrateM1();
    write("docs/requirements/m1/_notes.md", "## 领域规则\n\n- 时间统一存 UTC。\n");
    writeIndexes(root);

    expect(readFileSync(join(root, "docs/requirements/m1.md"), "utf8")).toContain("## 领域规则");
  });

  it("lets a migrated requirement point at a parent in an unmigrated table", () => {
    migrateM1();
    write(
      "docs/requirements/m1/REQ-M1-11.md",
      requirementMarkdown({ ...DERIVED_DATA, parent: ["REQ-M2-01"] }),
    );
    writeIndexes(root);

    expect(messages()).toEqual([]);
  });

  it("reports problems inside requirement files with repository-relative paths", () => {
    migrateM1();
    write(
      "docs/requirements/m1/REQ-M1-11.md",
      requirementMarkdown({ ...DERIVED_DATA, tasks: ["TASK-099"] }),
    );
    writeIndexes(root);

    expect(messages()).toEqual([
      "docs/requirements/m1/REQ-M1-11.md: task TASK-099 is not in docs/plan/tasks.md",
    ]);
  });

  it("reports a module directory nobody registered", () => {
    write("docs/requirements/m9/REQ-M1-04.md", requirementMarkdown(ORIGINAL_DATA));

    expect(messages()).toEqual([
      "docs/requirements/m9: unknown module directory; register it in MODULES",
    ]);
  });

  it("reports stray files inside a module directory", () => {
    migrateM1();
    write("docs/requirements/m1/draft.md", "随手记");
    writeIndexes(root);

    expect(messages()).toEqual([
      "docs/requirements/m1/draft.md: unexpected file; requirement files are named REQ-*.md",
    ]);
  });

  it("does not regenerate an index for a module that has no requirement files yet", () => {
    mkdirSync(join(root, "docs/requirements/m1"), { recursive: true });

    expect(writeIndexes(root)).toEqual([]);
    expect(messages()).toEqual([]);
  });

  it("reports misnamed files instead of silently treating the module as unmigrated", () => {
    write("docs/requirements/m1/req-m1-04.md", requirementMarkdown(ORIGINAL_DATA));

    expect(messages()).toEqual([
      "docs/requirements/m1/req-m1-04.md: unexpected file; requirement files are named REQ-*.md",
    ]);
    expect(writeIndexes(root)).toEqual([]);
    expect(readFileSync(join(root, "docs/requirements/m1.md"), "utf8")).toContain("# M1 旧表");
  });

  it("reports a directory that looks like a requirement file", () => {
    migrateM1();
    mkdirSync(join(root, "docs/requirements/m1/REQ-M1-05.md"));
    writeIndexes(root);

    expect(messages()).toEqual([
      "docs/requirements/m1/REQ-M1-05.md: unexpected file; requirement files are named REQ-*.md",
    ]);
  });

  it("keeps the index fresh when the notes were saved with Windows line endings", () => {
    migrateM1();
    write("docs/requirements/m1/_notes.md", "## 规则\r\n\r\n- 时间统一存 UTC。\r\n");
    writeIndexes(root);

    expect(messages()).toEqual([]);
    expect(readFileSync(join(root, "docs/requirements/m1.md"), "utf8")).not.toContain("\r");
  });

  it("rejects a requirement filed under another module's directory", () => {
    migrateM1();
    write(
      "docs/requirements/m1/REQ-M2-02.md",
      requirementMarkdown({ ...ORIGINAL_DATA, id: "REQ-M2-02" }),
    );
    writeIndexes(root);

    expect(messages()).toEqual([
      "docs/requirements/m1/REQ-M2-02.md: id REQ-M2-02 belongs to another module; m1 holds REQ-M1-* only",
    ]);
  });

  it("checks task-table references against migrated modules only", () => {
    migrateM1();
    write("docs/plan/tasks.md", `${TASKS}| TASK-020 | 杂项 | REQ-M1-42、REQ-M2-07 |\n`);
    writeIndexes(root);

    expect(messages()).toEqual([
      "docs/plan/tasks.md: references REQ-M1-42, which has no requirement file",
    ]);
  });

  it("recognises shared-layer ids, whose prefix carries the sub-domain number", () => {
    write("docs/requirements/sources/assignment-m1.md", SOURCES);
    write(
      "docs/requirements/d/REQ-D1-01.md",
      requirementMarkdown({ ...ORIGINAL_DATA, id: "REQ-D1-01", tasks: [] }),
    );
    write("docs/plan/tasks.md", `${TASKS}| TASK-040 | 角色 | REQ-D1-01、REQ-D4-02 |\n`);
    writeIndexes(root);

    expect(messages()).toEqual([
      "docs/plan/tasks.md: references REQ-D4-02, which has no requirement file",
    ]);
  });

  it("checks cited decision records against the ADR files", () => {
    migrateM1();
    write("docs/adr/implemented/2026-11-05-time-first.md", "# ADR-0010: 时间优先\n");
    write(
      "docs/requirements/m1/REQ-M1-11.md",
      requirementMarkdown({ ...DERIVED_DATA, adr: ["ADR-0010", "ADR-0099"] }),
    );
    writeIndexes(root);

    expect(messages()).toEqual([
      "docs/requirements/m1/REQ-M1-11.md: decision record ADR-0099 does not exist in docs/adr",
    ]);
  });
});

describe("findRoot", () => {
  it("walks up to the directory that holds pnpm-workspace.yaml", () => {
    const nested = join(root, "packages", "requirements");
    mkdirSync(nested, { recursive: true });

    expect(findRoot(nested)).toBe(root);
  });

  it("fails clearly outside a workspace", () => {
    const outside = mkdtempSync(join(tmpdir(), "no-workspace-"));
    try {
      expect(() => findRoot(outside)).toThrow(/pnpm-workspace\.yaml/);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });
});
