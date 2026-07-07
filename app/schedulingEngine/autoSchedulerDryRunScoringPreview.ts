import { buildAutoSchedulerInputContract } from "./autoSchedulerInputContract";

export interface AutoSchedulerDryRunScoreFactor {
  id: string;
  label: string;
  scorePreview: number;
  weightPreview: number;
  enabledForExecution: false;
  notes: readonly string[];
}

export interface AutoSchedulerDryRunScoringPreview {
  dryRunOnly: true;
  scoringExecutionEnabled: false;
  canSelectCandidate: false;
  canCreateAssignmentDraft: false;
  factors: readonly AutoSchedulerDryRunScoreFactor[];
  scoreLines: readonly string[];
}

export function buildAutoSchedulerDryRunScoringPreview(): AutoSchedulerDryRunScoringPreview {
  const contract = buildAutoSchedulerInputContract();

  const factors: AutoSchedulerDryRunScoreFactor[] = [
    {
      id: "coverage-fit",
      label: "Coverage fit",
      scorePreview: 80,
      weightPreview: 30,
      enabledForExecution: false,
      notes: ["Preview-only score factor. Does not rank employees into assignments."],
    },
    {
      id: "fairness",
      label: "Fairness",
      scorePreview: 70,
      weightPreview: 25,
      enabledForExecution: false,
      notes: ["Preview-only fairness placeholder. No workload calculation is executed."],
    },
    {
      id: "eligibility",
      label: "Eligibility",
      scorePreview: 90,
      weightPreview: 25,
      enabledForExecution: false,
      notes: ["Preview-only eligibility placeholder. No employee eligibility decision is made."],
    },
    {
      id: "manual-review",
      label: "Manual review requirement",
      scorePreview: 60,
      weightPreview: 20,
      enabledForExecution: false,
      notes: ["Manual review remains required before any future execution."],
    },
  ];

  return {
    dryRunOnly: true,
    scoringExecutionEnabled: false,
    canSelectCandidate: false,
    canCreateAssignmentDraft: false,
    factors,
    scoreLines: [
      `Phase: ${contract.phase}`,
      "Scoring is descriptive only.",
      "No candidate is selected.",
      "No assignment draft is created.",
      "No schedule is generated.",
    ],
  };
}
