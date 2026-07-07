export type LocalDraftLifecycleStatus =
  | "editing_local"
  | "review_ready_local"
  | "persistence_blocked"
  | "publish_blocked";

export interface LocalDraftLifecycleState {
  id: string;
  status: LocalDraftLifecycleStatus;
  localOnly: true;
  dryRunOnly: true;
  realSaveEnabled: false;
  firebaseReadEnabled: false;
  firebaseWriteEnabled: false;
  assignmentCreationEnabled: false;
  workspaceMutationEnabled: false;
  publishEnabled: false;
  statusLines: readonly string[];
}

export interface LocalDraftLifecycleTransition {
  id: string;
  from: LocalDraftLifecycleStatus;
  to: LocalDraftLifecycleStatus;
  title: string;
  allowedLocally: boolean;
  canExecuteRealSave: false;
  canWriteFirebase: false;
  canCreateAssignments: false;
  canPublish: false;
}
