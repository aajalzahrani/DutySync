export interface SchedulingReleaseImpactAssessment {
  userVisibleChange: boolean;
  requiresEasUpdate: boolean;
  requiresStoreBuild: boolean;
  requiresFirebaseDeploy: boolean;
  requiresFirestoreRulesChange: boolean;
  currentUserImpact: string;
  safeShipReason: string;
}

export function getSchedulingReleaseImpactAssessment(): SchedulingReleaseImpactAssessment {
  return {
    userVisibleChange: false,
    requiresEasUpdate: false,
    requiresStoreBuild: false,
    requiresFirebaseDeploy: false,
    requiresFirestoreRulesChange: false,
    currentUserImpact: "None. Scheduling code remains hidden, disabled, and not wired to navigation.",
    safeShipReason: "No active Firebase integration, no writes, no navigation exposure, and feature flags remain false.",
  };
}

export function formatSchedulingReleaseImpactAssessment(
  assessment: SchedulingReleaseImpactAssessment = getSchedulingReleaseImpactAssessment(),
): string {
  return [
    `User-visible change: ${assessment.userVisibleChange ? "yes" : "no"}`,
    `EAS update required: ${assessment.requiresEasUpdate ? "yes" : "no"}`,
    `Store build required: ${assessment.requiresStoreBuild ? "yes" : "no"}`,
    `Firebase deploy required: ${assessment.requiresFirebaseDeploy ? "yes" : "no"}`,
    `Firestore rules change required: ${assessment.requiresFirestoreRulesChange ? "yes" : "no"}`,
    `Current user impact: ${assessment.currentUserImpact}`,
    `Safe ship reason: ${assessment.safeShipReason}`,
  ].join("\n");
}
