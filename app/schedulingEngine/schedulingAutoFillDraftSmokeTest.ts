import { autoFillSchedulingDraft } from "./schedulingAutoFillDraft";
import { detectSchedulingDraftConflicts } from "./schedulingDraftConflictDetector";
import { summarizeSchedulingDraftReview } from "./schedulingDraftReview";
import { summarizeSchedulingDraftWorkload } from "./schedulingDraftWorkloadSummary";
import type { SchedulingDemandPlan } from "./schedulingDemandTypes";
import type { SchedulingDraftPreflightResult } from "./schedulingDraftTypes";

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Scheduling auto-fill draft smoke test failed: ${message}`);
  }
}

export function runSchedulingAutoFillDraftSmokeTest() {
  const demandPlan: SchedulingDemandPlan = {
    id: "demand-plan-001",
    label: "Smoke demand",
    startDate: "2026-07-10",
    endDate: "2026-07-10",
    requirements: [
      {
        id: "req-day-cc",
        date: "2026-07-10",
        shift: "day",
        homeGroup: "CC_SHIFTS",
        requiredCount: 2,
        minimumCount: 1,
        priority: "required",
        codeId: "ICU",
      },
      {
        id: "req-night-gc",
        date: "2026-07-10",
        shift: "night",
        homeGroup: "GC_SHIFTS",
        requiredCount: 1,
        minimumCount: 1,
        priority: "required",
        codeId: "WARD",
      },
    ],
  };

  const preflight: SchedulingDraftPreflightResult = {
    status: "ready_for_manual_draft",
    totalSlots: 2,
    readySlots: 2,
    shortSlots: 0,
    blockedSlots: 0,
    warnings: [],
    blockers: [],
    slots: [
      {
        requirement: demandPlan.requirements[0],
        candidates: [
          {
            employeeId: "001",
            displayName: "Employee 001",
            status: "eligible",
            reasons: [],
            matchedHomeGroup: true,
            matchedSkills: true,
          },
          {
            employeeId: "002",
            displayName: "Employee 002",
            status: "warning",
            reasons: ["Availability warning."],
            matchedHomeGroup: true,
            matchedSkills: true,
          },
        ],
        eligibleCandidates: [
          {
            employeeId: "001",
            displayName: "Employee 001",
            status: "eligible",
            reasons: [],
            matchedHomeGroup: true,
            matchedSkills: true,
          },
        ],
        warningCandidates: [
          {
            employeeId: "002",
            displayName: "Employee 002",
            status: "warning",
            reasons: ["Availability warning."],
            matchedHomeGroup: true,
            matchedSkills: true,
          },
        ],
        blockedCandidates: [],
        status: "covered_by_candidates",
      },
      {
        requirement: demandPlan.requirements[1],
        candidates: [
          {
            employeeId: "001",
            displayName: "Employee 001",
            status: "eligible",
            reasons: [],
            matchedHomeGroup: true,
            matchedSkills: true,
          },
        ],
        eligibleCandidates: [
          {
            employeeId: "001",
            displayName: "Employee 001",
            status: "eligible",
            reasons: [],
            matchedHomeGroup: true,
            matchedSkills: true,
          },
        ],
        warningCandidates: [],
        blockedCandidates: [],
        status: "covered_by_candidates",
      },
    ],
  };

  const autoFill = autoFillSchedulingDraft({
    draftId: "draft-001",
    demandPlan,
    preflight,
    createdAt: "2026-07-08T10:00:00.000Z",
    createdBy: "owner",
    fillMode: "required",
  });

  assert(autoFill.assignedCount === 3, "Auto-fill should assign required coverage across requirements.");
  assert(autoFill.warningCount === 1, "Auto-fill should track warning assignments.");
  assert(autoFill.status === "partial", "Warning assignments should make auto-fill partial.");

  const review = summarizeSchedulingDraftReview(autoFill.draft, demandPlan, preflight);
  assert(review.totalAssignments === 3, "Draft review should count assignments.");
  assert(review.coveredRequirements === 2, "Draft review should mark both requirements covered.");
  assert(review.warningAssignments === 1, "Draft review should count warning assignments.");

  const conflicts = detectSchedulingDraftConflicts(autoFill.draft, demandPlan, preflight);
  assert(conflicts.blockingConflicts === 0, "Auto-fill should avoid blocking conflicts.");
  assert(conflicts.warningConflicts === 1, "Warning candidate should appear in conflict report as warning.");
  assert(conflicts.canProceedToReview, "Warnings should still allow review.");

  const workload = summarizeSchedulingDraftWorkload(autoFill.draft, demandPlan);
  assert(workload.totalAssignedEmployees === 2, "Workload should include assigned employees.");
  assert(workload.maxAssignments === 2, "Employee 001 should have two assignments on different shifts.");
  assert(workload.imbalance === 1, "Workload imbalance should be measured.");
}
