import { buildSchedulingDryRunPersistencePayload } from "./schedulingDryRunPersistencePayload";

export interface SchedulingDraftVersioningReadiness {
  dryRunOnly: true;
  versioningModelReady: boolean;
  currentPreviewVersion: number;
  canIncrementVersion: false;
  canPersistVersion: false;
  canRollback: false;
  canReadHistory: false;
  futureRules: readonly string[];
  blockerLines: readonly string[];
}

export function buildSchedulingDraftVersioningReadiness(): SchedulingDraftVersioningReadiness {
  const payload = buildSchedulingDryRunPersistencePayload();

  return {
    dryRunOnly: true,
    versioningModelReady: payload.payload.version >= 1,
    currentPreviewVersion: payload.payload.version,
    canIncrementVersion: false,
    canPersistVersion: false,
    canRollback: false,
    canReadHistory: false,
    futureRules: [
      "Future persisted drafts should be versioned.",
      "Future writes should never overwrite without version awareness.",
      "Future rollback/read-history requires separate review.",
      "Future server timestamps should be introduced only in the real persistence phase.",
    ],
    blockerLines: [
      "No version is persisted in this phase.",
      "No read history exists in this phase.",
      "No rollback exists in this phase.",
      "No Firebase write exists in this phase.",
    ],
  };
}
