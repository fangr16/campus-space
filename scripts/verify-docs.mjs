#!/usr/bin/env node
/**
 * Runs every documentation gate in sequence and fails if any of them fails.
 * Add new gates here so `pnpm verify:docs`, lefthook and CI stay in sync.
 */
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const requirements = join(here, "..", "packages", "requirements");

const gates = [[join(here, "verify-agents-budget.mjs")], [join(here, "verify-adr.mjs")]];
let failed = false;

// The requirement gate is TypeScript; run it through the tsx that its package depends on.
try {
  const tsx = createRequire(join(requirements, "package.json")).resolve("tsx/cli");
  gates.push([tsx, join(requirements, "src", "main.ts"), "check"]);
} catch {
  console.error("verify-requirements: tsx not found; run `pnpm install` first");
  failed = true;
}

for (const args of gates) {
  const result = spawnSync(process.execPath, args, { stdio: "inherit" });
  if (result.status !== 0) failed = true;
}
process.exit(failed ? 1 : 0);
