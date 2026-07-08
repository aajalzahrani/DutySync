import type { SchedulingDraftSaveReadinessResult } from "./schedulingDraftSaveReadinessGate";

export interface SchedulingSaveDraftUiContractInput {
  isOwner: boolean;
  periodLabel: string;
  coverageSummaryVisible: boolean;
  warningsVisible: boolean;
  conflictsVisible: boolean;
  missingCoverageVisible: boolean;
  acknowledgementsComplete: boolean;
  firebaseAdapterAvailable: boolean;
  readiness: SchedulingDraftSaveReadinessResult;
}

export interface SchedulingSaveDraftUiContract {
  ownerOnly: true;
  buttonLabel: "Save Draft";
  canPressSaveDraft: boolean;
  disabledReason: string | null;
  summary: readonly { label: string; value: string }[];
}

export function buildSchedulingSaveDraftUiContract(input: SchedulingSaveDraftUiContractInput): SchedulingSaveDraftUiContract {
  const disabledReasons: string[] = [];

  if (!input.isOwner) disabledReasons.push("Owner role is required.");
  if (!input.firebaseAdapterAvailable) disabledReasons.push("Draft save is not available in this runtime.");
  if (!input.readiness.canSaveDraft) disabledReasons.push(...input.readiness.blockers);
  if (!input.acknowledgementsComplete) disabledReasons.push("Required acknowledgements are incomplete.");

  return {
    ownerOnly: true,
    buttonLabel: "Save Draft",
    canPressSaveDraft: disabledReasons.length === 0,
    disabledReason: disabledReasons[0] ?? null,
    summary: [
      { label: "Period", value: input.periodLabel || "Missing" },
      { label: "Coverage", value: input.coverageSummaryVisible ? "Visible" : "Missing" },
      { label: "Warnings", value: input.warningsVisible ? "Visible" : "Missing" },
      { label: "Conflicts", value: input.conflictsVisible ? "Visible" : "Missing" },
      { label: "Missing coverage", value: input.missingCoverageVisible ? "Visible" : "Missing" },
    ],
  };
}
