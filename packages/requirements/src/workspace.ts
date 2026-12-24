import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { buildBoard } from "./board";
import { renderBoardPage } from "./board-page";
import { renderIndex } from "./index-table";
import {
  type CheckContext,
  checkDocument,
  checkSet,
  type Problem,
  type Requirement,
  TASKS_FILE,
} from "./validate";

interface ModuleConfig {
  title: string;
  /** Overview file in docs/requirements; a legacy table until the module migrates, then generated. */
  index: string;
  /** Id prefix owned by the module. `d` uses REQ-D because its ids carry a sub-domain: REQ-D1-01. */
  prefix: string;
}

/** Every module that may keep requirement files under docs/requirements/<key>/. */
export const MODULES: Readonly<Record<string, ModuleConfig>> = {
  m1: { title: "M1 自习座位预约", index: "m1.md", prefix: "REQ-M1-" },
  m2: { title: "M2 整教室预约与审批", index: "m2.md", prefix: "REQ-M2-" },
  m3: { title: "M3 物业报修工单", index: "m3.md", prefix: "REQ-M3-" },
  d: { title: "D 公共层", index: "d.md", prefix: "REQ-D" },
  x: { title: "跨模块集成点", index: "cross-module.md", prefix: "REQ-X-" },
};

const REQUIREMENTS_DIR = "docs/requirements";
const SOURCES_DIR = "sources";
const NOTES_FILE = "_notes.md";
const REQUIREMENT_FILE = /^REQ-.+\.md$/;

interface MigratedModule {
  dir: string;
  config: ModuleConfig;
  indexPath: string;
  requirements: Requirement[];
  notes?: string;
}

interface Workspace {
  modules: MigratedModule[];
  problems: Problem[];
  context: CheckContext;
}

