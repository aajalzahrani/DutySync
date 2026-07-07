import { buildDraftSaveDryRunGate, buildDraftSaveDryRunPayload, buildDraftSaveDryRunReadiness, createDraftSaveDisabledCommand, assertDraftSaveCommandDisabled } from "./draftSaveDryRunGate";
import { summarizeLocalScheduleValidation, validateLocalSchedulePreview } from "./localScheduleValidation";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Local validation and save gate smoke test failed: ${message}`);
  }
}

export function runLocalScheduleValidationAndSaveGateSmokeTest(): void {
  const validation = validateLocalSchedulePreview();

  assert(validation.localOnly, "Validation should be local-only.");
  assert(validation.dryRunOnly, "Validation should be dry-run only.");
  assert(validation.validForLocalReview, "Validation should be valid for local review.");
  assert(!validation.validForAssignments, "Validation should not allow assignments.");
  assert(!validation.validForPersistence, "Validation should not allow persistence.");
  assert(!validation.validForPublish, "Validation should not allow publish.");
  assert(validation.issueCount > 0, "Validation should include informational/warning issues.");

  const summary = summarizeLocalScheduleValidation();

  assert(summary.localOnly, "Validation summary should be local-only.");
  assert(summary.dryRunOnly, "Validation summary should be dry-run only.");
  assert(!summary.validForAssignments, "Validation summary should not allow assignments.");
  assert(!summary.validForPersistence, "Validation summary should not allow persistence.");
  assert(!summary.validForPublish, "Validation summary should not allow publish.");

  const payload = buildDraftSaveDryRunPayload();

  assert(payload.localOnly, "Payload should be local-only.");
  assert(payload.dryRunOnly, "Payload should be dry-run only.");
  assert(payload.payloadPreviewOnly, "Payload should be preview-only.");
  assert(!payload.firebaseWriteEnabled, "Payload should not enable Firebase writes.");
  assert(!payload.saveExecutionEnabled, "Payload should not enable save execution.");
  assert(!payload.assignmentCreationEnabled, "Payload should not enable assignments.");
  assert(!payload.publishEnabled, "Payload should not enable publish.");

  const gate = buildDraftSaveDryRunGate();

  assert(gate.localOnly, "Gate should be local-only.");
  assert(gate.dryRunOnly, "Gate should be dry-run only.");
  assert(gate.canPreviewPayload, "Gate should allow payload preview.");
  assert(!gate.canExecuteSave, "Gate should not execute save.");
  assert(!gate.canWriteFirebase, "Gate should not write Firebase.");
  assert(!gate.canCreateAssignmentDraft, "Gate should not create assignment drafts.");
  assert(!gate.canPublish, "Gate should not publish.");
  assert(gate.blockedByDesign, "Gate should be blocked by design.");

  const command = createDraftSaveDisabledCommand();
  assertDraftSaveCommandDisabled(command);
  assert(!command.executable, "Disabled command should not be executable.");
  assert(!command.firebaseWriteEnabled, "Disabled command should not write Firebase.");

  const readiness = buildDraftSaveDryRunReadiness();

  assert(readiness.localOnly, "Readiness should be local-only.");
  assert(readiness.dryRunOnly, "Readiness should be dry-run only.");
  assert(readiness.readyForDryRunReview, "Readiness should be ready for dry-run review.");
  assert(!readiness.readyForRealSave, "Readiness should not allow real save.");
  assert(!readiness.readyForFirebaseWrite, "Readiness should not allow Firebase write.");
  assert(!readiness.readyForAssignments, "Readiness should not allow assignments.");
  assert(!readiness.readyForPublish, "Readiness should not allow publish.");
}
