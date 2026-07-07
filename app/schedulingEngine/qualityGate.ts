import { SCHEDULING_FEATURES } from "./features";
import { buildSchedulingMilestoneReport } from "./milestoneReport";
import { getSchedulingPhaseFreezeChecklist } from "./phaseFreezeChecklist";
import { SCHEDULING_FIREBASE_READ_ONLY_PLAN } from "./firebaseReadOnlyPlan";
import { SCHEDULING_READ_ONLY_INTEGRATION_STEPS } from "./readOnlyIntegrationPlan";

export type SchedulingQualityGateVerdict =
  | "pass_hidden_safe"
  | "pass_requires_review"
  | "blocked";

export interface SchedulingQualityGateResult {
  verdict: SchedulingQualityGateVerdict;
  canProceedToHiddenRoute: boolean;
  canProceedToFirebaseReadOnly: boolean;
  canProceedToFirebaseWrites: boolean;
  canProceedToScheduler: boolean;
  reasons: string[];
  requiredCommands: string[];
}

export function evaluateSchedulingQualityGate(): SchedulingQualityGateResult {
  const milestone = buildSchedulingMilestoneReport();
  const freeze = getSchedulingPhaseFreezeChecklist();
  const readOnlyBlocked = SCHEDULING_READ_ONLY_INTEGRATION_STEPS.some((step) =>
    step.id === "firebase-implementation" && step.status === "blocked"
  );

  const featureFlagsOff = Object.values(SCHEDULING_FEATURES).every((enabled) => enabled === false);
  const reasons: string[] = [];

  if (!featureFlagsOff) {
    reasons.push("One or more scheduling feature flags are enabled.");
  }

  if (!milestone.safeStatus) {
    reasons.push("Milestone report is not safe.");
  }

  if (freeze.freezeNowRecommended) {
    reasons.push("Phase freeze recommends owner decision before visibility or real data.");
  }

  if (SCHEDULING_FIREBASE_READ_ONLY_PLAN.status === "blocked_until_owner_approval") {
    reasons.push("Firebase read-only implementation requires owner approval.");
  }

  return {
    verdict: featureFlagsOff && milestone.safeStatus ? "pass_requires_review" : "blocked",
    canProceedToHiddenRoute: featureFlagsOff && milestone.safeStatus,
    canProceedToFirebaseReadOnly: !readOnlyBlocked && SCHEDULING_FIREBASE_READ_ONLY_PLAN.status === "ready_for_implementation",
    canProceedToFirebaseWrites: false,
    canProceedToScheduler: false,
    reasons,
    requiredCommands: [
      "git status --short",
      "npx tsc --noEmit",
      "git diff -- app/schedulingEngine app/SchedulingProfileReviewScreen.tsx app/SchedulingProfileReviewPreviewScreen.tsx",
    ],
  };
}

export function formatSchedulingQualityGateResult(result: SchedulingQualityGateResult = evaluateSchedulingQualityGate()): string {
  return [
    `Verdict: ${result.verdict}`,
    `Hidden route: ${result.canProceedToHiddenRoute ? "allowed after review" : "blocked"}`,
    `Firebase read-only: ${result.canProceedToFirebaseReadOnly ? "allowed" : "blocked"}`,
    `Firebase writes: ${result.canProceedToFirebaseWrites ? "allowed" : "blocked"}`,
    `Scheduler: ${result.canProceedToScheduler ? "allowed" : "blocked"}`,
    `Reasons: ${result.reasons.length > 0 ? result.reasons.join("; ") : "-"}`,
    `Required commands: ${result.requiredCommands.join(" | ")}`,
  ].join("\n");
}
