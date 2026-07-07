export interface SchedulingPhaseConsolidationPlanItem {
  id: string;
  title: string;
  recommended: true;
  behaviorChangeAllowed: false;
  filesAffectedPreview: readonly string[];
  notes: readonly string[];
}

export interface SchedulingPhaseConsolidationPlan {
  localOnly: true;
  cleanupOnly: true;
  behaviorChangeAllowed: false;
  recommendedBeforeMoreBehavior: true;
  items: readonly SchedulingPhaseConsolidationPlanItem[];
}

export function buildSchedulingPhaseConsolidationPlan(): SchedulingPhaseConsolidationPlan {
  return {
    localOnly: true,
    cleanupOnly: true,
    behaviorChangeAllowed: false,
    recommendedBeforeMoreBehavior: true,
    items: [
      {
        id: "preview-sections-folder",
        title: "Move phase preview sections into a previewSections folder",
        recommended: true,
        behaviorChangeAllowed: false,
        filesAffectedPreview: [
          "CoverageTargetUxCompletionSection.tsx",
          "SchedulingPersistenceDesignSection.tsx",
          "SchedulingSafePersistencePrepSection.tsx",
          "ManualPlanningLocalReadinessSection.tsx",
          "PublishSafetyDryRunSection.tsx",
          "AutoSchedulerDryRunReadinessSection.tsx",
          "SchedulingPhaseGovernanceCloseoutSection.tsx",
        ],
        notes: ["File organization only.", "No behavior change should occur."],
      },
      {
        id: "engine-subfolders",
        title: "Group schedulingEngine phase files by area",
        recommended: true,
        behaviorChangeAllowed: false,
        filesAffectedPreview: [
          "persistenceDesign",
          "persistencePrep",
          "manualPlanning",
          "publishSafety",
          "autoSchedulerDryRun",
          "governance",
        ],
        notes: ["Folder organization only.", "Keep exports stable."],
      },
      {
        id: "main-preview-screen-slimming",
        title: "Slim SchedulingProfileReviewPreviewScreen",
        recommended: true,
        behaviorChangeAllowed: false,
        filesAffectedPreview: ["SchedulingProfileReviewPreviewScreen.tsx"],
        notes: ["Reduce imports and inline blocks.", "Keep feature gate unchanged."],
      },
      {
        id: "smoke-test-index-cleanup",
        title: "Review smoke test registry names and grouping",
        recommended: true,
        behaviorChangeAllowed: false,
        filesAffectedPreview: ["smokeTestRegistry.ts"],
        notes: ["No test behavior should be removed.", "No duplicate smoke names."],
      },
    ],
  };
}
