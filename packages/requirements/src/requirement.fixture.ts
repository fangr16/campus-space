import { stringify } from "yaml";

/** Test-only builders for requirement files. Kept in src so every spec shares one shape. */

export const ORIGINAL_DATA = {
  id: "REQ-M1-04",
  title: "预约",
  type: "original",
  source: ["O-2"],
  origin: { by: "任务书", date: "2026-10-08" },
  status: "已实现",
  tasks: ["TASK-010"],
};

export const DERIVED_DATA = {
  id: "REQ-M1-11",
  title: "时间优先的预约交互",
  type: "derived",
  parent: ["REQ-M1-04"],
  origin: { by: "组长", date: "2026-11-05", context: "验收 TASK-010 前端后" },
  status: "进行中",
  tasks: ["TASK-019"],
};

export const FULL_SECTIONS: Record<string, string> = {
  描述: "学生按整点预约座位。",
  验收标准: "1. 非整点被拒绝，`details.rule = slot-boundary`",
  实现: "`apps/m1-seat/src/reservations/`",
  验证: "`reservations.int-spec.ts`",
  原话: "> 每次预约均以整点小时为单位",
};

/** Renders a requirement file the way a human would write it: front matter, then `##` sections. */
export function requirementMarkdown(
  data: Record<string, unknown>,
  sections: Record<string, string> = FULL_SECTIONS,
): string {
  const body = Object.entries(sections)
    .map(([heading, content]) => `## ${heading}\n\n${content}\n`)
    .join("\n");
  return `---\n${stringify(data)}---\n\n# ${String(data.id)} ${String(data.title)}\n\n${body}`;
}
