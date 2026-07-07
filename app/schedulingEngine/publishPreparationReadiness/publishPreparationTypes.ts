export type PublishPreparationStatus =
  | "draft_not_publishable"
  | "diff_preview_ready"
  | "publish_blocked";

export interface PublishDiffPreviewItem {
  id: string;
  dateIso: string;
  shiftName: string;
  changeType: "add_preview" | "remove_preview" | "unchanged_preview";
  localOnly: true;
  fromProductionSchedule: false;
  mutatesWorkspace: false;
}

export interface PublishPreparationReadiness {
  localOnly: true;
  dryRunOnly: true;
  status: PublishPreparationStatus;
  readyForDiffReview: boolean;
  readyForRealPublish: false;
  readyForWorkspaceMutation: false;
  readyForAssignments: false;
  firebaseWriteEnabled: false;
  publishExecutionEnabled: false;
}
