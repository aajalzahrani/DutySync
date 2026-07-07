export type TrialStep =
  | "idle"
  | "draft_saved"
  | "draft_loaded"
  | "version_created"
  | "owner_review_ready"
  | "publish_simulated";

export interface RealisticTrialDraft {
  draftId: string;
  ownerUid: string;
  ownerEmail: string;
  status: "trial_draft";
  schemaVersion: 1;
  createdAt: string;
  updatedAt: string;
  source: "realistic_owner_trial_mode";
  localOnly: true;
  productionWrite: false;
  productionRead: false;
  realPublish: false;
  placements: readonly TrialPlacement[];
  validation: TrialValidationSummary;
}

export interface TrialPlacement {
  id: string;
  employeeId: string;
  employeeName: string;
  date: string;
  shift: "Day" | "Night" | "Admin";
  area: string;
  status: "trial";
}

export interface TrialValidationSummary {
  conflictCount: number;
  warningCount: number;
  isPublishReady: boolean;
  messages: readonly string[];
}

export interface TrialVersion {
  versionId: string;
  draftId: string;
  versionNumber: number;
  createdAt: string;
  localOnly: true;
  productionWrite: false;
  notes: string;
}

export interface TrialOwnerReview {
  reviewId: string;
  draftId: string;
  readyForOwnerReview: boolean;
  canApprove: false;
  canReject: false;
  canPublish: false;
  summaryLines: readonly string[];
}

export interface TrialPublishSimulation {
  simulationId: string;
  draftId: string;
  simulatedAt: string;
  localOnly: true;
  productionWrite: false;
  productionRead: false;
  realPublish: false;
  currentScheduleMutation: false;
  assignmentCreation: false;
  workspaceMutation: false;
  changedSlotCount: number;
  blockedReason: string;
  resultLines: readonly string[];
}

export interface RealisticOwnerTrialState {
  step: TrialStep;
  savedDraft: RealisticTrialDraft | null;
  loadedDraft: RealisticTrialDraft | null;
  versions: readonly TrialVersion[];
  ownerReview: TrialOwnerReview | null;
  publishSimulation: TrialPublishSimulation | null;
  actionLog: readonly string[];
}
