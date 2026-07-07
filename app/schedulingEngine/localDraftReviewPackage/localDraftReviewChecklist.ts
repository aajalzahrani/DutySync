import { buildLocalDraftReviewPackage } from "./localDraftReviewPackageBuilder";

export interface LocalDraftReviewChecklistItem {
  id: string;
  label: string;
  passed: boolean;
  blocksRealBehavior: true;
  notes: readonly string[];
}

export interface LocalDraftReviewChecklist {
  localOnly: true;
  dryRunOnly: true;
  readyForLocalReview: boolean;
  readyForRealSave: false;
  readyForAssignments: false;
  readyForPublish: false;
  items: readonly LocalDraftReviewChecklistItem[];
}

export function buildLocalDraftReviewChecklist(): LocalDraftReviewChecklist {
  const reviewPackage = buildLocalDraftReviewPackage();

  const items: LocalDraftReviewChecklistItem[] = [
    {
      id: "package-ready",
      label: "Review package is locally ready",
      passed: reviewPackage.readyForLocalReview,
      blocksRealBehavior: true,
      notes: ["This only allows local review, not real save."],
    },
    {
      id: "real-save-blocked",
      label: "Real save remains blocked",
      passed: !reviewPackage.readyForRealSave,
      blocksRealBehavior: true,
      notes: ["No executable persistence exists."],
    },
    {
      id: "assignments-blocked",
      label: "Assignments remain blocked",
      passed: !reviewPackage.readyForAssignments,
      blocksRealBehavior: true,
      notes: ["No assignment draft or employee assignment exists."],
    },
    {
      id: "publish-blocked",
      label: "Publish remains blocked",
      passed: !reviewPackage.readyForPublish,
      blocksRealBehavior: true,
      notes: ["No publish execution exists."],
    },
  ];

  return {
    localOnly: true,
    dryRunOnly: true,
    readyForLocalReview: items.every((item) => item.passed),
    readyForRealSave: false,
    readyForAssignments: false,
    readyForPublish: false,
    items,
  };
}
