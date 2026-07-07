import {
  buildSchedulingFoundationInventory,
  summarizeSchedulingFoundationInventory,
} from "./schedulingFoundationInventory";
import { buildSchedulingFoundationCloseoutPreviewModel } from "./schedulingFoundationCloseoutPreviewModel";
import { buildSchedulingNextPhaseRoadmap } from "./schedulingNextPhaseRoadmap";
import { buildSchedulingReleaseBlockerReport } from "./schedulingReleaseBlockerReport";
import { buildSchedulingSafetyInvariantChecklist } from "./schedulingSafetyInvariantChecklist";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling foundation closeout smoke test failed: ${message}`);
  }
}

export function runSchedulingFoundationCloseoutSmokeTest(): void {
  const inventory = buildSchedulingFoundationInventory();
  const inventorySummary = summarizeSchedulingFoundationInventory(inventory);

  assert(inventory.localOnly, "Inventory should be local-only.");
  assert(!inventory.productionSchedulingEnabled, "Production scheduling should remain disabled.");
  assert(!inventory.firebaseSchedulingEnabled, "Firebase scheduling should remain disabled.");
  assert(!inventory.assignmentEnabled, "Assignments should remain disabled.");
  assert(!inventory.autoSchedulingEnabled, "Auto scheduling should remain disabled.");
  assert(inventorySummary.total >= 10, "Inventory should include foundation areas.");

  const invariants = buildSchedulingSafetyInvariantChecklist();
  assert(invariants.localOnly, "Safety invariant checklist should be local-only.");
  assert(invariants.allSafe, "Safety invariants should be safe or blocked by design.");

  const blockers = buildSchedulingReleaseBlockerReport();
  assert(blockers.localOnly, "Release blocker report should be local-only.");
  assert(!blockers.releaseAllowed, "Release should not be allowed.");
  assert(blockers.blockerCount > 0, "Release blockers should exist.");

  const roadmap = buildSchedulingNextPhaseRoadmap();
  assert(roadmap.localOnly, "Roadmap should be local-only.");
  assert(roadmap.steps[0].mustHaveCodexReview, "Next step should require Codex review.");

  const closeout = buildSchedulingFoundationCloseoutPreviewModel();
  assert(closeout.localOnly, "Closeout preview should be local-only.");
  assert(closeout.foundationPercent >= 75, "Foundation should be mostly complete.");
  assert(closeout.productionSchedulingPercent === 0, "Production scheduling should be 0%.");
  assert(closeout.firebaseSchedulingPercent === 0, "Firebase scheduling should be 0%.");
  assert(closeout.autoSchedulingPercent === 0, "Auto scheduling should be 0%.");
  assert(!closeout.releaseAllowed, "Closeout should not allow release.");
}
