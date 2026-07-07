import {
  buildSchedulingMilestoneReport,
  formatSchedulingMilestoneReport,
  getSchedulingRemainingWorkEstimate,
} from "./milestoneReport";
import {
  buildSchedulingOwnerReviewPacket,
  formatSchedulingOwnerReviewPacket,
} from "./ownerReviewPacket";
import {
  getSchedulingPhaseFreezeChecklist,
  shouldPauseBeforeNextSchedulingPhase,
} from "./phaseFreezeChecklist";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Milestone report smoke test failed: ${message}`);
  }
}

export function runMilestoneReportSmokeTest(): void {
  const report = buildSchedulingMilestoneReport();

  assert(report.safeStatus, "Milestone report should remain safe.");
  assert(!report.buildRequired, "Build should not be required yet.");
  assert(!report.updateRequired, "Update should not be required yet.");
  assert(!report.firebaseDeployRequired, "Firebase deploy should not be required yet.");
  assert(report.collections.profiles === "schedulingV1_profiles", "Profiles collection must remain schedulingV1_profiles.");

  const formatted = formatSchedulingMilestoneReport(report);
  assert(formatted.includes("Scheduling Engine Milestone Report"), "Formatted report should include title.");

  const remaining = getSchedulingRemainingWorkEstimate();
  assert(remaining.beforeFirebaseWrite.some((item) => item.includes("schedulingV1_profiles")), "Remaining work should restrict writes to schedulingV1_profiles.");

  const packet = buildSchedulingOwnerReviewPacket();
  assert(packet.safeToContinue, "Owner packet should say safe to continue.");
  assert(packet.doNotDoYet.some((item) => item.includes("schedulingV1_employees")), "Owner packet should block schedulingV1_employees.");

  const packetText = formatSchedulingOwnerReviewPacket(packet);
  assert(packetText.includes("Decisions needed"), "Owner packet text should include decisions.");

  const freeze = getSchedulingPhaseFreezeChecklist();
  assert(freeze.freezeNowRecommended, "Freeze checklist should recommend pause/owner decision.");
  assert(shouldPauseBeforeNextSchedulingPhase(), "Should pause before next visibility/data phase.");
}
