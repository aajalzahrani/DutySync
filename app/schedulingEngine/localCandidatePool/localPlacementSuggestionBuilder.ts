import { buildLocalBoardEditorMergedCells, createInitialLocalBoardEditorState } from "../localBoardEditor";
import { filterLocalCandidates } from "./localCandidateFilter";
import { scoreLocalCandidateSuggestion } from "./localCandidateSuggestionScoring";
import type { LocalCandidatePoolFilter, LocalCandidatePoolSuggestion } from "./localCandidatePoolTypes";

export interface LocalPlacementSuggestionReport {
  localOnly: true;
  dryRunOnly: true;
  suggestionOnly: true;
  filter: LocalCandidatePoolFilter;
  openGapForCell: number;
  suggestionCount: number;
  canSelectForRealAssignment: false;
  canCreateAssignmentDraft: false;
  canWriteFirebase: false;
  canPublish: false;
  suggestions: readonly LocalCandidatePoolSuggestion[];
}

export function buildLocalPlacementSuggestionReport(
  filter: LocalCandidatePoolFilter,
): LocalPlacementSuggestionReport {
  const editorState = createInitialLocalBoardEditorState();
  const targetCell = buildLocalBoardEditorMergedCells(editorState).find(
    (cell) => cell.dateIso === filter.dateIso && cell.shiftName === filter.shiftName,
  );
  const candidates = filterLocalCandidates(filter);

  const suggestions = candidates
    .map((candidate): LocalCandidatePoolSuggestion => {
      const score = scoreLocalCandidateSuggestion(candidate, filter);

      return {
        id: `suggestion-${filter.dateIso}-${filter.shiftName.toLowerCase()}-${candidate.employeeId}`,
        employeeId: candidate.employeeId,
        displayName: candidate.displayName,
        dateIso: filter.dateIso,
        shiftName: filter.shiftName,
        scorePreview: score.scorePreview,
        reasonLines: score.reasonLines,
        localOnly: true,
        suggestionOnly: true,
        canSelectForRealAssignment: false,
        canCreateAssignmentDraft: false,
        canWriteFirebase: false,
        canMutateWorkspace: false,
        canPublish: false,
      };
    })
    .sort((a, b) => b.scorePreview - a.scorePreview);

  return {
    localOnly: true,
    dryRunOnly: true,
    suggestionOnly: true,
    filter,
    openGapForCell: targetCell?.previewGap ?? 0,
    suggestionCount: suggestions.length,
    canSelectForRealAssignment: false,
    canCreateAssignmentDraft: false,
    canWriteFirebase: false,
    canPublish: false,
    suggestions,
  };
}

export function buildDefaultLocalPlacementSuggestionReport(): LocalPlacementSuggestionReport {
  const editorState = createInitialLocalBoardEditorState();
  const firstOpenCell =
    buildLocalBoardEditorMergedCells(editorState).find((cell) => cell.previewGap > 0) ??
    buildLocalBoardEditorMergedCells(editorState)[0];

  return buildLocalPlacementSuggestionReport({
    dateIso: firstOpenCell?.dateIso ?? "2026-01-01",
    shiftName: firstOpenCell?.shiftName === "Night" ? "Night" : firstOpenCell?.shiftName === "Admin" ? "Admin" : "Day",
    includeNeedsReview: true,
  });
}
