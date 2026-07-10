import { buildSchedulingCapacityReport } from "./schedulingCapacityEngine";
import type { SchedulingEmployeeInput } from "./schedulingCoreTypes";
import { generateDeterministicSchedulingDraft } from "./schedulingDraftGenerator";
import { validateSchedulingDraft } from "./schedulingDraftValidator";
import { buildSchedulingFeasibilityReport } from "./schedulingFeasibilityReport";
import { buildLocalDateRange, buildPeriodShiftSlots, validateSchedulingPeriod } from "./schedulingPeriodUtils";

function assert(condition: unknown, message: string): void {
  if (!condition) throw new Error(`Scheduling production engine smoke test failed: ${message}`);
}

const employee = (id: string, codes: string[] = ["D1", "N1"]): SchedulingEmployeeInput => ({
  employeeId: id,
  employeeName: `Employee ${id}`,
  isActive: true,
  assignedTeam: "CC_SHIFTS",
  scheduleType: "12H",
  eligibleCodes: codes,
  excludedCodes: [],
  religionGroup: "Unknown",
  targetHours: null,
  maxConsecutiveOn: 4,
  minOffAfterNight: 1,
  warnings: id === "010044" ? ["Religion / Ramadan Category is Unknown."] : [],
});

export function runSchedulingProductionEngineSmokeTest(): void {
  assert(buildLocalDateRange("2026-07-10", "2026-07-12").length === 3, "local date range should be inclusive.");
  assert(buildPeriodShiftSlots({ startDate: "2026-07-10", endDate: "2026-07-10" }).length === 2, "period should produce Day/Night slots.");
  assert(validateSchedulingPeriod({ startDate: "2026-07-12", endDate: "2026-07-10" }).length > 0, "invalid period should be blocked.");

  const employees = [employee("010044"), employee("7838"), employee("7002", ["D2"])];
  const report = buildSchedulingCapacityReport({
    employees,
    demand: [
      { date: "2026-07-10", shift: "Day", area: "CC", code: "D1", requiredCount: 2 },
      { date: "2026-07-10", shift: "Night", area: "CC", code: "N1", requiredCount: 2 },
      { date: "2026-07-11", shift: "Day", area: "GC", code: "D9", requiredCount: 1 },
    ],
    availability: [{ employeeId: "7838", date: "2026-07-10", shift: "Night", reason: "Leave", source: "leave" }],
    exceptions: [{ employeeId: "010044", code: "D9", restrictionType: "block", reason: "Cannot cover D9" }],
  });

  assert(report.okSlots === 1, "one slot should be OK.");
  assert(report.shortSlots >= 1, "short slot should be detected.");
  assert(report.blockedSlots >= 1, "blocked slot should be detected.");
  assert(report.profileIssues.some((item) => item.includes("010044")), "profile issue should preserve leading-zero employee ID.");

  const feasibility = buildSchedulingFeasibilityReport(report);
  assert(!feasibility.canGenerateDraft, "blocked capacity report should block draft generation.");
  assert(feasibility.ownerSummary.join(" ").includes("coverage need"), "owner summary should be readable.");

  const draft = generateDeterministicSchedulingDraft(report);
  assert(draft.assignments.every((item) => item.employeeId !== "7838" || item.shift !== "Night"), "unavailable night employee must not be assigned.");
  assert(draft.assignments.some((item) => item.employeeId === "010044"), "leading-zero employee can be assigned.");
  assert(draft.unfilledSlots.length > 0, "impossible coverage should create unfilled slots.");

  const violations = validateSchedulingDraft({
    assignments: draft.assignments,
    unfilledSlots: draft.unfilledSlots,
    employees,
    availability: [{ employeeId: "7838", date: "2026-07-10", shift: "Night", reason: "Leave", source: "leave" }],
    exceptions: [],
  });
  assert(violations.some((item) => item.type === "missing_coverage"), "validator should catch missing coverage.");
}
