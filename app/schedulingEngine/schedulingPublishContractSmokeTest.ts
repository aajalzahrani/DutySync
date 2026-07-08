import {
  buildSchedulingDraftPersistenceDecision,
  type SchedulingDraftPersistenceArtifact,
} from "./schedulingDraftPersistenceContract";
import { runSchedulingPublishPreflight } from "./schedulingPublishPreflight";
import { evaluateSchedulingRollbackReadiness } from "./schedulingRollbackContract";

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Scheduling publish contract smoke test failed: ${message}`);
  }
}

export function runSchedulingPublishContractSmokeTest() {
  const artifact: SchedulingDraftPersistenceArtifact = {
    draftId: "draft-001",
    version: 1,
    status: "ready_to_save",
    writeMode: "draft_only",
    sourceHash: {
      demandHash: "demand-v1",
      profileHash: "profile-v1",
      availabilityHash: "availability-v1",
      exceptionHash: "exception-v1",
      periodOverrideHash: "period-v1",
    },
    audit: {
      ownerId: "owner-001",
      ownerName: "Owner",
      createdAt: "2026-07-08T12:00:00.000Z",
      reason: "Owner preview draft save readiness.",
    },
    assignmentCount: 4,
    requirementCount: 2,
  };

  const decision = buildSchedulingDraftPersistenceDecision(artifact);

  assert(decision.canSaveDraft, "Valid local draft should be save-ready.");
  assert(!decision.canPublish, "Publish must remain disabled in this contract sprint.");
  assert(decision.allowedWriteMode === "draft_only", "Allowed write mode should be draft-only.");

  const preflight = runSchedulingPublishPreflight({
    persistenceDecision: decision,
    analyzerCanGenerateDraft: true,
    analyzerBlockingIssues: 0,
    draftBlockingConflicts: 0,
    belowMinimumRequirements: 0,
    belowRequiredRequirements: 1,
    ownerApproved: false,
    rollbackVersionReady: true,
  });

  assert(preflight.canSaveDraft, "Draft can be saved when only required coverage warnings exist.");
  assert(!preflight.canPublish, "Publish should still be disabled.");
  assert(preflight.warnings.length === 1, "Below-required coverage should be a warning.");
  assert(preflight.requiredApprovals.length === 1, "Owner final approval should be required.");

  const blocked = runSchedulingPublishPreflight({
    persistenceDecision: decision,
    analyzerCanGenerateDraft: false,
    analyzerBlockingIssues: 1,
    draftBlockingConflicts: 1,
    belowMinimumRequirements: 1,
    belowRequiredRequirements: 0,
    ownerApproved: true,
    rollbackVersionReady: false,
  });

  assert(!blocked.canSaveDraft, "Blocking issues should prevent saving.");
  assert(blocked.blockingReasons.length === 4, "Should report analyzer, conflict, minimum coverage, and rollback blockers.");

  const rollbackReady = evaluateSchedulingRollbackReadiness({
    currentVersion: {
      draftId: "draft-001",
      version: 2,
      createdAt: "2026-07-08T13:00:00.000Z",
      createdBy: "owner-001",
      assignmentCount: 4,
    },
    previousVersion: {
      draftId: "draft-001",
      version: 1,
      createdAt: "2026-07-08T12:00:00.000Z",
      createdBy: "owner-001",
      assignmentCount: 4,
    },
    ownerApproved: true,
  });

  assert(rollbackReady.canRollback, "Rollback should be ready with current, previous, and owner approval.");
}
