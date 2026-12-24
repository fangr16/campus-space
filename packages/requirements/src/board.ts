import { STATUSES, type Status } from "./schema";
import type { Requirement } from "./validate";

/*
 * Data of the requirement board (TASK-086): every requirement of every module, from its own
 * file or from the module's legacy table, linked to its parents, children and tasks. Pure, so
 * the page and the tests see the same thing; workspace.ts does the reading.
 */

export type StatusGroup = Status | "其他";

export interface BoardTask {
  id: string;
  title: string;
  owner: string;
  status: string;
  /**
   * Requirement ids the task row names, with the shorthands of tasks.md expanded:
   * "REQ-M1-01 至 REQ-M1-11", "REQ-M2-01、02". "REQ-M3-*" stays as is and means the whole module.
   */
  requirements: string[];
}

export interface BoardChange {
  date: string;
  what: string;
  basis: string;
  by: string;
}

export interface BoardItem {
  id: string;
  /** Module key, e.g. m1. */
  module: string;
  /** `table`: a row of a module that still keeps one table instead of one file each. */
  kind: "original" | "derived" | "table";
  title: string;
  /** The status as written, which may carry a reason after it. */
  status: string;
  group: StatusGroup;
  /** Who raised it and when, or the assignment anchors; empty for table rows. */
  origin: string;
  parents: string[];
  children: string[];
  tasks: string[];
  adr: string[];
  note: string;
  description: string;
  acceptance: string;
  quote: string;
  changes: BoardChange[];
  /** Repository-relative file that holds it. */
  file: string;
}

export interface BoardModule {
  key: string;
  title: string;
}

export interface Board {
  generatedAt: string;
  modules: BoardModule[];
  items: BoardItem[];
  tasks: BoardTask[];
}

export interface BoardInput {
  generatedAt: string;
  /** Text of docs/plan/tasks.md. */
  tasks: string;
  /** In display order; a migrated module brings its files, the others their legacy table. */
  modules: Array<BoardModule & { requirements?: readonly Requirement[]; table?: string }>;
}

const REQUIREMENT_ID = /REQ-(?:M[1-3]|D[1-4]|X)-(?:\d{2}(?!\d)|\*)/g;
const RANGE = /(REQ-(?:M[1-3]|D[1-4]|X)-)(\d{2})\s*至\s*\1(\d{2})(?!\d)/g;
const SHORT_LIST = /(REQ-(?:M[1-3]|D[1-4]|X)-)(\d{2})((?:\s*[、,，]\s*\d{2}(?!\d))+)/g;

export function statusGroup(status: string): StatusGroup {
  return STATUSES.find((s) => status.trim().startsWith(s)) ?? "其他";
}

/**
 * Every requirement id in the text, in order and once each, with "A 至 B" ranges and "A、02"
 * lists filled in. A reversed range is left as its two ends.
 */
export function requirementIds(text: string): string[] {
  const filled = text
    .replace(RANGE, (_, prefix: string, from: string, to: string) => {
      const ids: string[] = [];
      for (let n = Number(from); n <= Number(to); n += 1) ids.push(`${prefix}${pad(n)}`);
      return ids.length > 0 ? ids.join("、") : `${prefix}${from}、${prefix}${to}`;
    })
    .replace(SHORT_LIST, (_, prefix: string, first: string, rest: string) =>
      [first, ...(rest.match(/\d{2}/g) ?? [])].map((n) => `${prefix}${n}`).join("、"),
    );
  return [...new Set(filled.match(REQUIREMENT_ID) ?? [])];
}

/** Whether a task naming `ref` serves requirement `id`; "REQ-M3-*" serves all of M3. */
function serves(ref: string, id: string): boolean {
  return ref.endsWith("*") ? id.startsWith(ref.slice(0, -1)) : ref === id;
}

export function parseTasks(text: string): BoardTask[] {
  return parseTable(text)
    .filter((row) => /^TASK-\d{3}$/.test(row.ID ?? ""))
    .map((row) => ({
      id: row.ID ?? "",
      title: row.任务 ?? "",
      owner: row.负责人 ?? "",
      status: row.状态 ?? "",
      requirements: requirementIds(row.需求 ?? ""),
    }));
}

