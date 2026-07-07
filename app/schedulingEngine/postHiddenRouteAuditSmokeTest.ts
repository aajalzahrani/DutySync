import {
  buildSchedulingPostHiddenRouteAudit,
  formatSchedulingPostHiddenRouteAudit,
} from "./postHiddenRouteAudit";
import {
  canAddSchedulingHiddenEntryPoint,
  formatSchedulingHiddenEntryPointPlan,
  SCHEDULING_HIDDEN_ENTRY_POINT_PLAN,
} from "./hiddenEntryPointPlan";
import {
  buildSchedulingOwnerPreviewChecklist,
  formatSchedulingOwnerPreviewChecklist,
} from "./ownerPreviewChecklist";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Post hidden route audit smoke test failed: ${message}`);
  }
}

export function runPostHiddenRouteAuditSmokeTest(): void {
  const audit = buildSchedulingPostHiddenRouteAudit();

  assert(audit.routeRegisteredExpected, "Hidden route should now be expected.");
  assert(!audit.menuEntryExpected, "Menu entry should not be expected.");
  assert(!audit.featureEnabled, "Scheduling feature flag should remain false.");
  assert(!audit.firebaseExpected, "Firebase should remain inactive.");
  assert(!audit.writesExpected, "Writes should remain inactive.");
  assert(!audit.userVisibleExpected, "No user-visible change should be expected.");
  assert(audit.safeStatus, "Post route audit should remain safe.");

  const auditText = formatSchedulingPostHiddenRouteAudit(audit);
  assert(auditText.includes("Safe status: yes"), "Formatted audit should show safe status.");

  assert(
    SCHEDULING_HIDDEN_ENTRY_POINT_PLAN.status === "blocked_until_owner_approval",
    "Entry point should remain blocked until owner approval.",
  );
  assert(!canAddSchedulingHiddenEntryPoint(false), "Owner approval should be required.");
  assert(!canAddSchedulingHiddenEntryPoint(true), "Plan should still require explicit approved status.");

  const planText = formatSchedulingHiddenEntryPointPlan();
  assert(planText.includes("Public entry allowed: no"), "Plan should block public entry.");

  const checklist = buildSchedulingOwnerPreviewChecklist();
  assert(!checklist.readyForOwnerPreview, "Owner preview should not be ready before entry point.");
  assert(checklist.mustNotDo.some((item) => item.includes("Firebase writes")), "Checklist should block Firebase writes.");

  const checklistText = formatSchedulingOwnerPreviewChecklist(checklist);
  assert(checklistText.includes("Scheduling Hidden Preview Checklist"), "Checklist text should include title.");
}
