import { buildAutoSchedulerCandidateRankingPreview } from "./autoSchedulerCandidateRankingPreview";

export interface AutoSchedulerDraftGeneratorBlocker {
  dryRunOnly: true;
  generatorBlocked: true;
  scheduleGenerationEnabled: false;
  assignmentDraftCreationEnabled: false;
  workspaceMutationEnabled: false;
  firebaseWriteEnabled: false;
  publishEnabled: false;
  canGenerateDraft: false;
  canPersistDraft: false;
  canAssignEmployees: false;
  blockerLines: readonly string[];
}

export function buildAutoSchedulerDraftGeneratorBlocker(): AutoSchedulerDraftGeneratorBlocker {
  const ranking = buildAutoSchedulerCandidateRankingPreview();

  return {
    dryRunOnly: true,
    generatorBlocked: true,
    scheduleGenerationEnabled: false,
    assignmentDraftCreationEnabled: false,
    workspaceMutationEnabled: false,
    firebaseWriteEnabled: false,
    publishEnabled: false,
    canGenerateDraft: false,
    canPersistDraft: false,
    canAssignEmployees: false,
    blockerLines: [
      `Ranked preview items: ${ranking.rankedPreviewCount}`,
      "Draft generator is blocked.",
      "No schedule draft can be generated.",
      "No assignment draft can be created.",
      "No employees can be assigned.",
      "No workspace mutation can occur.",
      "No Firebase write can occur.",
      "No publish path can execute.",
    ],
  };
}
