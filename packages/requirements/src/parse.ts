import { parse as parseYaml } from "yaml";

export interface ParsedMarkdown {
  /** Raw front matter; validate it with FrontMatterSchema before trusting it. */
  data: unknown;
  /** Content under each `## ` heading, trimmed, keyed by heading text. */
  sections: Record<string, string>;
}

const FENCE = "---";

/**
 * Splits a requirement file into YAML front matter and level-two sections.
 * Throws when the front matter is missing, unterminated or not valid YAML, or when a section
 * heading appears twice. Headings inside fenced code blocks are content, not sections.
 */
export function parseMarkdown(text: string): ParsedMarkdown {
  const lines = text.replace(/^﻿/, "").replace(/\r\n/g, "\n").split("\n");
  if (lines[0] !== FENCE) throw new Error("missing front matter: the file must start with ---");
  const end = lines.indexOf(FENCE, 1);
  if (end === -1) throw new Error("front matter is not closed with ---");

  let data: unknown;
  try {
    data = parseYaml(lines.slice(1, end).join("\n"));
  } catch (error: unknown) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`front matter is not valid YAML: ${reason}`);
  }
  return { data, sections: splitSections(lines.slice(end + 1)) };
}

function splitSections(lines: string[]): Record<string, string> {
  const sections: Record<string, string> = {};
  let heading: string | undefined;
  let buffer: string[] = [];
  let inFence = false;
  const flush = () => {
    if (heading !== undefined) sections[heading] = buffer.join("\n").trim();
  };
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    if (!inFence && line.startsWith("## ")) {
      flush();
      heading = line.slice(3).trim();
      if (heading in sections) throw new Error(`duplicate section "## ${heading}"`);
      buffer = [];
    } else {
      buffer.push(line);
    }
  }
  flush();
  return sections;
}
