import { describe, expect, it } from "vitest";
import {
  type Board,
  buildBoard,
  parseTasks,
  requirementIds,
  statusGroup,
  tableItems,
} from "./board";
import { renderBoardPage } from "./board-page";
import {
  DERIVED_DATA,
  FULL_SECTIONS,
  ORIGINAL_DATA,
  requirementMarkdown,
} from "./requirement.fixture";
import { checkDocument } from "./validate";

const TASKS = [
  "| ID | 任务 | 需求 | 负责人 | 依赖 | 状态 |",
  "|---|---|---|---|---|---|",
  "| TASK-010 | 预约 | REQ-M1-04 | 组长 | — | 完成 |",
  "| TASK-072 | 换格式 | REQ-M1-01 至 REQ-M1-03、REQ-X-01 | 组长 | TASK-071 | 评审中 |",
  "| TASK-071 | 工具 | — | 组长 | — | 待领 |",
].join("\n");

const M2_TABLE = [
  "# M2",
  "",
  "| ID | 需求 | 验收标准（可测试） | 状态 | 实现 | 验证 |",
  "|---|---|---|---|---|---|",
  "| REQ-M2-01 | 申请权限门槛 | 学生提交返回 403 | 未开始 | | |",
  "| REQ-M2-02 | 申请提交 | 时段重叠\\|冲突时拒绝 | 进行中（提交已实现） | `bookings/` | `x.spec.ts` |",
].join("\n");

const D_TABLE = [
  "| ID | 子域 | 需求 | 验收标准（可测试） | 状态 | 实现 | 验证 |",
  "|---|---|---|---|---|---|---|",
  "| REQ-D1-01 | D1 | 统一登录 | 登录返回令牌 | 已实现 | | |",
  "| REQ-D2-01 | D2 | 消息 | 能读 | 说不清 | | |",
].join("\n");

function fileRequirement(data: Record<string, unknown>, sections = FULL_SECTIONS) {
  const result = checkDocument(
    `docs/requirements/m1/${String(data.id)}.md`,
    requirementMarkdown(data, sections),
  );
  if (!result.requirement) throw new Error("fixture must parse");
  return result.requirement;
}

const HISTORY = [
  "| 日期 | 改了什么 | 原话或依据 | 提出人 |",
  "|---|---|---|---|",
  "| 2026-11-05 | 提出 | 组长在验收时说：先选时间 | 组长 |",
  "| 2026-11-06 | 改时长 | 依据 ADR-0009 | AI 提议 |",
].join("\n");

function board(): Board {
  return buildBoard({
    generatedAt: "2026-12-24 20:00",
    tasks: TASKS,
    modules: [
      {
        key: "m1",
        title: "M1 自习座位预约",
        requirements: [
          fileRequirement(ORIGINAL_DATA),
          fileRequirement(DERIVED_DATA, { ...FULL_SECTIONS, 变更历史: HISTORY }),
        ],
      },
      { key: "m2", title: "M2 整教室预约与审批", table: M2_TABLE },
      { key: "d", title: "D 公共层", table: D_TABLE },
      { key: "m3", title: "M3 物业报修工单" },
    ],
  });
}

const item = (b: Board, id: string) => {
  const found = b.items.find((i) => i.id === id);
  if (!found) throw new Error(`${id} missing`);
  return found;
};

describe("parseTasks", () => {
  it("reads each task with its owner, status and the requirements it serves, ranges expanded", () => {
    expect(parseTasks(TASKS)).toEqual([
      { id: "TASK-010", title: "预约", owner: "组长", status: "完成", requirements: ["REQ-M1-04"] },
      {
        id: "TASK-072",
        title: "换格式",
        owner: "组长",
        status: "评审中",
        requirements: ["REQ-M1-01", "REQ-M1-02", "REQ-M1-03", "REQ-X-01"],
      },
      { id: "TASK-071", title: "工具", owner: "组长", status: "待领", requirements: [] },
    ]);
  });
});

describe("requirementIds", () => {
  it("expands every shorthand tasks.md uses", () => {
    expect(requirementIds("REQ-M2-01、02")).toEqual(["REQ-M2-01", "REQ-M2-02"]);
    expect(requirementIds("REQ-D3-01, 02，05 与 REQ-X-02")).toEqual([
      "REQ-D3-01",
      "REQ-D3-02",
      "REQ-D3-05",
      "REQ-X-02",
    ]);
    expect(requirementIds("REQ-M3-*")).toEqual(["REQ-M3-*"]);
  });

  it("keeps a reversed range's two ends and never cuts a longer number short", () => {
    expect(requirementIds("REQ-M1-05 至 REQ-M1-03")).toEqual(["REQ-M1-05", "REQ-M1-03"]);
    expect(requirementIds("REQ-M1-123")).toEqual([]);
  });
});

describe("statusGroup", () => {
  it("files free text under the status it starts with, anything else under 其他", () => {
    expect(statusGroup("已实现")).toBe("已实现");
    expect(statusGroup("进行中（提交已实现）")).toBe("进行中");
    expect(statusGroup("降级实现：只做了一级")).toBe("降级实现");
    expect(statusGroup("说不清")).toBe("其他");
    expect(statusGroup("")).toBe("其他");
  });
});

