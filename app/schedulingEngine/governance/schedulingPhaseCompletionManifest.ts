export type SchedulingPhaseCompletionStatus =
  | "complete_reviewed"
  | "complete_pending_review"
  | "cleanup_only";

export interface SchedulingPhaseCompletionManifestItem {
  phaseRange: string;
  title: string;
  status: SchedulingPhaseCompletionStatus;
  localOnlyOrDryRunOnly: true;
  behaviorChangeAllowed: false;
  notes: readonly string[];
}

export interface SchedulingPhaseCompletionManifest {
  generatedBy: "phase_73_84_cleanup";
  cleanupOnly: true;
  reviewRequiredBeforeBehavior: true;
  items: readonly SchedulingPhaseCompletionManifestItem[];
}

export function buildSchedulingPhaseCompletionManifest(): SchedulingPhaseCompletionManifest {
  return {
    generatedBy: "phase_73_84_cleanup",
    cleanupOnly: true,
    reviewRequiredBeforeBehavior: true,
    items: [
      {
        phaseRange: "26-32",
        title: "Local Coverage UX + Firebase Design Only",
        status: "complete_reviewed",
        localOnlyOrDryRunOnly: true,
        behaviorChangeAllowed: false,
        notes: ["Previously reviewed safe.", "No Firebase writes."],
      },
      {
        phaseRange: "33-42",
        title: "Safe Persistence Prep + Manual Planning Local Draft Prep",
        status: "complete_reviewed",
        localOnlyOrDryRunOnly: true,
        behaviorChangeAllowed: false,
        notes: ["Previously reviewed safe.", "No assignments or persistence execution."],
      },
      {
        phaseRange: "43-60",
        title: "Publish Safety + Auto Scheduler Dry-run + Governance",
        status: "complete_pending_review",
        localOnlyOrDryRunOnly: true,
        behaviorChangeAllowed: false,
        notes: ["Pending review after latest cleanup.", "No publish or scheduler execution."],
      },
      {
        phaseRange: "61-84",
        title: "Cleanup and Folder Consolidation",
        status: "cleanup_only",
        localOnlyOrDryRunOnly: true,
        behaviorChangeAllowed: false,
        notes: ["Organization only.", "No product behavior change."],
      },
    ],
  };
}
