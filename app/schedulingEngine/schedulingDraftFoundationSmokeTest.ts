import { evaluateAvailabilityForRange } from "./availabilityRangeEvaluator";
import { analyzeSchedulingFeasibility } from "./schedulingFeasibilityAnalyzer";
import { buildSchedulingDraftPreflight } from "./schedulingDraftPreflight";
import { summarizeAvailabilityRangeReadiness } from "./availabilityRangeReadiness";
import { summarizeSchedulingExceptionReadiness } from "./schedulingExceptionReadiness";
import { summarizeSchedulingPeriodOverrideReadiness } from "./schedulingPeriodOverrideReadiness";
import { evaluateSchedulingPeriodOverrides } from "./schedulingPeriodOverrideEvaluator";
import type { EmployeeAvailabilityProfile } from "./availabilityBookingTypes";
import type { SchedulingDemandPlan } from "./schedulingDemandTypes";
import type { SchedulingExceptionRule } from "./schedulingExceptions";
import type { SchedulingDraftEmployeeProfile } from "./schedulingDraftTypes";

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Scheduling draft foundation smoke test failed: ${message}`);
  }
}

export function runSchedulingDraftFoundationSmokeTest() {
  const employees: SchedulingDraftEmployeeProfile[] = [
    { employeeId: "001", displayName: "One", homeGroup: "CC_SHIFTS", skillIds: ["vent"] },
    { employeeId: "002", displayName: "Two", homeGroup: "CC_SHIFTS", skillIds: ["vent"] },
    { employeeId: "003", displayName: "Three", homeGroup: "GC_SHIFTS", skillIds: ["ward"] },
  ];

  const availabilityProfiles: EmployeeAvailabilityProfile[] = [
    { employeeId: "001", blocks: [] },
    {
      employeeId: "002",
      blocks: [
        {
          employeeId: "002",
          range: { startDate: "2026-07-20", endDate: "2026-07-20" },
          reason: "training",
          source: "booking",
          severity: "warning",
        },
      ],
    },
    { employeeId: "003", blocks: [] },
  ];

  const demandPlan: SchedulingDemandPlan = {
    id: "demand-001",
    label: "Draft smoke demand",
    startDate: "2026-07-20",
    endDate: "2026-07-20",
    requirements: [
      {
        id: "req-001",
        date: "2026-07-20",
        shift: "day",
        homeGroup: "CC_SHIFTS",
        requiredCount: 1,
        minimumCount: 1,
        preferredCount: 2,
        codeId: "ICU",
        areaId: "AREA-A",
        skillIds: ["vent"],
        priority: "required",
      },
    ],
  };

  const exceptionRules: SchedulingExceptionRule[] = [];
  const availabilityRange = evaluateAvailabilityForRange({
    profiles: availabilityProfiles,
    startDate: demandPlan.startDate,
    endDate: demandPlan.endDate,
  });

  const periodEvaluation = evaluateSchedulingPeriodOverrides({
    date: "2026-07-20",
    rules: [],
    employees: employees.map((employee) => ({ employeeId: employee.employeeId, religion: "Muslim" })),
  });

  const analyzer = analyzeSchedulingFeasibility({
    demandPlan,
    availabilityReadiness: summarizeAvailabilityRangeReadiness(availabilityRange),
    exceptionReadiness: summarizeSchedulingExceptionReadiness(exceptionRules),
    periodReadiness: summarizeSchedulingPeriodOverrideReadiness([], periodEvaluation),
  });

  assert(analyzer.canGenerateDraft, "Analyzer should allow draft for clear inputs.");

  const preflight = buildSchedulingDraftPreflight({
    analyzer,
    demandPlan,
    employees,
    availabilityRange,
    exceptionRules,
  });

  assert(preflight.status === "ready_for_manual_draft", "Preflight should be ready for manual draft.");
  assert(preflight.totalSlots === 1, "Should build one draft slot.");
  assert(preflight.readySlots === 1, "Slot should be ready.");
  assert(preflight.slots[0].eligibleCandidates.length === 1, "Should have one clean eligible candidate.");
  assert(preflight.slots[0].warningCandidates.length === 1, "Should keep warning candidate usable.");
  assert(preflight.slots[0].blockedCandidates.length === 1, "Wrong home group should be blocked.");

  const blockedDemandPlan: SchedulingDemandPlan = {
    ...demandPlan,
    requirements: [
      {
        ...demandPlan.requirements[0],
        id: "req-002",
        minimumCount: 3,
        requiredCount: 3,
      },
    ],
  };

  const blockedAnalyzer = analyzeSchedulingFeasibility({
    demandPlan: blockedDemandPlan,
    availabilityReadiness: summarizeAvailabilityRangeReadiness(availabilityRange),
    exceptionReadiness: summarizeSchedulingExceptionReadiness(exceptionRules),
    periodReadiness: summarizeSchedulingPeriodOverrideReadiness([], periodEvaluation),
  });

  const blockedPreflight = buildSchedulingDraftPreflight({
    analyzer: blockedAnalyzer,
    demandPlan: blockedDemandPlan,
    employees,
    availabilityRange,
    exceptionRules,
  });

  assert(blockedPreflight.status === "blocked", "Preflight should block when candidates are short.");
  assert(blockedPreflight.shortSlots === 1, "Should count the short slot.");
}
