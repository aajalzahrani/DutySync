import { evaluateAvailabilityForRange } from "./availabilityRangeEvaluator";
import { summarizeAvailabilityRangeReadiness } from "./availabilityRangeReadiness";
import { summarizeSchedulingExceptionReadiness } from "./schedulingExceptionReadiness";
import { evaluateSchedulingPeriodOverrides } from "./schedulingPeriodOverrideEvaluator";
import { summarizeSchedulingPeriodOverrideReadiness } from "./schedulingPeriodOverrideReadiness";
import { analyzeSchedulingFeasibility } from "./schedulingFeasibilityAnalyzer";
import { buildSchedulingDraftPreflight } from "./schedulingDraftPreflight";
import { applySchedulingManualAssignment, createSchedulingDraftSchedule } from "./schedulingManualDraftBuilder";
import { summarizeSchedulingDraftReview } from "./schedulingDraftReview";
import type { EmployeeAvailabilityProfile } from "./availabilityBookingTypes";
import type { SchedulingDemandPlan } from "./schedulingDemandTypes";
import type { SchedulingDraftEmployeeProfile } from "./schedulingDraftTypes";

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Scheduling manual draft smoke test failed: ${message}`);
  }
}

export function runSchedulingManualDraftSmokeTest() {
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
    label: "Manual draft smoke demand",
    startDate: "2026-07-20",
    endDate: "2026-07-20",
    requirements: [
      {
        id: "req-001",
        date: "2026-07-20",
        shift: "day",
        homeGroup: "CC_SHIFTS",
        requiredCount: 2,
        minimumCount: 2,
        preferredCount: 2,
        codeId: "ICU",
        areaId: "AREA-A",
        skillIds: ["vent"],
        priority: "required",
      },
      {
        id: "req-002",
        date: "2026-07-20",
        shift: "day",
        homeGroup: "CC_SHIFTS",
        requiredCount: 1,
        minimumCount: 1,
        preferredCount: 1,
        codeId: "ICU",
        areaId: "AREA-B",
        skillIds: ["vent"],
        priority: "required",
      },
    ],
  };

  const availabilityRange = evaluateAvailabilityForRange({
    profiles: availabilityProfiles,
    startDate: demandPlan.startDate,
    endDate: demandPlan.endDate,
  });

  const periodEvaluation = evaluateSchedulingPeriodOverrides({
    date: demandPlan.startDate,
    rules: [],
    employees: employees.map((employee) => ({ employeeId: employee.employeeId, religion: "Muslim" })),
  });

  const analyzer = analyzeSchedulingFeasibility({
    demandPlan,
    availabilityReadiness: summarizeAvailabilityRangeReadiness(availabilityRange),
    exceptionReadiness: summarizeSchedulingExceptionReadiness([]),
    periodReadiness: summarizeSchedulingPeriodOverrideReadiness([], periodEvaluation),
  });

  const preflight = buildSchedulingDraftPreflight({
    analyzer,
    demandPlan,
    employees,
    availabilityRange,
    exceptionRules: [],
  });

  assert(preflight.status === "ready_for_manual_draft", "Preflight should be ready.");

  let draft = createSchedulingDraftSchedule({
    id: "draft-001",
    demandPlanId: demandPlan.id,
    createdAt: "2026-07-20T08:00:00.000Z",
    createdBy: "owner-001",
  });

  const first = applySchedulingManualAssignment({
    draft,
    demandPlan,
    preflight,
    requirementId: "req-001",
    employeeId: "001",
    assignedBy: "owner-001",
    assignedAt: "2026-07-20T08:01:00.000Z",
  });

  assert(first.status === "assigned", "Clean candidate should be assigned.");
  draft = first.draft;

  const warning = applySchedulingManualAssignment({
    draft,
    demandPlan,
    preflight,
    requirementId: "req-001",
    employeeId: "002",
    assignedBy: "owner-001",
    assignedAt: "2026-07-20T08:02:00.000Z",
  });

  assert(warning.status === "assigned", "Warning candidate should be assignable.");
  assert(warning.warnings.length === 1, "Warning assignment should preserve warnings.");
  draft = warning.draft;

  const blockedHomeGroup = applySchedulingManualAssignment({
    draft,
    demandPlan,
    preflight,
    requirementId: "req-001",
    employeeId: "003",
    assignedBy: "owner-001",
    assignedAt: "2026-07-20T08:03:00.000Z",
  });

  assert(blockedHomeGroup.status === "blocked", "Blocked candidate should not be assigned.");

  const doubleBooked = applySchedulingManualAssignment({
    draft,
    demandPlan,
    preflight,
    requirementId: "req-002",
    employeeId: "001",
    assignedBy: "owner-001",
    assignedAt: "2026-07-20T08:04:00.000Z",
  });

  assert(doubleBooked.status === "blocked", "Employee should not be double-booked on same date and shift.");

  const review = summarizeSchedulingDraftReview(draft, demandPlan, preflight);

  assert(review.totalAssignments === 2, "Draft should keep two accepted assignments.");
  assert(review.coveredRequirements === 1, "First requirement should be covered.");
  assert(review.belowMinimumRequirements === 1, "Second requirement should still be below minimum.");
  assert(review.warningAssignments === 1, "Review should count warning assignments.");
  assert(review.status === "blocked", "Draft review should block when any requirement is below minimum.");
}