/** The nearest directory at or above `start` that holds pnpm-workspace.yaml. */
export function findRoot(start: string = process.cwd()): string {
  let dir = resolve(start);
  for (;;) {
    if (existsSync(join(dir, "pnpm-workspace.yaml"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) throw new Error(`no pnpm-workspace.yaml found at or above ${start}`);
    dir = parent;
  }
}

/** Every problem `pnpm verify:docs` should report, including stale generated indexes. */
export function runCheck(root: string): Problem[] {
  const workspace = loadWorkspace(root);
  const all = workspace.modules.flatMap((module) => module.requirements);
  const problems = [...workspace.problems, ...checkSet(all, workspace.context)];
  for (const module of workspace.modules) {
    if (readText(root, module.indexPath) !== render(module)) {
      problems.push({ file: module.indexPath, message: "out of date, run `pnpm req:index`" });
    }
  }
  return problems;
}

/** Regenerates the overview of every migrated module and returns the paths written. */
export function writeIndexes(root: string): string[] {
  return loadWorkspace(root).modules.map((module) => {
    writeFileSync(join(root, module.indexPath), render(module));
    return module.indexPath;
  });
}

/** Where `pnpm req:board` writes; reports/ is git-ignored, the page is never committed. */
export const BOARD_FILE = "reports/requirements-board.html";

/**
 * Writes the requirement board (TASK-086) from the files, the legacy tables of modules that
 * have not migrated and the task table, and returns its repository-relative path.
 */
export function writeBoard(root: string, now: Date = new Date()): string {
  const workspace = loadWorkspace(root);
  const board = buildBoard({
    generatedAt: beijingTime(now),
    tasks: readText(root, TASKS_FILE) ?? "",
    modules: Object.entries(MODULES).map(([key, config]) => {
      const migrated = workspace.modules.find((module) => module.dir === key);
      return migrated
        ? { key, title: config.title, requirements: migrated.requirements }
        : {
            key,
            title: config.title,
            table: readText(root, `${REQUIREMENTS_DIR}/${config.index}`) ?? "",
          };
    }),
  });
  mkdirSync(join(root, dirname(BOARD_FILE)), { recursive: true });
  writeFileSync(join(root, BOARD_FILE), renderBoardPage(board));
  return BOARD_FILE;
}

/** "2026-12-24 20:05" in Beijing time, whatever the machine's zone. */
function beijingTime(now: Date): string {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(now);
}

function render(module: MigratedModule): string {
  return renderIndex(
    { dir: module.dir, title: module.config.title },
    module.requirements,
    module.notes,
  );
}

function loadWorkspace(root: string): Workspace {
  const problems: Problem[] = [];
  const modules: MigratedModule[] = [];
  for (const dir of moduleDirectories(root)) {
    const config = MODULES[dir];
    if (!config) {
      problems.push({
        file: `${REQUIREMENTS_DIR}/${dir}`,
        message: "unknown module directory; register it in MODULES",
      });
      continue;
    }
    const module = loadModule(root, dir, config, problems);
    if (module) modules.push(module);
  }
  return { modules, problems, context: buildContext(root, modules) };
}

function moduleDirectories(root: string): string[] {
  const path = join(root, REQUIREMENTS_DIR);
  if (!existsSync(path)) return [];
  return readdirSync(path, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== SOURCES_DIR)
    .map((entry) => entry.name)
    .sort();
}

/**
 * Reports every problem in the directory, but returns undefined until it holds at least one
 * readable requirement, so a half-started migration never overwrites the legacy table.
 */
function loadModule(
  root: string,
  dir: string,
  config: ModuleConfig,
  problems: Problem[],
): MigratedModule | undefined {
  const base = `${REQUIREMENTS_DIR}/${dir}`;
  const entries = readdirSync(join(root, base), { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : 1,
  );
  const requirements: Requirement[] = [];
  for (const entry of entries) {
    if (entry.name === NOTES_FILE) continue;
    const file = `${base}/${entry.name}`;
    if (!entry.isFile() || !REQUIREMENT_FILE.test(entry.name)) {
      problems.push({ file, message: "unexpected file; requirement files are named REQ-*.md" });
      continue;
    }
    const result = checkDocument(file, readText(root, file) ?? "");
    problems.push(...result.problems);
    if (!result.requirement) continue;
    const { id } = result.requirement.data;
    if (!id.startsWith(config.prefix)) {
      problems.push({
        file,
        message: `id ${id} belongs to another module; ${dir} holds ${config.prefix}* only`,
      });
    }
    requirements.push(result.requirement);
  }
  if (requirements.length === 0) return undefined;
  const notes = readText(root, `${base}/${NOTES_FILE}`);
  const indexPath = `${REQUIREMENTS_DIR}/${config.index}`;
  return { dir, config, indexPath, requirements, ...(notes ? { notes } : {}) };
}

function buildContext(root: string, modules: readonly MigratedModule[]): CheckContext {
  const migrated = new Set(modules.map((module) => module.dir));
  const legacyTables = Object.entries(MODULES)
    .filter(([dir]) => !migrated.has(dir))
    .map(([, config]) => readText(root, `${REQUIREMENTS_DIR}/${config.index}`) ?? "");
  const sourcesDir = `${REQUIREMENTS_DIR}/${SOURCES_DIR}`;
  const sources = existsSync(join(root, sourcesDir))
    ? readdirSync(join(root, sourcesDir))
        .filter((name) => name.endsWith(".md"))
        .map((name) => readText(root, `${sourcesDir}/${name}`) ?? "")
    : [];
  const tasks = readText(root, TASKS_FILE) ?? "";
  const adrs = markdownFiles(root, "docs/adr").map((file) => readText(root, file) ?? "");
  return {
    legacyIds: new Set(
      legacyTables.flatMap((text) => matches(text, /^\|\s*(REQ-[A-Z0-9]+-\d{2})\s*\|/gm)),
    ),
    sourceAnchors: new Set(
      sources.flatMap((text) => matches(text, /^#{2,6}\s+(O-\d+(?:\.\d+)?)(?=\s|$)/gm)),
    ),
    taskIds: new Set(matches(tasks, /^\|\s*(TASK-\d{3})\s*\|/gm)),
    adrIds: new Set(adrs.flatMap((text) => matches(text, /^# (ADR-\d{4}):/gm))),
    taskReferences: [...new Set(matches(tasks, /(REQ-(?:M[1-3]|D[1-4]|X)-\d{2})/g))],
    migratedPrefixes: modules.map((module) => module.config.prefix),
  };
}

function matches(text: string, pattern: RegExp): string[] {
  return [...text.matchAll(pattern)].map((match) => match[1] ?? "");
}

/** `.md` files directly inside each subdirectory of `relative`, e.g. docs/adr/implemented/*.md. */
function markdownFiles(root: string, relative: string): string[] {
  const path = join(root, relative);
  if (!existsSync(path)) return [];
  return readdirSync(path, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) =>
      readdirSync(join(path, entry.name))
        .filter((name) => name.endsWith(".md"))
        .map((name) => `${relative}/${entry.name}/${name}`),
    );
}

/** File text with LF line endings and no byte order mark, or undefined when it does not exist. */
function readText(root: string, relative: string): string | undefined {
  const path = join(root, relative);
  if (!existsSync(path)) return undefined;
  return readFileSync(path, "utf8").replace(/^﻿/, "").replace(/\r\n/g, "\n");
}
