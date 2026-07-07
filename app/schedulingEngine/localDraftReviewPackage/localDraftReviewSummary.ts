import { buildLocalDraftExportPreview } from "./localDraftExportPreview";
import { buildLocalDraftReviewChecklist } from "./localDraftReviewChecklist";
import { buildLocalDraftReviewPackage } from "./localDraftReviewPackageBuilder";

export interface LocalDraftReviewSummary {
  localOnly: true;
  dryRunOnly: true;
  reviewOnly: true;
  readyForLocalReview: boolean;
  readyForRealSave: false;
  readyForAssignments: false;
  readyForPublish: false;
  sectionCount: number;
  checklistPassedCount: number;
  checklistTotalCount: number;
  jsonPreviewLength: number;
  summaryLines: readonly string[];
  checklistLines: readonly string[];
}

export function summarizeLocalDraftReviewPackage(): LocalDraftReviewSummary {
  const reviewPackage = buildLocalDraftReviewPackage();
  const checklist = buildLocalDraftReviewChecklist();
  const exportPreview = buildLocalDraftExportPreview();
  const checklistPassedCount = checklist.items.filter((item) => item.passed).length;

  return {
    localOnly: true,
    dryRunOnly: true,
    reviewOnly: true,
    readyForLocalReview: reviewPackage.readyForLocalReview && checklist.readyForLocalReview,
    readyForRealSave: false,
    readyForAssignments: false,
    readyForPublish: false,
    sectionCount: reviewPackage.sections.length,
    checklistPassedCount,
    checklistTotalCount: checklist.items.length,
    jsonPreviewLength: exportPreview.jsonPreview.length,
    summaryLines: [
      `Review sections: ${reviewPackage.sections.length}`,
      `Checklist passed: ${checklistPassedCount}/${checklist.items.length}`,
      `JSON preview length: ${exportPreview.jsonPreview.length}`,
      "Review package is local-only.",
      "Export is a JSON preview string only; no file is written.",
      "Real save, assignments, and publish remain disabled.",
    ],
    checklistLines: checklist.items.map((item) => `${item.passed ? "PASS" : "FAIL"}: ${item.label}`),
  };
}
