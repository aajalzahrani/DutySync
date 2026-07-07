import { buildAutoSchedulerDryRunScoringPreview } from "./autoSchedulerDryRunScoringPreview";

export interface AutoSchedulerCandidateRankingPreviewItem {
  previewId: string;
  employeeIdPreview: string;
  displayLabel: string;
  totalScorePreview: number;
  selectable: false;
  assignmentEnabled: false;
  reasonLines: readonly string[];
}

export interface AutoSchedulerCandidateRankingPreview {
  dryRunOnly: true;
  rankingExecutionEnabled: false;
  candidateSelectionEnabled: false;
  assignmentDraftCreationEnabled: false;
  rankedPreviewCount: number;
  selectedCandidateCount: 0;
  items: readonly AutoSchedulerCandidateRankingPreviewItem[];
}

export function buildAutoSchedulerCandidateRankingPreview(): AutoSchedulerCandidateRankingPreview {
  const scoring = buildAutoSchedulerDryRunScoringPreview();

  const items: AutoSchedulerCandidateRankingPreviewItem[] = [
    {
      previewId: "candidate-preview-001",
      employeeIdPreview: "000001",
      displayLabel: "Preview candidate 000001",
      totalScorePreview: scoring.factors.reduce((sum, factor) => sum + factor.scorePreview, 0),
      selectable: false,
      assignmentEnabled: false,
      reasonLines: [
        "Preview candidate only.",
        "Employee ID remains a string.",
        "Candidate cannot be selected.",
        "No assignment draft can be created.",
      ],
    },
    {
      previewId: "candidate-preview-002",
      employeeIdPreview: "000002",
      displayLabel: "Preview candidate 000002",
      totalScorePreview: 275,
      selectable: false,
      assignmentEnabled: false,
      reasonLines: [
        "Preview candidate only.",
        "Employee ID remains a string.",
        "No ranking execution is connected to schedule generation.",
      ],
    },
  ];

  return {
    dryRunOnly: true,
    rankingExecutionEnabled: false,
    candidateSelectionEnabled: false,
    assignmentDraftCreationEnabled: false,
    rankedPreviewCount: items.length,
    selectedCandidateCount: 0,
    items,
  };
}
