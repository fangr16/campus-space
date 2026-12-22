import { parseMarkdown } from "./parse";
import {
  DELIVERED_STATUSES,
  type FrontMatter,
  FrontMatterSchema,
  NOTE_STATUSES,
  SECTION,
} from "./schema";

export interface Problem {
  /** Repository-relative path with forward slashes. */
  file: string;
  message: string;
}

export interface Requirement {
  file: string;
  data: FrontMatter;
  sections: Record<string, string>;
}

export interface CheckResult {
  /** Present when the front matter is well formed, even if other rules failed. */
  requirement?: Requirement;
  problems: Problem[];
}

/** Facts from outside the requirement files that cross-file rules need. */
export interface CheckContext {
  /** Ids still defined in the table of a module that has not migrated to one file per requirement. */
  legacyIds: ReadonlySet<string>;
  /** Anchors such as O-2 found in docs/requirements/sources. */
  sourceAnchors: ReadonlySet<string>;
  taskIds: ReadonlySet<string>;
  /** Ids from the `# ADR-NNNN:` title of every decision record under docs/adr. */
  adrIds: ReadonlySet<string>;
  /** Every requirement id mentioned anywhere in the task table. */
  taskReferences: readonly string[];
  /** Id prefixes of migrated modules, e.g. REQ-M1-; only these are checked against the task table. */
  migratedPrefixes: readonly string[];
}

export const TASKS_FILE = "docs/plan/tasks.md";

/** Validates one requirement file on its own: front matter shape, required sections, status rules. */
export function checkDocument(file: string, text: string): CheckResult {
  let parsed: ReturnType<typeof parseMarkdown>;
  try {
    parsed = parseMarkdown(text);
  } catch (error: unknown) {
    return {
      problems: [{ file, message: error instanceof Error ? error.message : String(error) }],
    };
  }
  const result = FrontMatterSchema.safeParse(parsed.data);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => ({
      file,
      message: `${issue.path.join(".") || "front matter"}: ${issue.message}`,
    }));
    return { problems };
  }
  const requirement = { file, data: result.data, sections: parsed.sections };
  return {
    requirement,
    problems: documentRules(requirement).map((message) => ({ file, message })),
  };
}

function documentRules({ file, data, sections }: Requirement): string[] {
  const problems: string[] = [];
  const expectedName = `${data.id}.md`;
  if (file.split("/").pop() !== expectedName) {
    problems.push(`file name must be ${expectedName} to match the id`);
  }
  if (data.type === "derived" && data.parent.length === 0) {
    problems.push("derived requirement must list at least one parent");
  }
  if (data.type === "original" && data.source.length === 0) {
    problems.push("original requirement must cite at least one source anchor such as O-2");
  }
  for (const name of [SECTION.acceptance, SECTION.quote]) {
    if (!sections[name]) problems.push(`section "## ${name}" is missing or empty`);
  }
  if (DELIVERED_STATUSES.includes(data.status)) {
    for (const name of [SECTION.implementation, SECTION.verification]) {
      if (!sections[name])
        problems.push(`status ${data.status} requires a non-empty "## ${name}" section`);
    }
  }
  if (NOTE_STATUSES.includes(data.status) && !data.note) {
    problems.push(`status ${data.status} requires a note explaining why`);
  }
  return problems;
}

/** Rules that need every requirement at once: unique ids and references that resolve. */
export function checkSet(requirements: readonly Requirement[], context: CheckContext): Problem[] {
  const fileById = new Map<string, string>();
  const problems: Problem[] = [];
  for (const { file, data } of requirements) {
    const first = fileById.get(data.id);
    if (first) problems.push({ file, message: `duplicate id ${data.id}, also in ${first}` });
    else fileById.set(data.id, file);
  }
  for (const requirement of requirements) {
    problems.push(...referenceProblems(requirement, fileById, context));
  }
  const missing = new Set(
    context.taskReferences.filter(
      (id) => context.migratedPrefixes.some((prefix) => id.startsWith(prefix)) && !fileById.has(id),
    ),
  );
  for (const id of missing) {
    problems.push({ file: TASKS_FILE, message: `references ${id}, which has no requirement file` });
  }
  return problems;
}

function referenceProblems(
  { file, data }: Requirement,
  fileById: ReadonlyMap<string, string>,
  context: CheckContext,
): Problem[] {
  const messages: string[] = [];
  for (const parent of data.parent) {
    if (parent === data.id) messages.push(`${data.id} cannot be its own parent`);
    else if (!fileById.has(parent) && !context.legacyIds.has(parent)) {
      messages.push(`parent ${parent} does not exist`);
    }
  }
  for (const anchor of data.source) {
    if (!context.sourceAnchors.has(anchor)) {
      messages.push(`source ${anchor} is not an anchor in docs/requirements/sources`);
    }
  }
  for (const task of data.tasks) {
    if (!context.taskIds.has(task)) messages.push(`task ${task} is not in ${TASKS_FILE}`);
  }
  for (const adr of data.adr) {
    if (!context.adrIds.has(adr))
      messages.push(`decision record ${adr} does not exist in docs/adr`);
  }
  return messages.map((message) => ({ file, message }));
}
