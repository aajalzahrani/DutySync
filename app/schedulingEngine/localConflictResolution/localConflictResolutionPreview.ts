import {
  createInitialLocalBoardEditorState,
  localBoardEditorReducer,
  summarizeLocalBoardEditorState,
} from "../localBoardEditor";
import { buildLocalConflictResolutionActions } from "./localConflictResolutionActions";
import { detectLocalBoardConflicts } from "./localConflictDetector";
import type { LocalConflictResolutionPreview } from "./localConflictResolutionTypes";

export interface LocalConflictResolutionAppliedPreview {
  localOnly: true;
  dryRunOnly: true;
  actionId: string | null;
  actionAppliedLocally: boolean;
  beforePlacementCount: number;
  afterPlacementCount: number;
  beforeGap: number;
  afterGap: number;
  canCreateAssignment: false;
  canWriteFirebase: false;
  canPublish: false;
  notes: readonly string[];
}

export function buildLocalConflictResolutionPreview(): LocalConflictResolutionPreview {
  const issues = detectLocalBoardConflicts();
  const actions = buildLocalConflictResolutionActions();

  return {
    localOnly: true,
    dryRunOnly: true,
    issueCount: issues.length,
    actionCount: actions.length,
    canApplyToProduction: false,
    canCreateAssignment: false,
    canWriteFirebase: false,
    canPublish: false,
    issues,
    actions,
  };
}

export function applyFirstLocalResolutionPreview(): LocalConflictResolutionAppliedPreview {
  const state = createInitialLocalBoardEditorState();
  const before = summarizeLocalBoardEditorState(state);
  const action = buildLocalConflictResolutionActions().find((item) => item.type === "add_preview_suggestion");

  if (!action || !action.dateIso || !action.shiftName || !action.employeeId) {
    return {
      localOnly: true,
      dryRunOnly: true,
      actionId: null,
      actionAppliedLocally: false,
      beforePlacementCount: before.previewPlacementCount,
      afterPlacementCount: before.previewPlacementCount,
      beforeGap: before.totalPreviewGap,
      afterGap: before.totalPreviewGap,
      canCreateAssignment: false,
      canWriteFirebase: false,
      canPublish: false,
      notes: ["No safe add-preview suggestion is available."],
    };
  }

  const afterState = localBoardEditorReducer(state, {
    type: "addPreviewPlacement",
    dateIso: action.dateIso,
    shiftName: action.shiftName,
    employeeId: action.employeeId,
  });
  const after = summarizeLocalBoardEditorState(afterState);

  return {
    localOnly: true,
    dryRunOnly: true,
    actionId: action.id,
    actionAppliedLocally: after.previewPlacementCount > before.previewPlacementCount,
    beforePlacementCount: before.previewPlacementCount,
    afterPlacementCount: after.previewPlacementCount,
    beforeGap: before.totalPreviewGap,
    afterGap: after.totalPreviewGap,
    canCreateAssignment: false,
    canWriteFirebase: false,
    canPublish: false,
    notes: [
      "Resolution was applied to an in-memory preview state only.",
      "No assignment draft was created.",
      "No Firebase write occurred.",
      "No publish or workspace mutation occurred.",
    ],
  };
}
