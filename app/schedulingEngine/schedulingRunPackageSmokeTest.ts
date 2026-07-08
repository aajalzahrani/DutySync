import { buildSchedulingPreviewRunPackage } from "./schedulingRunPackage";
import type { SchedulingDemandPlan } from "./schedulingDemandTypes";
import type { SchedulingDraftEmployeeProfile } from "./schedulingDraftTypes";

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Scheduling run package smoke test failed: ${message}`);
  }
}

function sourceHash() {
  return {
    demandHash: "demand-v1",
    profileHash: "profile-v1",
    availabilityHash: "availability-v1",
    exceptionHash: "exception-v1",
    periodOverrideHash: "period-v1",
  };
}

export function runSchedulingRunPackageSmokeTest() {
  const demandPlan: SchedulingDemandPlan = {
    id: "demand-run-001",
    label: "Run package smoke demand",
    startDate: "2026-07-21",
    endDate: "2026-07-21",
    requirements: [
      {
        id: "req-day-icu",
        date: "2026-07-21",
        shift: "day",
        homeGroup: "CC_SHIFTS",
        requiredCount: 2,
        minimumCount: 1,
        priority: "required",
        codeId: "ICU",
        areaId: "AREA-A",
        skillIds: ["vent"],
      },
      {
        id: "req-night-icu",
        date: "2026-07-21",
        shift: "night",
        homeGroup: "CC_SHIFTS",
        requiredCount: 1,
        minimumCount: 1,
        priority: "required",
        codeId: "ICU",
        areaId: "AREA-A",
        skillIds: ["vent"],
      },
    ],
  };

  const employees: SchedulingDraftEmployeeProfile[] = [
    { employeeId: "001", displayName: "Employee 001", homeGroup: "CC_SHIFTS", skillIds: ["vent"] },
    { employeeId: "002", displayName: "Employee 002", homeGroup: "CC_SHIFTS", skillIds: ["vent"] },
    { employeeId: "003", displayName: "Employee 003", homeGroup: "GC_SHIFTS", skillIds: ["ward"] },
  ];

  const readyPackage = buildSchedulingPreviewRunPackage({
    runId: "run-001",
    draftId: "draft-run-001",
    createdAt: "2026-07-08T13:00:00.000Z",
    owner: { ownerId: "owner-001", ownerName: "Owner" },
    demandPlan,
    employees,
    availabilityRange: {
      dates: [
        {
          date: "2026-07-21",
          employees: [
            { employeeId: "001", status: "available" },
            { employeeId: "002", status: "warning" },
            { employeeId: "003", status: "available" },
          ],
        },
      ],
    } as never,
    availabilityReadiness: {
      canProceedToDemand: true,
      blockedEmployees: 0,
    } as never,
    exceptionRules: [],
    exceptionReadiness: {
      readinessWarnings: [],
      blockingRules: 0,
    } as never,
    periodReadiness: {
      canProceedToDemand: true,
      warnings: [],
    } as never,
    sourceHash: sourceHash(),
    fillMode: "required",
    ownerApproved: false,
    rollbackVersionReady: true,
  });

  assert(readyPackage.summary.totalAssignments === 3, "Run package should auto-fill required coverage.");
  assert(readyPackage.preflight.status === "ready_for_manual_draft", "Preflight should be ready.");
  assert(readyPackage.review.coveredRequirements === 2, "Review should cover both requirements.");
  assert(readyPackage.conflicts.blockingConflicts === 0, "Run package should have no blocking conflicts.");
  assert(readyPackage.conflicts.warningConflicts === 1, "Warning candidate should be surfaced.");
  assert(readyPackage.workload.totalAssignedEmployees === 2, "Workload should summarize assigned employees.");
  assert(readyPackage.summary.canSaveDraft, "Preview package should be draft-save ready.");
  assert(!readyPackage.summary.canPublish, "Publish must remain disabled.");
  assert(readyPackage.status === "needs_attention", "Warnings should require owner attention.");

  const blockedPackage = buildSchedulingPreviewRunPackage({
    runId: "run-002",
    draftId: "draft-run-002",
    createdAt: "2026-07-08T13:05:00.000Z",
    owner: { ownerId: "owner-001" },
    demandPlan,
    employees,
    availabilityRange: {
      dates: [{ date: "2026-07-21", employees: [] }],
    } as never,
    availabilityReadiness: {
      canProceedToDemand: false,
      blockedEmployees: 3,
    } as never,
    exceptionRules: [],
    exceptionReadiness: {
      readinessWarnings: [],
      blockingRules: 0,
    } as never,
    periodReadiness: {
      canProceedToDemand: true,
      warnings: [],
    } as never,
    sourceHash: sourceHash(),
    fillMode: "required",
    ownerApproved: false,
    rollbackVersionReady: false,
  });

  assert(blockedPackage.status === "blocked", "Analyzer blockers should block the preview package.");
  assert(!blockedPackage.summary.canSaveDraft, "Blocked package should not be draft-save ready.");
  assert(blockedPackage.blockers.length > 0, "Blocked package should explain blockers.");
}
