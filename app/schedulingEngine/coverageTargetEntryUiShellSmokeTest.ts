import {
  applyCoverageTargetEntrySessionAction,
  createCoverageTargetEntrySession,
  summarizeCoverageTargetEntrySession,
  undoCoverageTargetEntrySession,
} from "./coverageTargetEntrySession";
import { buildCoverageTargetEntryUiSafetyReport } from "./coverageTargetEntryUiSafety";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Coverage target entry UI shell smoke test failed: ${message}`);
  }
}

export function runCoverageTargetEntryUiShellSmokeTest(): void {
  const session = createCoverageTargetEntrySession();
  assert(session.localOnly, "Session should be local-only.");
  assert(!session.canCommitToFirebase, "Session should not commit to Firebase.");
  assert(!session.canApproveTargets, "Session should not approve targets.");
  assert(!session.canCreateAssignments, "Session should not create assignments.");
  assert(!session.canMutateWorkspace, "Session should not mutate workspace.");

  const edited = applyCoverageTargetEntrySessionAction(session, {
    type: "set_required_staff",
    dateIso: session.draft.cells[0].dateIso,
    shiftName: session.draft.cells[0].shiftName,
    value: 4,
  });

  const summary = summarizeCoverageTargetEntrySession(edited);
  assert(summary.requiredStaffTotal === 4, "Session action should update local required staff.");
  assert(summary.canUndo, "Session should allow undo after edit.");
  assert(!summary.validForFirebaseWrite, "Session should not be valid for Firebase writes.");
  assert(!summary.validForManualPlanning, "Session should not be valid for manual planning.");

  const undone = undoCoverageTargetEntrySession(edited);
  const undoneSummary = summarizeCoverageTargetEntrySession(undone);
  assert(undoneSummary.requiredStaffTotal === 0, "Undo should restore previous local draft.");

  const safety = buildCoverageTargetEntryUiSafetyReport();
  assert(safety.localOnly, "UI safety report should be local-only.");
  assert(safety.rendersTextInputs, "UI safety report should acknowledge TextInput shell.");
  assert(!safety.textInputsPersistToFirebase, "TextInput shell should not persist to Firebase.");
  assert(!safety.approvalActionEnabled, "Approval action should remain disabled.");
  assert(!safety.assignmentsEnabled, "Assignments should remain disabled.");
  assert(!safety.workspaceMutationEnabled, "Workspace mutation should remain disabled.");
  assert(!safety.publishEnabled, "Publish should remain disabled.");
  assert(safety.safeForLocalPreview, "UI shell should be safe for local preview.");
}
