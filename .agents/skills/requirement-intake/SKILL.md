---
name: requirement-intake
description: Use whenever a human states a business need, changes how a feature should behave, or rejects a behavior during a session, and before closing any task whose scope changed. Classifies the input and records it as a requirement file under docs/requirements so nothing a stakeholder asked for disappears.
---

# requirement-intake

Business requirements are the teacher's assignment text plus everything a stakeholder adds
while the system is being built. Conversations are not durable; requirement files are. Format
and statuses: `docs/requirements/README.md` (Chinese). Decision: ADR-0018.

## Classify first

| The human said | It is | Record |
|---|---|---|
| A capability or rule users or admins will notice that no requirement covers ("show seats on a 2D floor plan") | New derived requirement | New `REQ-<module>-NN.md`, `type: derived`, `status: 待确认` |
| A change to how a recorded requirement behaves ("choose the duration after the seat") | Change | Edit that file; append a row to `## 变更历史` |
| Something should not be built, or belongs to another module | Scope decision | Keep the file; set `已撤回` or `已移交` with `note` |
| Wrong output, crash, wording, styling within the agreed behavior | Bug or detail | Task or merge request only, no requirement file |
| Tooling, deployment, refactoring, performance budgets | Technical work | `docs/plan/tasks.md` and ADRs |

If two rows fit, ask the human which one they mean. Never guess a scope decision.

## Recording

1. Quote the human verbatim in `## 原话` (or in the 变更历史 row) with the date. Do not
   paraphrase; paraphrase is what drifts.
2. `parent` is the requirement the new one refines, or the original it serves. Find it in
   `docs/requirements/<module>/`; an unmigrated module's table ids are also valid parents.
3. Draft testable acceptance criteria: each names a test, a request with its expected
   response, or a UI state. Show them to the human and wait for confirmation before moving
   the status past `待确认`.
4. Never delete a requirement file and never reuse an id.
5. Run `pnpm req:index`, then `pnpm verify:docs`, and commit the requirement file in the
   same merge request as the code that implements it.

## Before finishing a task

Re-read the requirement files the task touched. If what shipped differs from the acceptance
criteria, update the criteria with the human's agreement or set `降级实现` with a `note`;
fill `## 实现` and `## 验证` when the status becomes `已实现`.
