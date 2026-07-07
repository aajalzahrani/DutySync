import {
  assertSchedulingSmokeTestReportPassed,
  runSchedulingEngineSmokeTestReport,
  type SchedulingSmokeTestReport,
} from "./smokeTestRegistry";

export interface SchedulingSmokeTestCliOutput {
  exitCode: 0 | 1;
  report: SchedulingSmokeTestReport;
  text: string;
}

function formatResultLine(name: string, status: string, errorMessage: string | null): string {
  if (status === "passed") {
    return `PASS ${name}`;
  }

  return `FAIL ${name}: ${errorMessage ?? "unknown error"}`;
}

export async function getSchedulingSmokeTestCliOutput(): Promise<SchedulingSmokeTestCliOutput> {
  const report = await runSchedulingEngineSmokeTestReport();
  const lines = [
    "Scheduling Engine Smoke Tests",
    `Total: ${report.total}`,
    `Passed: ${report.passedCount}`,
    `Failed: ${report.failedCount}`,
    ...report.results.map((result) => formatResultLine(result.name, result.status, result.errorMessage)),
  ];

  return {
    exitCode: report.passed ? 0 : 1,
    report,
    text: lines.join("\n"),
  };
}

export async function assertSchedulingSmokeTestCliPasses(): Promise<void> {
  const report = await runSchedulingEngineSmokeTestReport();
  assertSchedulingSmokeTestReportPassed(report);
}
