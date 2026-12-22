import { findRoot, runCheck, writeIndexes } from "./workspace";

/**
 * Command line entry. `check` is the documentation gate wired into `pnpm verify:docs`;
 * `index` rewrites the generated overview files. Exit codes: 0 ok, 1 problems, 2 usage.
 */
function main(command: string | undefined): number {
  const root = findRoot();
  if (command === "check") {
    const problems = runCheck(root);
    for (const problem of problems) {
      console.error(`verify-requirements: ${problem.file}: ${problem.message}`);
    }
    if (problems.length > 0) {
      console.error("verify-requirements: FAILED");
      return 1;
    }
    console.info("verify-requirements: ok");
    return 0;
  }
  if (command === "index") {
    for (const path of writeIndexes(root)) console.info(`wrote ${path}`);
    return 0;
  }
  console.error("usage: tsx src/main.ts <check|index>");
  return 2;
}

process.exitCode = main(process.argv[2]);
