import { mkdirSync, rmSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, URL } from "node:url";

const [label, ...filters] = process.argv.slice(2);
if (!label || filters.length === 0) {
  console.error("Usage: node test-suite-gate.mjs <label> <vitest-filter...>");
  process.exit(2);
}

const reportPath = join(process.cwd(), "test-results", `${label}-${process.pid}.json`);
mkdirSync(dirname(reportPath), { recursive: true });
const vitestCli = fileURLToPath(new URL("../../node_modules/vitest/vitest.mjs", import.meta.url));
const result = spawnSync(
  process.execPath,
  [
    vitestCli,
    "run",
    ...filters,
    "--reporter=default",
    "--reporter=json",
    `--outputFile.json=${reportPath}`,
  ],
  { env: process.env, stdio: "inherit" },
);

let gateFailed = false;
try {
  const report = JSON.parse(readFileSync(reportPath, "utf8"));
  const skipped = report.numPendingTests + report.numTodoTests;
  const executed = report.numTotalTests - skipped;
  console.log(
    `SUITE_SUMMARY label=${label} executed=${executed} skipped=${skipped} ` +
      `passed=${report.numPassedTests} failed=${report.numFailedTests} ` +
      `failed_suites=${report.numFailedTestSuites}`,
  );
  if (executed === 0 || skipped !== 0) {
    console.error(`SUITE_GATE_FAILED label=${label} expected_executed=true expected_skipped=0`);
    gateFailed = true;
  }
} catch (error) {
  console.error("SUITE_GATE_FAILED unable to read Vitest JSON report", error);
  gateFailed = true;
} finally {
  rmSync(reportPath, { force: true });
}

if (result.error) {
  console.error("SUITE_GATE_FAILED unable to start Vitest", result.error);
  process.exit(1);
}
process.exit(result.status === 0 && !gateFailed ? 0 : 1);
