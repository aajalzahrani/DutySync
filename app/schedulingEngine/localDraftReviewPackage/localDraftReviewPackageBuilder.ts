import { summarizeLocalCandidatePool } from "../localCandidatePool";
import { summarizeLocalBoardEditorState, createInitialLocalBoardEditorState } from "../localBoardEditor";
import { summarizeLocalScheduleValidation } from "../localScheduleValidation";
import { buildDraftSaveDryRunReadiness } from "../draftSaveDryRunGate";
import type { LocalDraftReviewPackage, LocalDraftReviewPackageSection } from "./localDraftReviewPackageTypes";

function section(
  id: string,
  title: string,
  readyForReview: boolean,
  lines: readonly string[],
): LocalDraftReviewPackageSection {
  return {
    id,
    title,
    localOnly: true,
    readyForReview,
    lines,
  };
}

export function buildLocalDraftReviewPackage(): LocalDraftReviewPackage {
  const editorSummary = summarizeLocalBoardEditorState(createInitialLocalBoardEditorState());
  const validation = summarizeLocalScheduleValidation();
  const candidates = summarizeLocalCandidatePool();
  const saveReadiness = buildDraftSaveDryRunReadiness();

  const sections: LocalDraftReviewPackageSection[] = [
    section("board-editor", "Local board editor summary", true, editorSummary.summaryLines),
    section("validation", "Local validation summary", validation.validForLocalReview, validation.summaryLines),
    section("candidate-suggestions", "Local candidate suggestions", candidates.suggestionCount > 0, candidates.summaryLines),
    section("save-gate", "Dry-run save gate", saveReadiness.readyForDryRunReview, saveReadiness.readinessLines),
    section("safety", "Safety boundaries", true, [
      "No Firebase writes.",
      "No real save.",
      "No assignment draft.",
      "No employee assignment.",
      "No production employee selection.",
      "No workspace mutation.",
      "No publish.",
    ]),
  ];

  return {
    id: "local-draft-review-package-preview",
    localOnly: true,
    dryRunOnly: true,
    reviewOnly: true,
    readyForLocalReview: sections.every((item) => item.readyForReview),
    readyForRealSave: false,
    readyForAssignments: false,
    readyForPublish: false,
    sections,
  };
}
