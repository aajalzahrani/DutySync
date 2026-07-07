import {
  assertControlledDraftSaveAdapterSkeletonSafe,
  assertControlledDraftWriteHardGateClosed,
  buildControlledDraftSaveAdapterInputPreview,
  buildControlledDraftWriteGuardDecision,
  buildControlledDraftWriteHardGateState,
  buildDraftSaveUiGateModel,
  buildEmulatorDraftWriteTestPlan,
  buildFirestoreDraftContract,
  buildFirestoreDraftPayloadShapePreview,
  buildFirestoreDraftRulesChecklist,
  buildGoalTwoControlledSaveReadiness,
  createControlledDraftSaveAdapterSkeleton,
  previewControlledDraftSaveAttempt,
  summarizeControlledDraftSaveReadiness,
} from "./controlledDraftSaveReadiness";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Controlled draft save readiness smoke test failed: ${message}`);
  }
}

export function runControlledDraftSaveReadinessSmokeTest(): void {
  const contract = buildFirestoreDraftContract();

  assert(contract.localOnly, "Contract should be local-only.");
  assert(contract.designOnly, "Contract should be design-only.");
  assert(!contract.runtimeFirebaseAccessEnabled, "Runtime Firebase access should be disabled.");
  assert(!contract.firebaseReadEnabled, "Firebase reads should be disabled.");
  assert(!contract.firebaseWriteEnabled, "Firebase writes should be disabled.");
  assert(!contract.firebaseDeleteEnabled, "Firebase deletes should be disabled.");
  assert(String(contract.collectionNamePreview) !== "schedulingV1_employees", "Forbidden employee collection should not be used.");
  assert(contract.collectionNamePreview === "schedulingV1_manualPlanningDrafts", "Draft contract should target the manual planning drafts collection preview.");

  const rules = buildFirestoreDraftRulesChecklist();

  assert(rules.localOnly, "Rules checklist should be local-only.");
  assert(rules.designOnly, "Rules checklist should be design-only.");
  assert(!rules.readyForRealWrite, "Rules checklist should not allow real writes.");
  assert(rules.items.every((item) => item.requiredBeforeRealWrite), "Every rule item should be required before real write.");
  assert(rules.items.every((item) => !item.implementedInThisPhase), "Rules should not be implemented in this phase.");

  const payload = buildFirestoreDraftPayloadShapePreview();

  assert(payload.localOnly, "Payload should be local-only.");
  assert(payload.designOnly, "Payload should be design-only.");
  assert(payload.payloadPreviewOnly, "Payload should be preview-only.");
  assert(!payload.firebaseWriteEnabled, "Payload should not write Firebase.");
  assert(typeof payload.payload.draftId === "string", "Draft ID should be a string.");

  const testPlan = buildEmulatorDraftWriteTestPlan();

  assert(testPlan.localOnly, "Emulator test plan should be local-only.");
  assert(testPlan.designOnly, "Emulator test plan should be design-only.");
  assert(!testPlan.emulatorExecutionEnabled, "Emulator execution should be disabled.");
  assert(testPlan.cases.length > 0, "Test plan should include cases.");
  assert(testPlan.cases.every((item) => !item.implementedInThisPhase), "No emulator tests should run in this phase.");

  const gate = buildControlledDraftWriteHardGateState();
  assertControlledDraftWriteHardGateClosed();

  assert(!gate.enabled, "Hard gate should be disabled.");
  assert(!gate.firebaseSdkImportAllowed, "Firebase SDK import should not be allowed.");
  assert(!gate.firebaseReadAllowed, "Firebase read should not be allowed.");
  assert(!gate.firebaseWriteAllowed, "Firebase write should not be allowed.");
  assert(!gate.emulatorWriteAllowed, "Emulator write should not be allowed.");
  assert(!gate.productionWriteAllowed, "Production write should not be allowed.");
  assert(!gate.assignmentCreationAllowed, "Assignments should not be allowed.");
  assert(!gate.publishAllowed, "Publish should not be allowed.");

  const guard = buildControlledDraftWriteGuardDecision();

  assert(guard.localOnly, "Guard should be local-only.");
  assert(guard.dryRunOnly, "Guard should be dry-run only.");
  assert(!guard.writeAttemptAllowed, "Write attempt should not be allowed.");
  assert(guard.guardClosed, "Guard should be closed.");
  assert(!guard.firebaseWriteEnabled, "Guard should not enable Firebase writes.");

  const adapter = createControlledDraftSaveAdapterSkeleton();
  assertControlledDraftSaveAdapterSkeletonSafe();

  assert(adapter.localOnly, "Adapter should be local-only.");
  assert(adapter.dryRunOnly, "Adapter should be dry-run only.");
  assert(!adapter.firebaseSdkImported, "Adapter should not import Firebase SDK.");
  assert(!adapter.canSave, "Adapter should not save.");
  assert(!adapter.canRead, "Adapter should not read.");
  assert(!adapter.canWrite, "Adapter should not write.");
  assert(!adapter.canDelete, "Adapter should not delete.");
  assert(!adapter.canCreateAssignments, "Adapter should not create assignments.");
  assert(!adapter.canPublish, "Adapter should not publish.");

  const input = buildControlledDraftSaveAdapterInputPreview();

  assert(input.payloadPreviewOnly, "Adapter input should be preview-only.");
  assert(typeof input.draftId === "string", "Adapter draft ID should be string.");

  const attempt = previewControlledDraftSaveAttempt(input);

  assert(attempt.localOnly, "Attempt should be local-only.");
  assert(attempt.dryRunOnly, "Attempt should be dry-run only.");
  assert(!attempt.attempted, "Save should not be attempted.");
  assert(!attempt.saved, "Save should not succeed.");
  assert(!attempt.firebaseWriteEnabled, "Attempt should not enable Firebase writes.");
  assert(attempt.resultCode === "blocked_by_hard_gate", "Attempt should be blocked by hard gate.");

  const summary = summarizeControlledDraftSaveReadiness();

  assert(summary.localOnly, "Summary should be local-only.");
  assert(summary.dryRunOnly, "Summary should be dry-run only.");
  assert(summary.readyForCodexReview, "Summary should be ready for Codex review.");
  assert(!summary.readyForRealSave, "Summary should not allow real save.");
  assert(!summary.readyForFirebaseWrite, "Summary should not allow Firebase write.");
  assert(!summary.readyForAssignments, "Summary should not allow assignments.");
  assert(!summary.readyForPublish, "Summary should not allow publish.");

  const uiGate = buildDraftSaveUiGateModel();

  assert(uiGate.localOnly, "UI gate should be local-only.");
  assert(uiGate.dryRunOnly, "UI gate should be dry-run only.");
  assert(!uiGate.showRealSaveButton, "Real Save button should be hidden.");
  assert(uiGate.showPreviewStatusOnly, "UI should show preview status only.");
  assert(!uiGate.realSaveEnabled, "UI gate should not enable save.");
  assert(!uiGate.firebaseWriteEnabled, "UI gate should not enable Firebase writes.");
  assert(!uiGate.assignmentsEnabled, "UI gate should not enable assignments.");
  assert(!uiGate.publishEnabled, "UI gate should not enable publish.");

  const goal = buildGoalTwoControlledSaveReadiness();

  assert(goal.localOnly, "Goal 2 should be local-only.");
  assert(goal.dryRunOnly, "Goal 2 should be dry-run only.");
  assert(goal.goalReadyForCodexReview, "Goal 2 should be ready for Codex review.");
  assert(!goal.readyForRealFirebaseWrite, "Goal 2 should not allow real Firebase writes.");
  assert(!goal.readyForRealSave, "Goal 2 should not allow real save.");
  assert(!goal.readyForAssignments, "Goal 2 should not allow assignments.");
  assert(!goal.readyForPublish, "Goal 2 should not allow publish.");
}

