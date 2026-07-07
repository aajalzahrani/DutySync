import {
  buildLocalDraftLifecycleState,
  buildLocalDraftLifecycleTransitions,
  guardLocalDraftLifecycleTransition,
  summarizeLocalDraftLifecycle,
} from "./localDraftLifecycle";
import {
  assertNonExecutableSaveRequestCommand,
  buildSaveRequestPreviewEnvelope,
  buildSaveRequestRiskReview,
  createNonExecutableSaveRequestCommand,
  summarizeSaveRequestPreview,
} from "./saveRequestPreview";
import {
  buildNextPersistencePhaseRecommendation,
  buildPersistenceReadinessChecks,
  buildPersistenceReadinessPreflightReport,
  summarizePersistenceReadinessPreflight,
} from "./persistenceReadinessPreflight";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Lifecycle save preflight smoke test failed: ${message}`);
  }
}

export function runLifecycleSavePreflightSmokeTest(): void {
  const lifecycle = buildLocalDraftLifecycleState();

  assert(lifecycle.localOnly, "Lifecycle should be local-only.");
  assert(lifecycle.dryRunOnly, "Lifecycle should be dry-run only.");
  assert(!lifecycle.realSaveEnabled, "Lifecycle should not enable real save.");
  assert(!lifecycle.firebaseReadEnabled, "Lifecycle should not enable Firebase reads.");
  assert(!lifecycle.firebaseWriteEnabled, "Lifecycle should not enable Firebase writes.");
  assert(!lifecycle.assignmentCreationEnabled, "Lifecycle should not enable assignments.");
  assert(!lifecycle.workspaceMutationEnabled, "Lifecycle should not mutate workspace.");
  assert(!lifecycle.publishEnabled, "Lifecycle should not publish.");

  const transitions = buildLocalDraftLifecycleTransitions();
  assert(transitions.length > 0, "Lifecycle transitions should exist.");
  assert(transitions.every((transition) => !transition.canExecuteRealSave), "Transitions should not execute real save.");
  assert(transitions.every((transition) => !transition.canWriteFirebase), "Transitions should not write Firebase.");
  assert(transitions.every((transition) => !transition.canCreateAssignments), "Transitions should not create assignments.");
  assert(transitions.every((transition) => !transition.canPublish), "Transitions should not publish.");

  const firstTransition = transitions[0];
  const guard = guardLocalDraftLifecycleTransition(lifecycle, firstTransition);

  assert(guard.localOnly, "Guard should be local-only.");
  assert(guard.dryRunOnly, "Guard should be dry-run only.");
  assert(guard.realSaveBlocked, "Guard should block real save.");
  assert(guard.firebaseBlocked, "Guard should block Firebase.");
  assert(guard.assignmentsBlocked, "Guard should block assignments.");
  assert(guard.publishBlocked, "Guard should block publish.");

  const lifecycleSummary = summarizeLocalDraftLifecycle();

  assert(lifecycleSummary.localOnly, "Lifecycle summary should be local-only.");
  assert(lifecycleSummary.dryRunOnly, "Lifecycle summary should be dry-run only.");
  assert(!lifecycleSummary.readyForRealSave, "Lifecycle summary should not allow real save.");
  assert(!lifecycleSummary.readyForFirebaseWrite, "Lifecycle summary should not allow Firebase write.");
  assert(!lifecycleSummary.readyForAssignments, "Lifecycle summary should not allow assignments.");
  assert(!lifecycleSummary.readyForPublish, "Lifecycle summary should not allow publish.");

  const envelope = buildSaveRequestPreviewEnvelope();

  assert(envelope.localOnly, "Envelope should be local-only.");
  assert(envelope.dryRunOnly, "Envelope should be dry-run only.");
  assert(envelope.previewOnly, "Envelope should be preview-only.");
  assert(!envelope.realSaveEnabled, "Envelope should not enable real save.");
  assert(!envelope.firebaseWriteEnabled, "Envelope should not enable Firebase writes.");
  assert(!envelope.assignmentCreationEnabled, "Envelope should not enable assignments.");
  assert(!envelope.publishEnabled, "Envelope should not enable publish.");

  const command = createNonExecutableSaveRequestCommand();
  assertNonExecutableSaveRequestCommand(command);

  assert(!command.executable, "Save request command should not be executable.");
  assert(!command.canWriteFirebase, "Save request command should not write Firebase.");
  assert(!command.canCreateAssignments, "Save request command should not create assignments.");
  assert(!command.canPublish, "Save request command should not publish.");

  const risk = buildSaveRequestRiskReview();

  assert(risk.localOnly, "Risk review should be local-only.");
  assert(risk.dryRunOnly, "Risk review should be dry-run only.");
  assert(risk.allRealBehaviorBlocked, "All real behavior should be blocked.");

  const saveSummary = summarizeSaveRequestPreview();

  assert(saveSummary.localOnly, "Save summary should be local-only.");
  assert(saveSummary.dryRunOnly, "Save summary should be dry-run only.");
  assert(saveSummary.previewOnly, "Save summary should be preview-only.");
  assert(saveSummary.readyForSaveRequestReview, "Save request should be ready for review.");
  assert(!saveSummary.readyForRealSave, "Save summary should not allow real save.");
  assert(!saveSummary.readyForFirebaseWrite, "Save summary should not allow Firebase write.");
  assert(!saveSummary.readyForAssignments, "Save summary should not allow assignments.");
  assert(!saveSummary.readyForPublish, "Save summary should not allow publish.");

  const checks = buildPersistenceReadinessChecks();

  assert(checks.length > 0, "Preflight checks should exist.");
  assert(checks.every((check) => check.requiredBeforeRealPersistence), "Checks should be required before real persistence.");

  const report = buildPersistenceReadinessPreflightReport();

  assert(report.localOnly, "Preflight report should be local-only.");
  assert(report.dryRunOnly, "Preflight report should be dry-run only.");
  assert(report.readyForCodexReview, "Preflight report should be ready for Codex review.");
  assert(!report.readyForRealPersistence, "Preflight should not allow real persistence.");
  assert(!report.readyForFirebaseWrite, "Preflight should not allow Firebase write.");
  assert(!report.readyForAssignments, "Preflight should not allow assignments.");
  assert(!report.readyForPublish, "Preflight should not allow publish.");

  const recommendation = buildNextPersistencePhaseRecommendation();

  assert(recommendation.localOnly, "Recommendation should be local-only.");
  assert(recommendation.dryRunOnly, "Recommendation should be dry-run only.");
  assert(!recommendation.canStartRealFirebasePhaseNow, "Recommendation should not start real Firebase immediately.");
  assert(recommendation.requiresCodexReviewFirst, "Recommendation should require Codex review first.");

  const preflightSummary = summarizePersistenceReadinessPreflight();

  assert(preflightSummary.localOnly, "Preflight summary should be local-only.");
  assert(preflightSummary.dryRunOnly, "Preflight summary should be dry-run only.");
  assert(preflightSummary.readyForCodexReview, "Preflight summary should be ready for Codex review.");
  assert(!preflightSummary.readyForRealPersistence, "Preflight summary should not allow real persistence.");
  assert(!preflightSummary.readyForFirebaseWrite, "Preflight summary should not allow Firebase write.");
}
