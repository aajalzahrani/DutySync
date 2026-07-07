import {
  formatSchedulingSafetyAuditManifest,
  getSchedulingSafetyAuditRuleById,
  SCHEDULING_SAFETY_AUDIT_RULES,
} from "./safetyAuditManifest";
import {
  canApplyHiddenRouteWiringAfterReview,
  formatHiddenRouteWiringPlan,
  SCHEDULING_HIDDEN_ROUTE_WIRING_PLAN,
} from "./hiddenRouteWiringPlan";
import {
  formatSchedulingReleaseImpactAssessment,
  getSchedulingReleaseImpactAssessment,
} from "./releaseImpactAssessment";
import { buildSchedulingPhaseHandoffSummary } from "./phaseHandoffSummary";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Safety audit manifest smoke test failed: ${message}`);
  }
}

export function runSafetyAuditManifestSmokeTest(): void {
  assert(SCHEDULING_SAFETY_AUDIT_RULES.length >= 5, "Safety audit manifest should include core rules.");

  const firebaseRule = getSchedulingSafetyAuditRuleById("no-firebase-imports");
  assert(Boolean(firebaseRule), "Safety audit manifest should include Firebase rule.");
  assert(
    firebaseRule?.blockedPatterns.some((pattern) => pattern.includes("firebase")) ?? false,
    "Firebase rule should block Firebase patterns.",
  );

  const manifestText = formatSchedulingSafetyAuditManifest();
  assert(manifestText.includes("schedulingV1_employees"), "Manifest should mention blocked schedulingV1_employees.");

  assert(SCHEDULING_HIDDEN_ROUTE_WIRING_PLAN.status === "planned_not_applied", "Route plan should not be applied.");
  assert(!canApplyHiddenRouteWiringAfterReview(false, true), "Route wiring should require owner approval.");
  assert(!canApplyHiddenRouteWiringAfterReview(true, false), "Route wiring should require Codex pass.");
  assert(canApplyHiddenRouteWiringAfterReview(true, true), "Route wiring should be allowed only after both approvals.");

  const routePlan = formatHiddenRouteWiringPlan();
  assert(routePlan.includes("Feature flags default values"), "Route plan should protect feature flags.");

  const impact = getSchedulingReleaseImpactAssessment();
  assert(!impact.userVisibleChange, "Current package should have no user-visible change.");
  assert(!impact.requiresFirebaseDeploy, "Current package should not require Firebase deploy.");
  assert(!impact.requiresEasUpdate, "Current package should not require EAS update.");

  const impactText = formatSchedulingReleaseImpactAssessment(impact);
  assert(impactText.includes("User-visible change: no"), "Impact text should say no user-visible change.");

  const handoff = buildSchedulingPhaseHandoffSummary();
  assert(handoff.readyForCodexReview, "Handoff should be ready for Codex review.");
  assert(handoff.text.includes("Scheduling Engine Phase Handoff"), "Handoff should include title.");
}
