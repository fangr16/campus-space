import { describe, expect, it } from "vitest";
import { parseMarkdown } from "./parse";

describe("parseMarkdown", () => {
  it("separates YAML front matter from the level-two sections", () => {
    const text = [
      "---",
      "id: REQ-M1-04",
      "tasks: [TASK-010]",
      "---",
      "",
      "# REQ-M1-04 预约",
      "",
      "## 验收标准",
      "",
      "1. 非整点被拒绝",
      "2. 超过上限被拒绝",
      "",
      "## 原话",
      "> 每次预约均以整点小时为单位",
      "",
    ].join("\n");

    const parsed = parseMarkdown(text);

    expect(parsed.data).toEqual({ id: "REQ-M1-04", tasks: ["TASK-010"] });
    expect(parsed.sections).toEqual({
      验收标准: "1. 非整点被拒绝\n2. 超过上限被拒绝",
      原话: "> 每次预约均以整点小时为单位",
    });
  });

  it("reads files checked out with Windows line endings", () => {
    const parsed = parseMarkdown("---\r\nid: REQ-M1-04\r\n---\r\n## 原话\r\n> 原文\r\n");

    expect(parsed.data).toEqual({ id: "REQ-M1-04" });
    expect(parsed.sections).toEqual({ 原话: "> 原文" });
  });

  it("keeps YAML dates as plain strings so the schema can check their format", () => {
    const parsed = parseMarkdown("---\norigin: { date: 2026-11-05 }\n---\n");

    expect(parsed.data).toEqual({ origin: { date: "2026-11-05" } });
  });

  it("does not treat deeper headings as new sections", () => {
    const parsed = parseMarkdown("---\nid: x\n---\n## 描述\n\n### 背景\n正文\n");

    expect(parsed.sections).toEqual({ 描述: "### 背景\n正文" });
  });

  it("reads a file saved with a UTF-8 byte order mark", () => {
    const parsed = parseMarkdown("﻿---\nid: REQ-M1-04\n---\n## 原话\n> 原文\n");

    expect(parsed.data).toEqual({ id: "REQ-M1-04" });
  });

  it("ignores headings inside fenced code blocks", () => {
    const text = "---\nid: x\n---\n## 描述\n\n```markdown\n## 验收标准\n1. 示例\n```\n";

    expect(parseMarkdown(text).sections).toEqual({
      描述: "```markdown\n## 验收标准\n1. 示例\n```",
    });
  });

  it("rejects a section heading used twice, so one copy cannot hide the other", () => {
    expect(() => parseMarkdown("---\nid: x\n---\n## 原话\n> a\n## 原话\n> b\n")).toThrow(
      'duplicate section "## 原话"',
    );
  });

  it("rejects a file without front matter", () => {
    expect(() => parseMarkdown("# REQ-M1-04\n")).toThrow(/front matter/);
  });

  it("rejects front matter that is never closed", () => {
    expect(() => parseMarkdown("---\nid: REQ-M1-04\n")).toThrow(/front matter/);
  });

  it("reports invalid YAML instead of returning partial data", () => {
    expect(() => parseMarkdown("---\nid: [unclosed\n---\n")).toThrow(/YAML/);
  });
});
