import { describe, expect, it } from "vitest";
import {
  DERIVED_DATA,
  FULL_SECTIONS,
  ORIGINAL_DATA,
  requirementMarkdown,
} from "./requirement.fixture";
import { type CheckContext, checkDocument, checkSet, type Requirement } from "./validate";

const FILE = "docs/requirements/m1/REQ-M1-04.md";
const DERIVED_FILE = "docs/requirements/m1/REQ-M1-11.md";

function messages(file: string, data: Record<string, unknown>, sections = FULL_SECTIONS) {
  return checkDocument(file, requirementMarkdown(data, sections)).problems.map((p) => p.message);
}

function withoutSection(name: string): Record<string, string> {
  return Object.fromEntries(Object.entries(FULL_SECTIONS).filter(([key]) => key !== name));
}

describe("checkDocument", () => {
  it("accepts a complete original requirement and returns its parsed data", () => {
    const result = checkDocument(FILE, requirementMarkdown(ORIGINAL_DATA));

    expect(result.problems).toEqual([]);
    expect(result.requirement?.data.id).toBe("REQ-M1-04");
    expect(result.requirement?.data.parent).toEqual([]);
  });

  it("accepts a derived requirement that names its parent", () => {
    expect(messages(DERIVED_FILE, DERIVED_DATA)).toEqual([]);
  });

  it("requires a derived requirement to name the requirement it came from", () => {
    expect(messages(DERIVED_FILE, { ...DERIVED_DATA, parent: [] })).toEqual([
      "derived requirement must list at least one parent",
    ]);
  });

  it("requires an original requirement to cite the assignment text it comes from", () => {
    expect(messages(FILE, { ...ORIGINAL_DATA, source: [] })).toEqual([
      "original requirement must cite at least one source anchor such as O-2",
    ]);
  });

  it.each(["验收标准", "原话"])("requires a non-empty %s section", (section) => {
    expect(messages(FILE, ORIGINAL_DATA, withoutSection(section))).toEqual([
      `section "## ${section}" is missing or empty`,
    ]);
    expect(messages(FILE, ORIGINAL_DATA, { ...FULL_SECTIONS, [section]: "   " })).toEqual([
      `section "## ${section}" is missing or empty`,
    ]);
  });

  it.each(["实现", "验证"])("requires %s once the status claims delivery", (section) => {
    expect(messages(FILE, ORIGINAL_DATA, withoutSection(section))).toEqual([
      `status 已实现 requires a non-empty "## ${section}" section`,
    ]);
  });

  it("does not require implementation evidence before delivery", () => {
    const sections = withoutSection("实现");
    delete sections.验证;

    expect(messages(FILE, { ...ORIGINAL_DATA, status: "进行中" }, sections)).toEqual([]);
  });

  it.each(["降级实现", "未完成", "已移交", "已撤回"])("requires a note for status %s", (status) => {
    expect(messages(FILE, { ...ORIGINAL_DATA, status })).toEqual([
      `status ${status} requires a note explaining why`,
    ]);
    expect(messages(FILE, { ...ORIGINAL_DATA, status, note: "移交公共层" })).toEqual([]);
  });

  it("rejects a status outside the allowed list", () => {
    const result = messages(FILE, { ...ORIGINAL_DATA, status: "完成" });

    expect(result).toHaveLength(1);
    expect(result[0]).toMatch(/^status: /);
  });

  it("rejects malformed ids, dates and unknown fields", () => {
    const result = messages(FILE, {
      ...ORIGINAL_DATA,
      tasks: ["TASK-10"],
      origin: { by: "任务书", date: "2026/10/08" },
      owner: "组长",
    });

    expect(result).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^tasks\.0: /),
        expect.stringMatching(/^origin\.date: /),
        expect.stringMatching(/owner/),
      ]),
    );
  });

  it("requires the file name to match the id", () => {
    expect(messages("docs/requirements/m1/REQ-M1-05.md", ORIGINAL_DATA)).toEqual([
      "file name must be REQ-M1-04.md to match the id",
    ]);
  });

  it("reports unreadable front matter as a problem instead of throwing", () => {
    const result = checkDocument(FILE, "# no front matter\n");

    expect(result.requirement).toBeUndefined();
    expect(result.problems).toEqual([
      { file: FILE, message: expect.stringMatching(/front matter/) },
    ]);
  });
});

