import { NOTE_STATUSES, STATUSES } from "./schema";
import type { Requirement } from "./validate";

export interface ModuleInfo {
  /** Directory under docs/requirements that holds the module's requirement files. */
  dir: string;
  title: string;
}

const TYPE_LABEL = { original: "原始", derived: "衍生" } as const;

/**
 * Renders a module's overview page. Output depends only on the requirement data, never on the
 * order files were read, so `pnpm verify:docs` can compare it byte for byte with the committed file.
 */
export function renderIndex(
  module: ModuleInfo,
  requirements: readonly Requirement[],
  notes?: string,
): string {
  const sorted = [...requirements].sort((a, b) => (a.data.id < b.data.id ? -1 : 1));
  const lines = [
    `# ${module.title} · 需求总览`,
    "",
    `> 本文件由 \`pnpm req:index\` 根据 \`${module.dir}/\` 下的需求文件生成，请勿手改。` +
      "改需求请编辑对应文件，格式与流程见 [README](README.md)。",
    "",
    summary(sorted),
    "",
    "| 编号 | 需求 | 类型 | 来源 | 状态 | 任务 |",
    "|---|---|---|---|---|---|",
    ...sorted.map((requirement) => row(module.dir, requirement)),
  ];
  const table = `${lines.join("\n")}\n`;
  return notes ? `${table}\n${notes.trim()}\n` : table;
}

function summary(requirements: readonly Requirement[]): string {
  const count = (predicate: (r: Requirement) => boolean) => requirements.filter(predicate).length;
  const byStatus = STATUSES.map(
    (status) => [status, count((r) => r.data.status === status)] as const,
  )
    .filter(([, n]) => n > 0)
    .map(([status, n]) => `${status} ${n}`)
    .join("、");
  const originals = count((r) => r.data.type === "original");
  return `共 ${requirements.length} 条：原始 ${originals}、衍生 ${requirements.length - originals}。${byStatus}。`;
}

function row(dir: string, { data }: Requirement): string {
  const origin =
    data.type === "original"
      ? `任务书 ${data.source.join("、")}`
      : `${data.parent.join("、")}（${data.origin.by} ${data.origin.date}）`;
  const status =
    data.note && NOTE_STATUSES.includes(data.status) ? `${data.status}：${data.note}` : data.status;
  const tasks = data.tasks.length > 0 ? [...data.tasks].sort().join("、") : "—";
  const cells = [
    `[${data.id}](${dir}/${data.id}.md)`,
    data.title,
    TYPE_LABEL[data.type],
    origin,
    status,
    tasks,
  ];
  return `| ${cells.map(escapeCell).join(" | ")} |`;
}

function escapeCell(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\n/g, " ");
}
