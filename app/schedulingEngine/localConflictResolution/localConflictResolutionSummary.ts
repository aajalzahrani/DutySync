import {
  applyFirstLocalResolutionPreview,
  buildLocalConflictResolutionPreview,
} from "./localConflictResolutionPreview";

export interface LocalConflictResolutionSummary {
  localOnly: true;
  dryRunOnly: true;
  issueCount: number;
  actionCount: number;
  actionAppliedLocally: boolean;
  beforeGap: number;
  afterGap: number;
  canCreateAssignment: false;
  canWriteFirebase: false;
  canPublish: false;
  summaryLines: readonly string[];
  issueLines: readonly string[];
  actionLines: readonly string[];
}

export function summarizeLocalConflictResolution(): LocalConflictResolutionSummary {
  const preview = buildLocalConflictResolutionPreview();
  const applied = applyFirstLocalResolutionPreview();

  return {
    localOnly: true,
    dryRunOnly: true,
    issueCount: preview.issueCount,
    actionCount: preview.actionCount,
    actionAppliedLocally: applied.actionAppliedLocally,
    beforeGap: applied.beforeGap,
    afterGap: applied.afterGap,
    canCreateAssignment: false,
    canWriteFirebase: false,
    canPublish: false,
    summaryLines: [
      `Detected issues: ${preview.issueCount}`,
      `Preview actions: ${preview.actionCount}`,
      `Applied locally: ${applied.actionAppliedLocally ? "yes" : "no"}`,
      `Gap before preview action: ${applied.beforeGap}`,
      `Gap after preview action: ${applied.afterGap}`,
      "Resolution actions are local preview only.",
      "No production schedule changes are possible.",
    ],
    issueLines: preview.issues.slice(0, 8).map((issue) => `${issue.severity.toUpperCase()}: ${issue.message}`),
    actionLines: preview.actions.map((action) => `${action.type}: ${action.title}`),
  };
}
