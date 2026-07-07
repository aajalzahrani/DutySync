import { buildSchedulingPreviewBatchChecklist } from "./schedulingPreviewBatchChecklist";
import { buildSchedulingPreviewBatchCloseoutAudit } from "./schedulingPreviewBatchCloseoutAudit";
import { summarizeSchedulingPreviewPanelRegistry } from "./schedulingPreviewPanelRegistry";

export interface SchedulingPreviewBatchReviewModel {
  title: string;
  subtitle: string;
  localOnly: true;
  sprintRange: "23-25";
  readyForCodexReview: boolean;
  reviewRequiredNow: true;
  canProceedWithoutReview: false;
  totalChecklistItems: number;
  passedChecklistItems: number;
  failedChecklistItems: number;
  totalPreviewPanels: number;
  localInputPanels: number;
  safetyLines: readonly string[];
  checklistLines: readonly string[];
  stopLines: readonly string[];
}

export function buildSchedulingPreviewBatchReviewModel(): SchedulingPreviewBatchReviewModel {
  const checklist = buildSchedulingPreviewBatchChecklist();
  const audit = buildSchedulingPreviewBatchCloseoutAudit();
  const registry = summarizeSchedulingPreviewPanelRegistry();

  const passedChecklistItems = checklist.items.filter((item) => item.passed).length;
  const failedChecklistItems = checklist.items.length - passedChecklistItems;

  return {
    title: "Preview Split Batch Review",
    subtitle: "Sprint 23-25 closeout. Stop here and run Codex review before more scheduling work.",
    localOnly: true,
    sprintRange: "23-25",
    readyForCodexReview: checklist.readyForBatchReview && audit.batchSafe,
    reviewRequiredNow: true,
    canProceedWithoutReview: false,
    totalChecklistItems: checklist.items.length,
    passedChecklistItems,
    failedChecklistItems,
    totalPreviewPanels: registry.total,
    localInputPanels: registry.localInputPanels,
    safetyLines: [
      "Feature flag remains disabled by default.",
      "Coverage inputs remain local-only.",
      "No Firebase read/write path exists.",
      "No owner approval action exists.",
      "No assignment or assignment draft exists.",
      "No workspace mutation exists.",
      "No publish path exists.",
      "No auto scheduling exists.",
    ],
    checklistLines: checklist.items.map(
      (item) => `${item.passed ? "PASS" : "FAIL"} - ${item.label}`,
    ),
    stopLines: [
      "Do not start Sprint 26 before Codex review.",
      "Do not add Firebase persistence yet.",
      "Do not add approval actions yet.",
      "Do not add assignment creation yet.",
      "Do not add publish integration yet.",
    ],
  };
}
