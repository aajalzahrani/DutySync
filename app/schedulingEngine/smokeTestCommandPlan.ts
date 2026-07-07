export interface SchedulingSmokeTestCommandPlan {
  recommendedScriptName: string;
  recommendedCommand: string;
  safeDefault: boolean;
  packageJsonChangeRequired: boolean;
  notes: string[];
}

export const SCHEDULING_SMOKE_TEST_COMMAND_PLAN: SchedulingSmokeTestCommandPlan = {
  recommendedScriptName: "test:scheduling-engine",
  recommendedCommand: "node scripts/run-scheduling-engine-smoke-tests.js",
  safeDefault: true,
  packageJsonChangeRequired: true,
  notes: [
    "Do not add this command until the team approves adding scripts.",
    "The command should only run local TypeScript/JavaScript smoke tests.",
    "The command must not connect to Firebase.",
    "The command must not enable feature flags.",
    "The command must not modify app data.",
  ],
};

export function getSchedulingSmokeTestCommandSummary(): string {
  return [
    `Script: ${SCHEDULING_SMOKE_TEST_COMMAND_PLAN.recommendedScriptName}`,
    `Command: ${SCHEDULING_SMOKE_TEST_COMMAND_PLAN.recommendedCommand}`,
    `Safe default: ${SCHEDULING_SMOKE_TEST_COMMAND_PLAN.safeDefault ? "yes" : "no"}`,
    `Needs package.json change: ${SCHEDULING_SMOKE_TEST_COMMAND_PLAN.packageJsonChangeRequired ? "yes" : "no"}`,
    `Notes: ${SCHEDULING_SMOKE_TEST_COMMAND_PLAN.notes.join(" | ")}`,
  ].join("\n");
}
