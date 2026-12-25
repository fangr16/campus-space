import { describe, expect, it } from "vitest";
import { renderIndex } from "./index-table";
import { DERIVED_DATA, ORIGINAL_DATA, requirementMarkdown } from "./requirement.fixture";
import { checkDocument, type Requirement } from "./validate";

function requirement(data: Record<string, unknown>): Requirement {
  const file = `docs/requirements/m1/${String(data.id)}.md`;
  const result = checkDocument(file, requirementMarkdown(data));
  if (!result.requirement) throw new Error(`fixture ${file} is invalid`);
  return result.requirement;
}

const MODULE = { dir: "m1", title: "M1 自习座位预约" };
const original = requirement(ORIGINAL_DATA);
const derived = requirement({ ...DERIVED_DATA, tasks: ["TASK-019", "TASK-017"] });
const transferred = requirement({
  ...DERIVED_DATA,
  id: "REQ-M1-12",
  title: "首页三个模块入口",
  status: "已移交",
  note: "移交公共层",
  tasks: [],
});

describe("renderIndex", () => {
  const output = renderIndex(MODULE, [transferred, derived, original]);

  it("titles the page and says it is generated", () => {
    expect(output.startsWith("# M1 自习座位预约 · 需求总览\n")).toBe(true);
    expect(output).toContain("`pnpm req:index`");
  });

  it("lists one linked row per requirement, sorted by id", () => {
    const rows = output.split("\n").filter((line) => line.startsWith("| [REQ-"));

    expect(rows).toEqual([
      "| [REQ-M1-04](m1/REQ-M1-04.md) | 预约 | 原始 | 任务书 O-2 | 已实现 | TASK-010 |",
      "| [REQ-M1-11](m1/REQ-M1-11.md) | 时间优先的预约交互 | 衍生 | REQ-M1-04（组长 2026-11-05） | 进行中 | TASK-017、TASK-019 |",
      "| [REQ-M1-12](m1/REQ-M1-12.md) | 首页三个模块入口 | 衍生 | REQ-M1-04（组长 2026-11-05） | 已移交：移交公共层 | — |",
    ]);
  });

  it("summarises counts by type and by status in lifecycle order", () => {
    expect(output).toContain("共 3 条：原始 1、衍生 2。进行中 1、已实现 1、已移交 1。");
  });

  it("produces the same text whatever order the files were read in", () => {
    expect(renderIndex(MODULE, [original, derived, transferred])).toBe(output);
  });

  it("appends hand-written notes after the table", () => {
    const withNotes = renderIndex(MODULE, [original], "## 领域规则\n\n- 时间统一存 UTC。\n");

    expect(withNotes.endsWith("## 领域规则\n\n- 时间统一存 UTC。\n")).toBe(true);
  });

  it("escapes pipes in titles so the table stays intact", () => {
    const piped = requirement({ ...ORIGINAL_DATA, title: "签到 | 违约" });

    expect(renderIndex(MODULE, [piped])).toContain("| 签到 \\| 违约 |");
  });
});
