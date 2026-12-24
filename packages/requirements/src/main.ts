import { findRoot, runCheck, writeBoard, writeIndexes } from "./workspace";

/**
 * Command line entry. `check` is the documentation gate wired into `pnpm verify:docs`;
 * `index` rewrites the generated overview files; `board` writes the requirement board page.
 * Exit codes: 0 ok, 1 problems, 2 usage.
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
  if (command === "board") {
    console.info(`wrote ${writeBoard(root)}, open it in a browser`);
    return 0;
  }
  console.error("usage: tsx src/main.ts <check|index|board>");
  return 2;
}

process.exitCode = main(process.argv[2]);
