import type { CoverageTargetDraftPersistenceShape } from "./schedulingPersistenceSchema";

export type SchedulingDraftStorageMode = "disabled_design_only";

export interface SchedulingDraftStorageCapability {
  mode: SchedulingDraftStorageMode;
  designOnly: true;
  readsEnabled: false;
  writesEnabled: false;
  deletesEnabled: false;
  ownerApprovalEnabled: false;
  assignmentCreationEnabled: false;
  publishEnabled: false;
}

export interface SchedulingDraftStorageResult {
  ok: false;
  reason: string;
  designOnly: true;
}

export interface SchedulingDraftStorageContract {
  capability: SchedulingDraftStorageCapability;
  describe(): readonly string[];
  readCoverageDraft(draftId: string): Promise<SchedulingDraftStorageResult>;
  writeCoverageDraft(draft: CoverageTargetDraftPersistenceShape): Promise<SchedulingDraftStorageResult>;
  deleteCoverageDraft(draftId: string): Promise<SchedulingDraftStorageResult>;
}

export function buildDisabledStorageCapability(): SchedulingDraftStorageCapability {
  return {
    mode: "disabled_design_only",
    designOnly: true,
    readsEnabled: false,
    writesEnabled: false,
    deletesEnabled: false,
    ownerApprovalEnabled: false,
    assignmentCreationEnabled: false,
    publishEnabled: false,
  };
}
