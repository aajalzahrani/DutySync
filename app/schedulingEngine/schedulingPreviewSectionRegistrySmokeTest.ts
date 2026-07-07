import {
  buildSchedulingPreviewSectionRegistry,
  summarizeSchedulingPreviewSectionRegistry,
} from "../schedulingPreviewSections/schedulingPreviewSectionRegistry";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling preview section registry smoke test failed: ${message}`);
  }
}

export function runSchedulingPreviewSectionRegistrySmokeTest(): void {
  const registry = buildSchedulingPreviewSectionRegistry();

  assert(registry.localOnly, "Registry should be local-only.");
  assert(registry.cleanupOnly, "Registry should be cleanup-only.");
  assert(registry.items.length === 3, "Registry should include the three late phase sections.");

  const ids = registry.items.map((item) => item.id);
  assert(new Set(ids).size === ids.length, "Registry item IDs should be unique.");

  registry.items.forEach((item) => {
    assert(!item.behaviorChangeAllowed, `${item.id} should not allow behavior changes.`);
    assert(!item.firebaseAllowed, `${item.id} should not allow Firebase.`);
    assert(!item.assignmentsAllowed, `${item.id} should not allow assignments.`);
    assert(!item.workspaceMutationAllowed, `${item.id} should not allow workspace mutation.`);
    assert(!item.publishAllowed, `${item.id} should not allow publish execution.`);
    assert(!item.schedulerExecutionAllowed, `${item.id} should not allow scheduler execution.`);
  });

  const summary = summarizeSchedulingPreviewSectionRegistry();

  assert(summary.cleanupOnly, "Summary should be cleanup-only.");
  assert(summary.total === registry.items.length, "Summary total should match registry.");
  assert(summary.allSectionsSafe, "All registry sections should be safe.");
  assert(
    summary.sectionNames.includes("PublishSafetyDryRunSection") &&
      summary.sectionNames.includes("AutoSchedulerDryRunReadinessSection") &&
      summary.sectionNames.includes("SchedulingPhaseGovernanceCloseoutSection"),
    "Summary should include all grouped section component names.",
  );
}
