import { buildManualPlanningCandidateReviewNotes } from "./manualPlanningCandidateReviewNotes";
import { buildManualPlanningCoverageGapMatchingReport } from "./manualPlanningCoverageGapMatching";
import { buildManualPlanningIntentionPreview } from "./manualPlanningIntentionPreview";
import { createManualPlanningLocalDraftPreview } from "./manualPlanningLocalDraftModel";

export interface ManualPlanningLocalDraftQualityItem {
  id: string;
  label: string;
  passed: boolean;
  notes: readonly string[];
}

export interface ManualPlanningLocalDraftQualityChecklist {
  localOnly: true;
  dryRunOnly: true;
  readyForLocalReview: boolean;
  readyForAssignment: false;
  readyForPersistence: false;
  readyForPublish: false;
  items: readonly ManualPlanningLocalDraftQualityItem[];
}

export function buildManualPlanningLocalDraftQualityChecklist(): ManualPlanningLocalDraftQualityChecklist {
  const draft = createManualPlanningLocalDraftPreview();
  const intention = buildManualPlanningIntentionPreview();
  const gapReport = buildManualPlanningCoverageGapMatchingReport();
  const notes = buildManualPlanningCandidateReviewNotes();

  const items: ManualPlanningLocalDraftQualityItem[] = [
    {
      id: "local-only",
      label: "Draft is local-only",
      passed: draft.localOnly && draft.dryRunOnly,
      notes: ["No persistence exists."],
    },
    {
      id: "no-selected-employees",
      label: "No employees are selected",
      passed: draft.slots.every((slot) => slot.selectedEmployeeIds.length === 0),
      notes: ["Employee selection is disabled in this phase."],
    },
    {
      id: "no-assignment",
      label: "Assignment creation is disabled",
      passed: !draft.assignmentCreationEnabled && !intention.canCreateAssignment,
      notes: ["No assignment draft or assignment can be created."],
    },
    {
      id: "no-workspace-mutation",
      label: "Workspace mutation is disabled",
      passed: !draft.workspaceMutationEnabled && !intention.canMutateWorkspace,
      notes: ["Existing schedule/workspace behavior is untouched."],
    },
    {
      id: "gap-review",
      label: "Coverage gaps are visible for local review",
      passed: gapReport.totalGap >= 0 && gapReport.matchCount > 0,
      notes: ["Gaps are informational only."],
    },
    {
      id: "candidate-notes",
      label: "Candidate review notes are informational",
      passed: notes.notes.length > 0 && !notes.candidateSelectionEnabled,
      notes: ["No candidate selection path exists."],
    },
  ];

  return {
    localOnly: true,
    dryRunOnly: true,
    readyForLocalReview: items.every((item) => item.passed),
    readyForAssignment: false,
    readyForPersistence: false,
    readyForPublish: false,
    items,
  };
}