function requirement(file: string, data: Record<string, unknown>): Requirement {
  const result = checkDocument(file, requirementMarkdown(data));
  if (!result.requirement) throw new Error(`fixture ${file} is invalid`);
  return result.requirement;
}

const CONTEXT: CheckContext = {
  legacyIds: new Set(["REQ-M2-01"]),
  sourceAnchors: new Set(["O-2"]),
  taskIds: new Set(["TASK-010", "TASK-019"]),
  adrIds: new Set(["ADR-0010"]),
  taskReferences: [],
  migratedPrefixes: ["REQ-M1-"],
};

describe("checkSet", () => {
  const original = requirement(FILE, ORIGINAL_DATA);
  const derived = requirement(DERIVED_FILE, DERIVED_DATA);

  it("accepts requirements whose references all resolve", () => {
    expect(checkSet([original, derived], CONTEXT)).toEqual([]);
  });

  it("reports a duplicate id on the second file", () => {
    const copy = { ...original, file: "docs/requirements/x/REQ-M1-04.md" };

    expect(checkSet([original, copy], CONTEXT)).toEqual([
      {
        file: copy.file,
        message: "duplicate id REQ-M1-04, also in docs/requirements/m1/REQ-M1-04.md",
      },
    ]);
  });

  it("reports a parent that does not exist anywhere", () => {
    const orphan = requirement(DERIVED_FILE, { ...DERIVED_DATA, parent: ["REQ-M1-99"] });

    expect(checkSet([orphan], CONTEXT)).toEqual([
      { file: DERIVED_FILE, message: "parent REQ-M1-99 does not exist" },
    ]);
  });

  it("accepts a parent that still lives in an unmigrated module table", () => {
    const fromM2 = requirement(DERIVED_FILE, { ...DERIVED_DATA, parent: ["REQ-M2-01"] });

    expect(checkSet([fromM2], CONTEXT)).toEqual([]);
  });

  it("rejects a requirement that is its own parent", () => {
    const loop = requirement(DERIVED_FILE, { ...DERIVED_DATA, parent: ["REQ-M1-11"] });

    expect(checkSet([loop], CONTEXT)).toEqual([
      { file: DERIVED_FILE, message: "REQ-M1-11 cannot be its own parent" },
    ]);
  });

  it("reports a source anchor missing from docs/requirements/sources", () => {
    const unknown = requirement(FILE, { ...ORIGINAL_DATA, source: ["O-9"] });

    expect(checkSet([unknown], CONTEXT)).toEqual([
      { file: FILE, message: "source O-9 is not an anchor in docs/requirements/sources" },
    ]);
  });

  it("reports a task id that is not in the task table", () => {
    const unknown = requirement(FILE, { ...ORIGINAL_DATA, tasks: ["TASK-099"] });

    expect(checkSet([unknown], CONTEXT)).toEqual([
      { file: FILE, message: "task TASK-099 is not in docs/plan/tasks.md" },
    ]);
  });

  it("reports a decision record that does not exist", () => {
    const cited = requirement(DERIVED_FILE, { ...DERIVED_DATA, adr: ["ADR-0010", "ADR-0099"] });

    expect(checkSet([original, cited], CONTEXT)).toEqual([
      { file: DERIVED_FILE, message: "decision record ADR-0099 does not exist in docs/adr" },
    ]);
  });

  it("reports task-table references to missing requirements of migrated modules only", () => {
    const context = { ...CONTEXT, taskReferences: ["REQ-M1-04", "REQ-M1-42", "REQ-M2-07"] };

    expect(checkSet([original, derived], context)).toEqual([
      {
        file: "docs/plan/tasks.md",
        message: "references REQ-M1-42, which has no requirement file",
      },
    ]);
  });
});