describe("tableItems", () => {
  it("reads a module that still keeps its requirements in one table, escaped pipes included", () => {
    const [first, second] = tableItems("m2", M2_TABLE);
    expect(first).toMatchObject({
      id: "REQ-M2-01",
      module: "m2",
      kind: "table",
      title: "申请权限门槛",
      acceptance: "学生提交返回 403",
      status: "未开始",
      group: "未开始",
      file: "docs/requirements/m2.md",
    });
    expect(second).toMatchObject({
      acceptance: "时段重叠|冲突时拒绝",
      status: "进行中（提交已实现）",
      group: "进行中",
    });
  });

  it("keeps a bar inside a code span in its cell", () => {
    const table = [
      "| ID | 需求 | 状态 |",
      "|---|---|---|",
      "| REQ-M3-01 | 支持 `a|b` 两种写法 | 已实现 |",
    ].join("\n");
    expect(tableItems("m3", table)[0]).toMatchObject({
      title: "支持 `a|b` 两种写法",
      group: "已实现",
    });
  });

  it("finds columns by their heading, so a table with an extra column still reads", () => {
    expect(tableItems("d", D_TABLE).map((i) => [i.id, i.title, i.group])).toEqual([
      ["REQ-D1-01", "统一登录", "已实现"],
      ["REQ-D2-01", "消息", "其他"],
    ]);
  });
});

describe("buildBoard", () => {
  it("keeps the modules and their requirements in the given order", () => {
    expect(board().modules).toEqual([
      { key: "m1", title: "M1 自习座位预约" },
      { key: "m2", title: "M2 整教室预约与审批" },
      { key: "d", title: "D 公共层" },
      { key: "m3", title: "M3 物业报修工单" },
    ]);
    expect(board().items.map((i) => i.id)).toEqual([
      "REQ-M1-04",
      "REQ-M1-11",
      "REQ-M2-01",
      "REQ-M2-02",
      "REQ-D1-01",
      "REQ-D2-01",
    ]);
  });

  it("reads a requirement file: where it came from, its text and its change history", () => {
    const derived = item(board(), "REQ-M1-11");
    expect(derived).toMatchObject({
      kind: "derived",
      title: "时间优先的预约交互",
      status: "进行中",
      group: "进行中",
      origin: "组长 2026-11-05",
      parents: ["REQ-M1-04"],
      description: FULL_SECTIONS.描述,
      acceptance: FULL_SECTIONS.验收标准,
      quote: FULL_SECTIONS.原话,
      file: "docs/requirements/m1/REQ-M1-11.md",
    });
    expect(derived.changes).toEqual([
      { date: "2026-11-05", what: "提出", basis: "组长在验收时说：先选时间", by: "组长" },
      { date: "2026-11-06", what: "改时长", basis: "依据 ADR-0009", by: "AI 提议" },
    ]);
    expect(item(board(), "REQ-M1-04").origin).toBe("任务书 O-2");
  });

  it("links parents to children and tasks to requirements from both sides", () => {
    const b = board();
    expect(item(b, "REQ-M1-04").children).toEqual(["REQ-M1-11"]);
    // TASK-010 is named in the file and in the task table; it appears once.
    expect(item(b, "REQ-M1-04").tasks).toEqual(["TASK-010"]);
    expect(item(b, "REQ-M1-11").tasks).toEqual(["TASK-019"]);
  });

  it("links a task that names a whole module to every requirement of it", () => {
    const b = buildBoard({
      generatedAt: "",
      tasks: [
        "| ID | 任务 | 需求 | 负责人 | 依赖 | 状态 |",
        "|---|---|---|---|---|---|",
        "| TASK-020 | M2 全部 | REQ-M2-* | 甲 | — | 进行中 |",
      ].join("\n"),
      modules: [{ key: "m2", title: "M2", table: M2_TABLE }],
    });
    expect(item(b, "REQ-M2-01").tasks).toEqual(["TASK-020"]);
    expect(item(b, "REQ-M2-02").tasks).toEqual(["TASK-020"]);
  });

  it("lists a requirement's tasks in id order whichever side named them", () => {
    const b = buildBoard({
      generatedAt: "",
      tasks: TASKS,
      modules: [
        {
          key: "m1",
          title: "M1",
          requirements: [fileRequirement({ ...ORIGINAL_DATA, tasks: ["TASK-072"] })],
        },
      ],
    });
    expect(item(b, "REQ-M1-04").tasks).toEqual(["TASK-010", "TASK-072"]);
    expect(b.tasks.map((t) => t.id)).toEqual(["TASK-010", "TASK-072", "TASK-071"]);
  });
});

describe("renderBoardPage", () => {
  it("embeds the board so the page reads it back unchanged", () => {
    const b = board();
    const page = renderBoardPage(b);
    const json = /<script type="application\/json" id="board-data">([\s\S]*?)<\/script>/.exec(
      page,
    )?.[1];
    expect(JSON.parse(json ?? "null")).toEqual(b);
    expect(page).toContain("<title>需求看板</title>");
    expect(page).toContain("2026-12-24 20:00");
  });

  it("keeps markup inside requirement text from closing the data or running", () => {
    const b = board();
    const hostile = {
      ...b,
      items: [{ ...item(b, "REQ-M1-04"), title: "</script><img src=x onerror=alert(1)>" }],
    };
    const page = renderBoardPage(hostile);
    expect(page).not.toContain("</script><img");
    expect(page).toContain("\\u003c/script>\\u003cimg");
    // The page script only ever writes text, never markup built from data.
    expect(page).not.toMatch(/innerHTML\s*=/);
  });
});
