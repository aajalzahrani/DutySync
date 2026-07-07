import { buildLocalCandidatePool } from "./localCandidatePoolSource";
import { buildDefaultLocalPlacementSuggestionReport } from "./localPlacementSuggestionBuilder";

export interface LocalCandidatePoolSummary {
  localOnly: true;
  dryRunOnly: true;
  candidateCount: number;
  suggestionCount: number;
  availablePreviewCount: number;
  needsReviewPreviewCount: number;
  canSelectForRealAssignment: false;
  canCreateAssignmentDraft: false;
  canWriteFirebase: false;
  canPublish: false;
  summaryLines: readonly string[];
  suggestionLines: readonly string[];
}

export function summarizeLocalCandidatePool(): LocalCandidatePoolSummary {
  const pool = buildLocalCandidatePool();
  const suggestions = buildDefaultLocalPlacementSuggestionReport();
  const availablePreviewCount = pool.filter((employee) => employee.availability === "available_preview").length;
  const needsReviewPreviewCount = pool.filter((employee) => employee.availability === "needs_review_preview").length;

  return {
    localOnly: true,
    dryRunOnly: true,
    candidateCount: pool.length,
    suggestionCount: suggestions.suggestionCount,
    availablePreviewCount,
    needsReviewPreviewCount,
    canSelectForRealAssignment: false,
    canCreateAssignmentDraft: false,
    canWriteFirebase: false,
    canPublish: false,
    summaryLines: [
      `Preview candidates: ${pool.length}`,
      `Available preview candidates: ${availablePreviewCount}`,
      `Needs-review preview candidates: ${needsReviewPreviewCount}`,
      `Suggestions for selected preview cell: ${suggestions.suggestionCount}`,
      "Candidate pool is preview-only and does not read production employees.",
      "Suggestions cannot create assignments, save, publish, or mutate workspace.",
    ],
    suggestionLines: suggestions.suggestions.map(
      (suggestion) => `${suggestion.employeeId} / ${suggestion.shiftName} / score ${suggestion.scorePreview}`,
    ),
  };
}
