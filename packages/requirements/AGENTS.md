# packages/requirements

Tooling for business requirement files (ADR-0018). Not imported by any app; it runs as a
documentation gate and generator. Format and statuses: `docs/requirements/README.md`.

## Owns

- `schema.ts` front matter schema, statuses and required section names. Status values are
  Chinese because the documents are; keep them in sync with the README.
- `parse.ts` front matter and `##` section splitting (handles CRLF checkouts).
- `validate.ts` single-file rules (`checkDocument`) and cross-file rules (`checkSet`).
- `index-table.ts` the generated overview; output must not depend on file read order.
- `board.ts` and `board-page.ts` the requirement board (ADR-0030): data, then one HTML file
  with no outside script. The page script sets text only; never build markup from data.
- `workspace.ts` filesystem loading, `MODULES` registry, `runCheck`, `writeIndexes`, `writeBoard`.
- `main.ts` CLI: `check` (wired into `pnpm verify:docs`), `index` (`pnpm req:index`) and
  `board` (`pnpm req:board`, writes git-ignored `reports/requirements-board.html`).

## Rules

- A module counts as migrated once `docs/requirements/<dir>/` holds a `REQ-*.md` file; until
  then its legacy table is read only to collect ids that may be referenced as parents.
- Every rule has a spec that fails when the rule is removed. Add the spec first.
- Messages name the file and say what to do; they are read by people fixing docs.
- Runtime dependencies stay `yaml` and `zod`.
