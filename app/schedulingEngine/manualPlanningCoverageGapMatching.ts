import { createManualPlanningLocalDraftPreview } from "./manualPlanningLocalDraftModel";

export interface ManualPlanningCoverageGapMatch {
  slotId: string;
  dateIso: string;
  shiftName: string;
  requiredStaff: number;
  gap: number;
  candidateReviewNeeded: boolean;
  canFillAutomatically: false;
  canAssign: false;
  notes: readonly string[];
}

export interface ManualPlanningCoverageGapMatchingReport {
  localOnly: true;
  dryRunOnly: true;
  matchCount: number;
  totalGap: number;
  automaticFillEnabled: false;
  assignmentEnabled: false;
  matches: readonly ManualPlanningCoverageGapMatch[];
}

export function buildManualPlanningCoverageGapMatchingReport(): ManualPlanningCoverageGapMatchingReport {
  const draft = createManualPlanningLocalDraftPreview();

  const matches = draft.slots.map((slot): ManualPlanningCoverageGapMatch => ({
    slotId: slot.id,
    dateIso: slot.dateIso,
    shiftName: slot.shiftName,
    requiredStaff: slot.requiredStaff,
    gap: slot.localCoverageGap,
    candidateReviewNeeded: slot.localCoverageGap > 0,
    canFillAutomatically: false,
    canAssign: false,
    notes: [
      "Gap matching is informational only.",
      "No auto-fill exists.",
      "No employee assignment exists.",
    ],
  }));

  return {
    localOnly: true,
    dryRunOnly: true,
    matchCount: matches.length,
    totalGap: matches.reduce((sum, match) => sum + match.gap, 0),
    automaticFillEnabled: false,
    assignmentEnabled: false,
    matches,
  };
}
