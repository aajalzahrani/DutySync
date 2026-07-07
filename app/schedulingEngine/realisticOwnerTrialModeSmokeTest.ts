import {
  REALISTIC_OWNER_TRIAL_MODE_FLAGS,
  buildInitialRealisticOwnerTrialState,
  summarizeRealisticOwnerTrialMode,
  trialCreateVersion,
  trialLoadDraft,
  trialPrepareOwnerReview,
  trialSaveDraft,
  trialSimulatePublish,
} from "./realisticOwnerTrialMode";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Realistic owner trial mode smoke test failed: ${message}`);
  }
}

export function runRealisticOwnerTrialModeSmokeTest(): void {
  assert(REALISTIC_OWNER_TRIAL_MODE_FLAGS.ownerTrialModeEnabled, "Owner trial mode should be enabled for APK testing.");
  assert(REALISTIC_OWNER_TRIAL_MODE_FLAGS.localTrialOnly, "Trial mode should be local-only.");
  assert(!REALISTIC_OWNER_TRIAL_MODE_FLAGS.productionWriteEnabled, "Production write should be disabled.");
  assert(!REALISTIC_OWNER_TRIAL_MODE_FLAGS.productionReadEnabled, "Production read should be disabled.");
  assert(!REALISTIC_OWNER_TRIAL_MODE_FLAGS.realPublishEnabled, "Real publish should be disabled.");
  assert(!REALISTIC_OWNER_TRIAL_MODE_FLAGS.visibleProductionSaveEnabled, "Visible production save should be disabled.");
  assert(!REALISTIC_OWNER_TRIAL_MODE_FLAGS.approvalExecutionEnabled, "Approval execution should be disabled.");
  assert(!REALISTIC_OWNER_TRIAL_MODE_FLAGS.assignmentCreationEnabled, "Assignments should be disabled.");
  assert(!REALISTIC_OWNER_TRIAL_MODE_FLAGS.workspaceMutationEnabled, "Workspace mutation should be disabled.");
  assert(!REALISTIC_OWNER_TRIAL_MODE_FLAGS.currentScheduleMutationEnabled, "Current schedule mutation should be disabled.");
  assert(!REALISTIC_OWNER_TRIAL_MODE_FLAGS.firebaseProductionAccessEnabled, "Firebase production access should be disabled.");

  const initial = buildInitialRealisticOwnerTrialState();
  assert(initial.step === "idle", "Initial state should be idle.");
  assert(initial.savedDraft === null, "Initial state should not have saved draft.");

  const saved = trialSaveDraft(initial, "owner-001", "owner@example.com");
  assert(saved.step === "draft_saved", "Trial save should move to draft_saved.");
  assert(Boolean(saved.savedDraft), "Trial save should create a local draft.");
  assert(saved.savedDraft?.localOnly === true, "Trial draft should be local-only.");
  assert(saved.savedDraft?.productionWrite === false, "Trial draft should not production write.");
  assert(saved.savedDraft?.productionRead === false, "Trial draft should not production read.");
  assert(saved.savedDraft?.realPublish === false, "Trial draft should not real publish.");
  assert(saved.savedDraft?.placements.length === 3, "Trial draft should include sample placements.");

  const loaded = trialLoadDraft(saved);
  assert(loaded.step === "draft_loaded", "Trial load should move to draft_loaded.");
  assert(loaded.loadedDraft?.draftId === saved.savedDraft?.draftId, "Loaded draft should match saved draft.");

  const versioned = trialCreateVersion(loaded);
  assert(versioned.step === "version_created", "Trial version should move to version_created.");
  assert(versioned.versions.length === 1, "Trial version should create one version.");
  assert(versioned.versions[0].localOnly, "Trial version should be local-only.");
  assert(!versioned.versions[0].productionWrite, "Trial version should not production write.");

  const reviewed = trialPrepareOwnerReview(versioned);
  assert(reviewed.step === "owner_review_ready", "Owner review should be ready.");
  assert(Boolean(reviewed.ownerReview?.readyForOwnerReview), "Owner review should be ready when draft exists.");
  assert(!reviewed.ownerReview?.canApprove, "Owner trial review should not approve.");
  assert(!reviewed.ownerReview?.canReject, "Owner trial review should not reject.");
  assert(!reviewed.ownerReview?.canPublish, "Owner trial review should not publish.");

  const simulated = trialSimulatePublish(reviewed);
  assert(simulated.step === "publish_simulated", "Publish simulation should set publish_simulated.");
  assert(Boolean(simulated.publishSimulation), "Publish simulation should exist.");
  assert(simulated.publishSimulation?.localOnly === true, "Publish simulation should be local-only.");
  assert(simulated.publishSimulation?.productionWrite === false, "Publish simulation should not production write.");
  assert(simulated.publishSimulation?.productionRead === false, "Publish simulation should not production read.");
  assert(simulated.publishSimulation?.realPublish === false, "Publish simulation should not real publish.");
  assert(simulated.publishSimulation?.currentScheduleMutation === false, "Publish simulation should not mutate current schedule.");
  assert(simulated.publishSimulation?.assignmentCreation === false, "Publish simulation should not create assignments.");
  assert(simulated.publishSimulation?.workspaceMutation === false, "Publish simulation should not mutate workspace.");

  const summary = summarizeRealisticOwnerTrialMode();
  assert(summary.readyForApkTrial, "Summary should be ready for APK trial.");
  assert(!summary.productionWrite, "Summary should not allow production write.");
  assert(!summary.productionRead, "Summary should not allow production read.");
  assert(!summary.realPublish, "Summary should not allow real publish.");
  assert(!summary.visibleProductionSave, "Summary should not allow visible production save.");
  assert(!summary.approvalExecution, "Summary should not allow approval execution.");
  assert(!summary.assignments, "Summary should not allow assignments.");
  assert(!summary.workspaceMutation, "Summary should not allow workspace mutation.");
  assert(!summary.currentScheduleMutation, "Summary should not allow current schedule mutation.");
}
