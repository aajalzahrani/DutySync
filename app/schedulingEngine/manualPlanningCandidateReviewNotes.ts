import { buildManualPlanningCoverageGapMatchingReport } from "./manualPlanningCoverageGapMatching";

export type ManualPlanningCandidateNoteTone = "info" | "warning";

export interface ManualPlanningCandidateReviewNote {
  id: string;
  tone: ManualPlanningCandidateNoteTone;
  title: string;
  body: string;
}

export interface ManualPlanningCandidateReviewNotes {
  localOnly: true;
  dryRunOnly: true;
  candidateSelectionEnabled: false;
  assignmentEnabled: false;
  notes: readonly ManualPlanningCandidateReviewNote[];
}

export function buildManualPlanningCandidateReviewNotes(): ManualPlanningCandidateReviewNotes {
  const gaps = buildManualPlanningCoverageGapMatchingReport();

  return {
    localOnly: true,
    dryRunOnly: true,
    candidateSelectionEnabled: false,
    assignmentEnabled: false,
    notes: [
      {
        id: "candidate-review-needed",
        tone: gaps.totalGap > 0 ? "warning" : "info",
        title: "Candidate review needed",
        body: "Coverage gaps can be reviewed locally, but no candidate can be selected or assigned in this phase.",
      },
      {
        id: "no-auto-fill",
        tone: "info",
        title: "No auto-fill",
        body: "The engine does not automatically fill gaps or rank employees into assignments.",
      },
      {
        id: "no-assignment-draft",
        tone: "warning",
        title: "Assignment draft disabled",
        body: "Assignment drafts remain blocked until a separately reviewed phase.",
      },
    ],
  };
}