/** Rows of a legacy module table; columns are found by heading, so extra columns are fine. */
export function tableItems(module: string, text: string, file = `docs/requirements/${module}.md`) {
  return parseTable(text)
    .filter((row) => /^REQ-/.test(row.ID ?? ""))
    .map(
      (row): BoardItem => ({
        ...blank(row.ID ?? "", module, file),
        kind: "table",
        title: row.需求 ?? "",
        status: row.状态 ?? "",
        group: statusGroup(row.状态 ?? ""),
        acceptance: column(row, "验收标准"),
      }),
    );
}

export function buildBoard(input: BoardInput): Board {
  const tasks = parseTasks(input.tasks);
  const items = input.modules.flatMap((module) =>
    module.requirements
      ? module.requirements.map((r) => fileItem(module.key, r))
      : module.table
        ? tableItems(module.key, module.table)
        : [],
  );
  const linked = items.map((item) => ({
    ...item,
    children: items.filter((other) => other.parents.includes(item.id)).map((other) => other.id),
    tasks: [
      ...new Set([
        ...item.tasks,
        ...tasks.filter((t) => t.requirements.some((r) => serves(r, item.id))).map((t) => t.id),
      ]),
    ].sort(),
  }));
  return {
    generatedAt: input.generatedAt,
    modules: input.modules.map(({ key, title }) => ({ key, title })),
    items: linked,
    tasks,
  };
}

function fileItem(module: string, { file, data, sections }: Requirement): BoardItem {
  return {
    ...blank(data.id, module, file),
    kind: data.type,
    title: data.title,
    status: data.status,
    group: data.status,
    origin:
      data.type === "original"
        ? `任务书 ${data.source.join("、")}`
        : `${data.origin.by} ${data.origin.date}`,
    parents: [...data.parent],
    tasks: [...data.tasks],
    adr: [...data.adr],
    note: data.note ?? "",
    description: sections.描述 ?? "",
    acceptance: sections.验收标准 ?? "",
    quote: sections.原话 ?? "",
    changes: parseTable(sections.变更历史 ?? "")
      .filter((row) => row.日期)
      .map((row) => ({
        date: row.日期 ?? "",
        what: row.改了什么 ?? "",
        basis: row.原话或依据 ?? "",
        by: row.提出人 ?? "",
      })),
  };
}

function blank(id: string, module: string, file: string): BoardItem {
  return {
    id,
    module,
    kind: "table",
    title: "",
    status: "",
    group: "其他",
    origin: "",
    parents: [],
    children: [],
    tasks: [],
    adr: [],
    note: "",
    description: "",
    acceptance: "",
    quote: "",
    changes: [],
    file,
  };
}

/** The first cell whose heading starts with `prefix`, e.g. 验收标准（可测试）. */
function column(row: Record<string, string>, prefix: string): string {
  const key = Object.keys(row).find((k) => k.startsWith(prefix));
  return key ? (row[key] ?? "") : "";
}

/**
 * Rows of every markdown table in the text as {heading: cell}. A table starts at a row followed
 * by a `|---|` line.
 */
function parseTable(text: string): Array<Record<string, string>> {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const rows: Array<Record<string, string>> = [];
  let headings: string[] | null = null;
  lines.forEach((line, index) => {
    if (!line.trim().startsWith("|")) {
      headings = null;
      return;
    }
    if (/^\|[\s:|-]+\|?\s*$/.test(line.trim())) return;
    const next = lines[index + 1]?.trim() ?? "";
    if (/^\|[\s:|-]+\|?\s*$/.test(next) && next.includes("-")) {
      headings = cells(line);
      return;
    }
    if (!headings) return;
    const values = cells(line);
    rows.push(Object.fromEntries(headings.map((h, i) => [h, values[i] ?? ""])));
  });
  return rows;
}

/** Cells of one table row; `\|` and a bar inside a `code span` belong to the cell. */
function cells(line: string): string[] {
  const body = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  const out: string[] = [];
  let cell = "";
  let inCode = false;
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (ch === "\\" && body[i + 1] === "|") {
      cell += "|";
      i += 1;
    } else if (ch === "|" && !inCode) {
      out.push(cell.trim());
      cell = "";
    } else {
      if (ch === "`") inCode = !inCode;
      cell += ch;
    }
  }
  out.push(cell.trim());
  return out;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}
