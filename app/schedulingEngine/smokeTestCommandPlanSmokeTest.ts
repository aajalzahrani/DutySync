import {
  getSchedulingSmokeTestCommandSummary,
  SCHEDULING_SMOKE_TEST_COMMAND_PLAN,
} from "./smokeTestCommandPlan";
import {
  getCurrentSchedulingImplementationStage,
  getSchedulingRunbookBlockedItems,
  SCHEDULING_IMPLEMENTATION_RUNBOOK,
} from "./implementationRunbook";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Smoke test command plan smoke test failed: ${message}`);
  }
}

export function runSmokeTestCommandPlanSmokeTest(): void {
  assert(
    SCHEDULING_SMOKE_TEST_COMMAND_PLAN.safeDefault,
    "Smoke test command plan should be safe by default.",
  );

  assert(
    SCHEDULING_SMOKE_TEST_COMMAND_PLAN.notes.some((note) => note.includes("must not connect to Firebase")),
    "Command plan should explicitly block Firebase connection.",
  );

  const summary = getSchedulingSmokeTestCommandSummary();
  assert(summary.includes("test:scheduling-engine"), "Command summary should include script name.");

  assert(SCHEDULING_IMPLEMENTATION_RUNBOOK.length >= 5, "Runbook should include implementation stages.");

  const current = getCurrentSchedulingImplementationStage();
  assert(current.stage === "hidden_ui", "Current stage should be hidden_ui.");

  const blocked = getSchedulingRunbookBlockedItems();
  assert(blocked.some((item) => item.includes("Firebase")), "Runbook should keep Firebase blocked at current stage.");
}
