import { z } from "zod";

/**
 * Lifecycle of a business requirement. `待确认` is a draft an agent wrote from something a human
 * said and the human has not confirmed yet; `已移交` and `已撤回` keep dropped items visible
 * instead of deleting them (the task sheet forbids requirements silently leaving the list).
 */
export const STATUSES = [
  "待确认",
  "未开始",
  "进行中",
  "已实现",
  "降级实现",
  "未完成",
  "已移交",
  "已撤回",
] as const;
export type Status = (typeof STATUSES)[number];

/** Statuses that claim working software, so they must point at code and tests. */
export const DELIVERED_STATUSES: readonly Status[] = ["已实现", "降级实现"];

/** Statuses that must say why in `note`. */
export const NOTE_STATUSES: readonly Status[] = ["降级实现", "未完成", "已移交", "已撤回"];

/** Body sections, by their `##` heading. */
export const SECTION = {
  acceptance: "验收标准",
  implementation: "实现",
  verification: "验证",
  quote: "原话",
} as const;

export const REQUIREMENT_ID = /^REQ-(?:M[1-3]|D[1-4]|X)-\d{2}$/;
const RequirementId = z.string().regex(REQUIREMENT_ID, "expected an id like REQ-M1-04");

export const FrontMatterSchema = z.strictObject({
  id: RequirementId,
  title: z.string().min(1),
  /** `original` comes from the assignment text; `derived` was raised during development. */
  type: z.enum(["original", "derived"]),
  /** Anchors in docs/requirements/sources, e.g. O-2. Required for originals. */
  source: z.array(z.string().regex(/^O-\d+(?:\.\d+)?$/, "expected an anchor like O-2")).default([]),
  /** Requirements this one refines. Required for derived requirements. */
  parent: z.array(RequirementId).default([]),
  origin: z.strictObject({
    by: z.string().min(1),
    date: z.iso.date(),
    context: z.string().min(1).optional(),
  }),
  status: z.enum(STATUSES),
  note: z.string().min(1).optional(),
  tasks: z.array(z.string().regex(/^TASK-\d{3}$/, "expected an id like TASK-015")).default([]),
  adr: z.array(z.string().regex(/^ADR-\d{4}$/, "expected an id like ADR-0009")).default([]),
});
export type FrontMatter = z.infer<typeof FrontMatterSchema>;
