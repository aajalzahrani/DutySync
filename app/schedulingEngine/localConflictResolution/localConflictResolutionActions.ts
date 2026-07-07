import {
  canAddLocalPreviewPlacement,
  createInitialLocalBoardEditorState,
} from "../localBoardEditor";
import { buildDefaultLocalPlacementSuggestionReport } from "../localCandidatePool";
import { detectLocalBoardConflicts } from "./localConflictDetector";
import type { LocalConflictResolutionAction } from "./localConflictResolutionTypes";

export function buildLocalConflictResolutionActions(): readonly LocalConflictResolutionAction[] {
  const state = createInitialLocalBoardEditorState();
  const suggestionReport = buildDefaultLocalPlacementSuggestionReport();
  const firstAllowedSuggestion = suggestionReport.suggestions.find((suggestion) =>
    canAddLocalPreviewPlacement(state, {
      dateIso: suggestion.dateIso,
      shiftName: suggestion.shiftName,
      employeeId: suggestion.employeeId,
    }).allowed,
  );

  const actions: LocalConflictResolutionAction[] = [
    {
      id: "review-only-action",
      type: "review_only",
      title: "Review conflicts locally",
      localOnly: true,
      previewOnly: true,
      canCreateAssignment: false,
      canWriteFirebase: false,
      canMutateWorkspace: false,
      canPublish: false,
    },
  ];

  if (firstAllowedSuggestion) {
    actions.push({
      id: `add-preview-${firstAllowedSuggestion.id}`,
      type: "add_preview_suggestion",
      title: `Add preview suggestion ${firstAllowedSuggestion.employeeId}`,
      dateIso: firstAllowedSuggestion.dateIso,
      shiftName: firstAllowedSuggestion.shiftName,
      employeeId: firstAllowedSuggestion.employeeId,
      localOnly: true,
      previewOnly: true,
      canCreateAssignment: false,
      canWriteFirebase: false,
      canMutateWorkspace: false,
      canPublish: false,
    });
  }

  const hasPlacements = state.placements.length > 0;
  if (hasPlacements) {
    const lastPlacement = state.placements[state.placements.length - 1];
    actions.push({
      id: `remove-preview-${lastPlacement.id}`,
      type: "remove_preview_placement",
      title: `Remove preview placement ${lastPlacement.employeeId}`,
      dateIso: lastPlacement.dateIso,
      shiftName: lastPlacement.shiftName,
      employeeId: lastPlacement.employeeId,
      localOnly: true,
      previewOnly: true,
      canCreateAssignment: false,
      canWriteFirebase: false,
      canMutateWorkspace: false,
      canPublish: false,
    });
  }

  if (detectLocalBoardConflicts().length > 0) {
    actions.push({
      id: "clear-preview-placements",
      type: "clear_preview_placements",
      title: "Clear local preview placements",
      localOnly: true,
      previewOnly: true,
      canCreateAssignment: false,
      canWriteFirebase: false,
      canMutateWorkspace: false,
      canPublish: false,
    });
  }

  return actions;
}
