import { buildManualPlacementMergedBoard } from "./manualPlacementSandbox";
import {
  buildLocalBoardEditorMergedCells,
  canAddLocalPreviewPlacement,
  createInitialLocalBoardEditorState,
  localBoardEditorReducer,
  summarizeLocalBoardEditorState,
  validateLocalBoardEditorState,
} from "./localBoardEditor";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Interactive local board editor smoke test failed: ${message}`);
  }
}

export function runInteractiveLocalBoardEditorSmokeTest(): void {
  const merged = buildManualPlacementMergedBoard();
  const firstMergedWithPlacement = merged.cells.find((cell) => cell.previewPlacementCount > 0);

  assert(
    !firstMergedWithPlacement || firstMergedWithPlacement.previewStatus === "open_gap" || firstMergedWithPlacement.previewStatus === "covered_preview",
    "Merged cells should expose a recomputed previewStatus.",
  );

  const initial = createInitialLocalBoardEditorState();

  assert(initial.localOnly, "Editor state should be local-only.");
  assert(initial.dryRunOnly, "Editor state should be dry-run only.");
  assert(!initial.canSelectProductionEmployee, "Editor should not select production employees.");
  assert(!initial.canCreateAssignment, "Editor should not create assignments.");
  assert(!initial.canWriteFirebase, "Editor should not write Firebase.");
  assert(!initial.canMutateWorkspace, "Editor should not mutate workspace.");
  assert(!initial.canPublish, "Editor should not publish.");
  assert(initial.previewEmployees.every((employee) => typeof employee.employeeId === "string"), "Preview employee IDs should be strings.");

  const firstDate = buildLocalBoardEditorMergedCells(initial)[0]?.dateIso ?? "2026-01-01";

  const allowed = canAddLocalPreviewPlacement(initial, {
    dateIso: firstDate,
    shiftName: "Day",
    employeeId: "000003",
  });

  assert(allowed.allowed, "Allowed preview placement should pass local rules.");

  const withAdded = localBoardEditorReducer(initial, {
    type: "addPreviewPlacement",
    dateIso: firstDate,
    shiftName: "Day",
    employeeId: "000003",
  });

  assert(withAdded.placements.length === initial.placements.length + 1, "Reducer should add one local preview placement.");
  assert(withAdded.changeCount === initial.changeCount + 1, "Reducer should increment change count.");
  assert(withAdded.placements.every((placement) => placement.previewOnly), "Placements should be preview-only.");
  assert(withAdded.placements.every((placement) => !placement.assignmentCreationEnabled), "Placements should not create assignments.");
  assert(withAdded.placements.every((placement) => !placement.workspaceMutationEnabled), "Placements should not mutate workspace.");
  assert(withAdded.placements.every((placement) => !placement.firebaseWriteEnabled), "Placements should not write Firebase.");
  assert(withAdded.placements.every((placement) => !placement.publishEnabled), "Placements should not publish.");

  const duplicateBlocked = localBoardEditorReducer(withAdded, {
    type: "addPreviewPlacement",
    dateIso: firstDate,
    shiftName: "Night",
    employeeId: "000003",
  });

  assert(
    duplicateBlocked.placements.length === withAdded.placements.length,
    "Duplicate same-day preview placement should be blocked.",
  );
  assert(Boolean(duplicateBlocked.lastBlockedReason), "Blocked duplicate should include a reason.");

  const summary = summarizeLocalBoardEditorState(withAdded);

  assert(summary.localOnly, "Summary should be local-only.");
  assert(summary.dryRunOnly, "Summary should be dry-run only.");
  assert(!summary.canCreateAssignment, "Summary should not create assignments.");
  assert(!summary.canWriteFirebase, "Summary should not write Firebase.");
  assert(!summary.canPublish, "Summary should not publish.");

  const validation = validateLocalBoardEditorState(withAdded);

  assert(validation.localOnly, "Validation should be local-only.");
  assert(validation.dryRunOnly, "Validation should be dry-run only.");
  assert(validation.validForLocalEditing, "Valid local editor state should be valid for local editing.");
  assert(!validation.validForAssignments, "Validation should not allow assignments.");
  assert(!validation.validForPersistence, "Validation should not allow persistence.");
  assert(!validation.validForPublish, "Validation should not allow publish.");
}
