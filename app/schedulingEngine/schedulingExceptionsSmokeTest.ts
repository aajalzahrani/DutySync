import { evaluateSchedulingExceptions } from "./schedulingExceptionEvaluator";
import { summarizeSchedulingExceptionReadiness } from "./schedulingExceptionReadiness";
import type { SchedulingExceptionRule } from "./schedulingExceptions";

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Scheduling exceptions smoke test failed: ${message}`);
  }
}

export function runSchedulingExceptionsSmokeTest() {
  const rules: SchedulingExceptionRule[] = [
    {
      id: "rule-001",
      kind: "code_exception",
      severity: "blocking",
      source: "admin",
      employeeId: "001",
      codeId: "ICU",
      range: { startDate: "2026-07-10", endDate: "2026-07-12" },
      enabled: true,
    },
    {
      id: "rule-002",
      kind: "employee_exception",
      severity: "warning",
      source: "manual_review",
      employeeId: "002",
      enabled: true,
    },
    {
      id: "rule-003",
      kind: "area_exception",
      severity: "info",
      source: "policy",
      areaId: "AREA-A",
      enabled: false,
    },
  ];

  const blocked = evaluateSchedulingExceptions({
    employeeId: "001",
    date: "2026-07-11",
    codeId: "ICU",
    rules,
  });

  assert(blocked.status === "blocked", "Employee 001 should be blocked for ICU inside range.");
  assert(!blocked.canAssign, "Blocked exception should prevent assignment.");
  assert(blocked.blockingRules.length === 1, "Should include one blocking rule.");

  const clear = evaluateSchedulingExceptions({
    employeeId: "001",
    date: "2026-07-13",
    codeId: "ICU",
    rules,
  });

  assert(clear.status === "clear", "Employee 001 should be clear outside range.");
  assert(clear.canAssign, "Clear result should allow assignment.");

  const warning = evaluateSchedulingExceptions({
    employeeId: "002",
    date: "2026-07-11",
    codeId: "WARD",
    rules,
  });

  assert(warning.status === "warning", "Employee 002 should have warning.");
  assert(warning.canAssign, "Warning should not block assignment.");

  const summary = summarizeSchedulingExceptionReadiness(rules);

  assert(summary.totalRules === 3, "Should count all rules.");
  assert(summary.enabledRules === 2, "Should count enabled rules.");
  assert(summary.disabledRules === 1, "Should count disabled rules.");
  assert(summary.blockingRules === 1, "Should count blocking rules.");
  assert(summary.warningRules === 1, "Should count warning rules.");
  assert(summary.employeeSpecificRules === 2, "Should count employee-specific rules.");
}
