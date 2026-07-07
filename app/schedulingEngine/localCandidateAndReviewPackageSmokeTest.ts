import {
  buildDefaultLocalPlacementSuggestionReport,
  buildLocalCandidatePool,
  filterLocalCandidates,
  summarizeLocalCandidatePool,
} from "./localCandidatePool";
import {
  buildLocalDraftExportPreview,
  buildLocalDraftReviewChecklist,
  buildLocalDraftReviewPackage,
  summarizeLocalDraftReviewPackage,
} from "./localDraftReviewPackage";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Local candidate and review package smoke test failed: ${message}`);
  }
}

export function runLocalCandidateAndReviewPackageSmokeTest(): void {
  const pool = buildLocalCandidatePool();

  assert(pool.length > 0, "Candidate pool should include preview candidates.");
  assert(pool.every((employee) => employee.localOnly), "Candidates should be local-only.");
  assert(pool.every((employee) => employee.source === "preview_only"), "Candidates should be preview-only.");
  assert(pool.every((employee) => typeof employee.employeeId === "string"), "Candidate employee IDs should be strings.");
  assert(pool.every((employee) => !employee.fromProductionEmployeeRecord), "Candidates should not come from production employee records.");
  assert(pool.every((employee) => !employee.selectableForRealAssignment), "Candidates should not be selectable for real assignments.");

  const dayCandidates = filterLocalCandidates({
    dateIso: "2026-01-01",
    shiftName: "Day",
    includeNeedsReview: true,
  });

  assert(dayCandidates.every((employee) => employee.eligibleShiftNames.includes("Day")), "Filtered candidates should match shift eligibility.");

  const suggestions = buildDefaultLocalPlacementSuggestionReport();

  assert(suggestions.localOnly, "Suggestions should be local-only.");
  assert(suggestions.dryRunOnly, "Suggestions should be dry-run only.");
  assert(suggestions.suggestionOnly, "Suggestions should be suggestion-only.");
  assert(!suggestions.canSelectForRealAssignment, "Suggestions should not select real assignments.");
  assert(!suggestions.canCreateAssignmentDraft, "Suggestions should not create assignment drafts.");
  assert(!suggestions.canWriteFirebase, "Suggestions should not write Firebase.");
  assert(!suggestions.canPublish, "Suggestions should not publish.");
  assert(suggestions.suggestions.every((suggestion) => suggestion.suggestionOnly), "Every suggestion should be suggestion-only.");
  assert(suggestions.suggestions.every((suggestion) => !suggestion.canCreateAssignmentDraft), "Suggestions should not create drafts.");

  const candidateSummary = summarizeLocalCandidatePool();

  assert(candidateSummary.localOnly, "Candidate summary should be local-only.");
  assert(candidateSummary.dryRunOnly, "Candidate summary should be dry-run only.");
  assert(!candidateSummary.canSelectForRealAssignment, "Candidate summary should not allow real assignment selection.");
  assert(!candidateSummary.canCreateAssignmentDraft, "Candidate summary should not create assignment drafts.");
  assert(!candidateSummary.canWriteFirebase, "Candidate summary should not write Firebase.");
  assert(!candidateSummary.canPublish, "Candidate summary should not publish.");

  const reviewPackage = buildLocalDraftReviewPackage();

  assert(reviewPackage.localOnly, "Review package should be local-only.");
  assert(reviewPackage.dryRunOnly, "Review package should be dry-run only.");
  assert(reviewPackage.reviewOnly, "Review package should be review-only.");
  assert(reviewPackage.readyForLocalReview, "Review package should be ready for local review.");
  assert(!reviewPackage.readyForRealSave, "Review package should not be ready for real save.");
  assert(!reviewPackage.readyForAssignments, "Review package should not be ready for assignments.");
  assert(!reviewPackage.readyForPublish, "Review package should not be ready for publish.");

  const exportPreview = buildLocalDraftExportPreview();

  assert(exportPreview.localOnly, "Export preview should be local-only.");
  assert(exportPreview.dryRunOnly, "Export preview should be dry-run only.");
  assert(exportPreview.exportPreviewOnly, "Export should be preview-only.");
  assert(!exportPreview.realFileExportEnabled, "Real file export should be disabled.");
  assert(!exportPreview.firebaseWriteEnabled, "Firebase writes should be disabled.");
  assert(!exportPreview.assignmentCreationEnabled, "Assignment creation should be disabled.");
  assert(!exportPreview.publishEnabled, "Publish should be disabled.");
  assert(exportPreview.jsonPreview.includes("localDraftReviewPackagePreview"), "JSON preview should contain review package marker.");

  const checklist = buildLocalDraftReviewChecklist();

  assert(checklist.localOnly, "Checklist should be local-only.");
  assert(checklist.dryRunOnly, "Checklist should be dry-run only.");
  assert(checklist.readyForLocalReview, "Checklist should be ready for local review.");
  assert(!checklist.readyForRealSave, "Checklist should not allow real save.");
  assert(!checklist.readyForAssignments, "Checklist should not allow assignments.");
  assert(!checklist.readyForPublish, "Checklist should not allow publish.");
  assert(checklist.items.every((item) => item.blocksRealBehavior), "Checklist items should block real behavior.");

  const reviewSummary = summarizeLocalDraftReviewPackage();

  assert(reviewSummary.localOnly, "Review summary should be local-only.");
  assert(reviewSummary.dryRunOnly, "Review summary should be dry-run only.");
  assert(reviewSummary.reviewOnly, "Review summary should be review-only.");
  assert(reviewSummary.readyForLocalReview, "Review summary should be ready for local review.");
  assert(!reviewSummary.readyForRealSave, "Review summary should not allow real save.");
  assert(!reviewSummary.readyForAssignments, "Review summary should not allow assignments.");
  assert(!reviewSummary.readyForPublish, "Review summary should not allow publish.");
}
