export type PersistenceReadinessPreflightStatus =
  | "not_ready_for_real_persistence"
  | "ready_for_codex_review_only";

export interface PersistenceReadinessPreflightCheck {
  id: string;
  label: string;
  passed: boolean;
  requiredBeforeRealPersistence: boolean;
  notes: readonly string[];
}

export interface PersistenceReadinessPreflightReport {
  localOnly: true;
  dryRunOnly: true;
  status: PersistenceReadinessPreflightStatus;
  readyForCodexReview: boolean;
  readyForRealPersistence: false;
  readyForFirebaseWrite: false;
  readyForAssignments: false;
  readyForPublish: false;
  checks: readonly PersistenceReadinessPreflightCheck[];
}
