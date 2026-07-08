import { evaluateAvailabilityForRange } from "./availabilityRangeEvaluator";
import { summarizeAvailabilityRangeReadiness } from "./availabilityRangeReadiness";
import type { EmployeeAvailabilityProfile } from "./availabilityBookingTypes";
import { analyzeSchedulingFeasibility } from "./schedulingFeasibilityAnalyzer";
import type { SchedulingExceptionRule } from "./schedulingExceptions";
import { summarizeSchedulingExceptionReadiness } from "./schedulingExceptionReadiness";
import { expandSchedulingDemandTemplate, type SchedulingDemandTemplate } from "./schedulingDemandTemplates";
import type { SchedulingDemandPlan } from "./schedulingDemandTypes";
import type {
  SchedulingPeriodEmployeeProfile,
  SchedulingPeriodOverrideRule,
} from "./schedulingPeriodOverrides";
import { evaluateSchedulingPeriodOverrides } from "./schedulingPeriodOverrideEvaluator";
import { summarizeSchedulingPeriodOverrideReadiness } from "./schedulingPeriodOverrideReadiness";

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Scheduling analyzer smoke test failed: ${message}`);
  }
}

export function runSchedulingAnalyzerSmokeTest() {
  const template: SchedulingDemandTemplate = {
    id: "weekday-core",
    kind: "weekday",
    label: "Weekday Core",
    slots: [
      {
        shift: "day",
        homeGroup: "CC_SHIFTS",
        requiredCount: 2,
        minimumCount: 1,
        codeId: "ICU",
        areaId: "AREA-A",
      },
    ],
  };

  const demandPlan: SchedulingDemandPlan = {
    id: "demand-smoke",
    label: "Demand Smoke",
    startDate: "2026-07-12",
    endDate: "2026-07-13",
    requirements: expandSchedulingDemandTemplate({
      template,
      startDate: "2026-07-12",
      endDate: "2026-07-13",
    }),
  };

  const availabilityProfiles: EmployeeAvailabilityProfile[] = [
    { employeeId: "001", blocks: [] },
    { employeeId: "002", blocks: [] },
    { employeeId: "003", blocks: [] },
  ];

  const availabilityRange = evaluateAvailabilityForRange({
    profiles: availabilityProfiles,
    startDate: "2026-07-12",
    endDate: "2026-07-13",
  });
  const availabilityReadiness = summarizeAvailabilityRangeReadiness(availabilityRange);

  const exceptionRules: SchedulingExceptionRule[] = [
    {
      id: "exception-info",
      kind: "employee_exception",
      severity: "info",
      source: "manual_review",
      employeeId: "003",
      enabled: true,
    },
  ];
  const exceptionReadiness = summarizeSchedulingExceptionReadiness(exceptionRules);

  const periodRules: SchedulingPeriodOverrideRule[] = [];
  const periodEmployees: SchedulingPeriodEmployeeProfile[] = [
    { employeeId: "001", religion: "Muslim" },
    { employeeId: "002", religion: "Non-Muslim" },
    { employeeId: "003", religion: "Unknown" },
  ];
  const periodEvaluation = evaluateSchedulingPeriodOverrides({
    date: "2026-07-12",
    rules: periodRules,
    employees: periodEmployees,
  });
  const periodReadiness = summarizeSchedulingPeriodOverrideReadiness(periodRules, periodEvaluation);

  const clearResult = analyzeSchedulingFeasibility({
    demandPlan,
    availabilityReadiness,
    exceptionReadiness,
    periodReadiness,
  });

  assert(clearResult.canGenerateDraft, "Clear inputs should allow draft generation.");
  assert(clearResult.demandSummary.totalRequiredCount === 4, "Demand summary should count required coverage across the expanded date range.");
  assert(clearResult.demandValidation.canProceedToAnalyzer, "Valid demand should proceed to analyzer.");

  const blockedAvailability = {
    ...availabilityReadiness,
    blockedEmployees: 3,
    readinessPercent: 0,
    canProceedToDemand: false,
  };

  const blockedResult = analyzeSchedulingFeasibility({
    demandPlan,
    availabilityReadiness: blockedAvailability,
    exceptionReadiness,
    periodReadiness,
  });

  assert(!blockedResult.canGenerateDraft, "Blocked availability should prevent draft generation.");
  assert(
    blockedResult.blockingIssues.some((item) => item.source === "availability"),
    "Blocked result should include an availability blocking issue.",
  );

  const invalidDemandPlan: SchedulingDemandPlan = {
    ...demandPlan,
    requirements: [
      {
        id: "bad-demand",
        date: "2026-07-12",
        shift: "day",
        homeGroup: "",
        requiredCount: 1,
        minimumCount: 2,
        priority: "required",
      },
    ],
  };

  const invalidDemandResult = analyzeSchedulingFeasibility({
    demandPlan: invalidDemandPlan,
    availabilityReadiness,
    exceptionReadiness,
    periodReadiness,
  });

  assert(!invalidDemandResult.canGenerateDraft, "Invalid demand should block draft generation.");
  assert(
    invalidDemandResult.blockingIssues.some((item) => item.source === "demand"),
    "Invalid demand should create demand blocking issues.",
  );
}

