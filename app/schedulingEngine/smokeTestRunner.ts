import {
  assertSchedulingSmokeTestReportPassed,
  runSchedulingEngineSmokeTestReport,
  type SchedulingSmokeTestReport,
} from "./smokeTestRegistry";

export async function runSchedulingEngineSmokeTests(): Promise<void> {
  const report = await runSchedulingEngineSmokeTestReport();
  assertSchedulingSmokeTestReportPassed(report);
}

export async function getSchedulingEngineSmokeTestReport(): Promise<SchedulingSmokeTestReport> {
  return runSchedulingEngineSmokeTestReport();
}
