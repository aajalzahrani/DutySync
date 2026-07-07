import { buildManualPlanningCandidateReviewNotes } from "./manualPlanningCandidateReviewNotes";
import { buildManualPlanningCoverageGapMatchingReport } from "./manualPlanningCoverageGapMatching";
import { buildManualPlanningIntentionPreview } from "./manualPlanningIntentionPreview";
import { buildManualPlanningLocalDraftQualityChecklist } from "./manualPlanningLocalDraftQuality";
import {
  createManualPlanningLocalDraftPreview,
  summarizeManualPlanningLocalDraft,
} from "./manualPlanningLocalDraftModel";

export interface ManualPlanningLocalReadinessReviewModel {
  title: string;
  subtitle: string;
  localOnly: true;
  dryRunOnly: true;
  readyForLocalReview: boolean;
  readyForAssignment: false;
  readyForPersistence: false;
  readyForPublish: false;
  slotCount: number;
  requiredStaffTotal: number;
  totalGap: number;
  candidateNoteCount: number;
  qualityPassedCount: number;
  qualityTotalCount: number;
  safetyLines: readonly string[];
  intentionLines: readonly string[];
  gapLines: readonly string[];
  candidateLines: readonly string[];
  qualityLines: readonly string[];
}

export function buildManualPlanningLocalReadinessReviewModel(): ManualPlanningLocalReadinessReviewModel {
  const draft = createManualPlanningLocalDraftPreview();
  const summary = summarizeManualPlanningLocalDraft(draft);
  const intention = buildManualPlanningIntentionPreview();
  const gapReport = buildManualPlanningCoverageGapMatchingReport();
  const candidateNotes = buildManualPlanningCandidateReviewNotes();
  const quality = buildManualPlanningLocalDraftQualityChecklist();

  const qualityPassedCount = quality.items.filter((item) => item.passed).length;

  return {
    title: "Manual Planning Local Draft Preparation",
    subtitle: "Preview-only manual planning readiness. No employee selection, assignments, persistence, or publish.",
    localOnly: true,
    dryRunOnly: true,
    readyForLocalReview: quality.readyForLocalReview,
    readyForAssignment: false,
    readyForPersistence: false,
    readyForPublish: false,
    slotCount: summary.slotCount,
    requiredStaffTotal: summary.requiredStaffTotal,
    totalGap: gapReport.totalGap,
    candidateNoteCount: candidateNotes.notes.length,
    qualityPassedCount,
    qualityTotalCount: quality.items.length,
    safetyLines: [
      "No employee selection path exists.",
      "No assignment draft or assignment exists.",
      "No workspace mutation exists.",
      "No Firebase read/write path exists.",
      "No owner approval action exists.",
      "No publish path exists.",
      "No auto scheduling exists.",
    ],
    intentionLines: intention.intentionLines,
    gapLines: gapReport.matches.map((match) => `${match.dateIso} / ${match.shiftName} / gap ${match.gap}`),
    candidateLines: candidateNotes.notes.map((note) => `${note.title}: ${note.body}`),
    qualityLines: quality.items.map((item) => `${item.passed ? "PASS" : "FAIL"} - ${item.label}`),
  };
}
