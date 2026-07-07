import {
  buildLocalScheduleBoardReadiness,
  createLocalScheduleBoardPreview,
  summarizeLocalScheduleBoard,
} from "./localScheduleBoard";
import {
  buildManualPlacementMergedBoard,
  createManualPlacementSandboxPreview,
  summarizeManualPlacementSandbox,
  validateManualPlacementSandbox,
} from "./manualPlacementSandbox";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Local schedule board and placement smoke test failed: ${message}`);
  }
}

export function runLocalScheduleBoardAndPlacementSmokeTest(): void {
  const board = createLocalScheduleBoardPreview();

  assert(board.localOnly, "Board should be local-only.");
  assert(board.dryRunOnly, "Board should be dry-run only.");
  assert(!board.canWriteFirebase, "Board should not write Firebase.");
  assert(!board.canCreateAssignments, "Board should not create assignments.");
  assert(!board.canMutateWorkspace, "Board should not mutate workspace.");
  assert(!board.canPublish, "Board should not publish.");
  assert(board.cells.length === board.period.dayCount * 3, "Board should create Date x Shift cells.");
  assert(board.cells.every((cell) => cell.localOnly), "Cells should be local-only.");
  assert(board.cells.every((cell) => !cell.assignmentCreationEnabled), "Cells should not create assignments.");
  assert(board.cells.every((cell) => !cell.workspaceMutationEnabled), "Cells should not mutate workspace.");
  assert(board.cells.every((cell) => !cell.firebaseWriteEnabled), "Cells should not write Firebase.");
  assert(board.cells.every((cell) => !cell.publishEnabled), "Cells should not publish.");

  const summary = summarizeLocalScheduleBoard(board);
  assert(summary.requiredStaffTotal > 0, "Board should contain required staff.");
  assert(summary.gapTotal > 0, "Board should show gaps before placements.");
  assert(!summary.canCreateAssignments, "Summary should not create assignments.");
  assert(!summary.canWriteFirebase, "Summary should not write Firebase.");
  assert(!summary.canMutateWorkspace, "Summary should not mutate workspace.");
  assert(!summary.canPublish, "Summary should not publish.");

  const readiness = buildLocalScheduleBoardReadiness();
  assert(readiness.readyForLocalPreview, "Board should be ready for local preview.");
  assert(!readiness.readyForAssignments, "Board should not be ready for assignments.");
  assert(!readiness.readyForPersistence, "Board should not be ready for persistence.");
  assert(!readiness.readyForPublish, "Board should not be ready for publish.");

  const sandbox = createManualPlacementSandboxPreview();
  assert(sandbox.localOnly, "Sandbox should be local-only.");
  assert(sandbox.dryRunOnly, "Sandbox should be dry-run only.");
  assert(sandbox.placementPreviewOnly, "Sandbox should be placement preview only.");
  assert(!sandbox.canSelectRealEmployee, "Sandbox should not select real employees.");
  assert(!sandbox.canCreateAssignmentDraft, "Sandbox should not create assignment drafts.");
  assert(!sandbox.canCreateAssignment, "Sandbox should not create assignments.");
  assert(!sandbox.canMutateWorkspace, "Sandbox should not mutate workspace.");
  assert(!sandbox.canWriteFirebase, "Sandbox should not write Firebase.");
  assert(!sandbox.canPublish, "Sandbox should not publish.");
  assert(sandbox.employees.every((employee) => typeof employee.employeeId === "string"), "Employee IDs should stay strings.");

  const validation = validateManualPlacementSandbox(sandbox);
  assert(validation.localOnly, "Validation should be local-only.");
  assert(validation.validForLocalPreview, "Sandbox should be valid for local preview.");
  assert(!validation.validForAssignments, "Validation should not allow assignments.");
  assert(!validation.validForPersistence, "Validation should not allow persistence.");
  assert(!validation.validForPublish, "Validation should not allow publish.");

  const merged = buildManualPlacementMergedBoard();
  assert(merged.localOnly, "Merged board should be local-only.");
  assert(merged.dryRunOnly, "Merged board should be dry-run only.");
  assert(!merged.assignmentCreationEnabled, "Merged board should not create assignments.");
  assert(!merged.workspaceMutationEnabled, "Merged board should not mutate workspace.");
  assert(!merged.firebaseWriteEnabled, "Merged board should not write Firebase.");
  assert(!merged.publishEnabled, "Merged board should not publish.");

  const sandboxSummary = summarizeManualPlacementSandbox();
  assert(sandboxSummary.placementPreviewCount > 0, "Sandbox should include preview placements.");
  assert(!sandboxSummary.validForAssignments, "Sandbox summary should not be valid for assignments.");
  assert(!sandboxSummary.validForPersistence, "Sandbox summary should not be valid for persistence.");
  assert(!sandboxSummary.validForPublish, "Sandbox summary should not be valid for publish.");
}
