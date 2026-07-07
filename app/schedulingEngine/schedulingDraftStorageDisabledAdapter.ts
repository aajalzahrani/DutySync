import type {
  SchedulingDraftStorageContract,
  SchedulingDraftStorageResult,
} from "./schedulingDraftStorageContract";
import { buildDisabledStorageCapability } from "./schedulingDraftStorageContract";
import type { CoverageTargetDraftPersistenceShape } from "./schedulingPersistenceSchema";

function disabledResult(operation: string): SchedulingDraftStorageResult {
  return {
    ok: false,
    reason: `${operation} is disabled. Phase 30-32 is design-only and must not access Firebase.`,
    designOnly: true,
  };
}

export function createDisabledSchedulingDraftStorageAdapter(): SchedulingDraftStorageContract {
  return {
    capability: buildDisabledStorageCapability(),

    describe(): readonly string[] {
      return [
        "Disabled scheduling draft storage adapter.",
        "No Firebase SDK import.",
        "No reads.",
        "No writes.",
        "No deletes.",
        "No owner approval.",
        "No assignment creation.",
        "No publish path.",
      ];
    },

    async readCoverageDraft(_draftId: string): Promise<SchedulingDraftStorageResult> {
      return disabledResult("readCoverageDraft");
    },

    async writeCoverageDraft(_draft: CoverageTargetDraftPersistenceShape): Promise<SchedulingDraftStorageResult> {
      return disabledResult("writeCoverageDraft");
    },

    async deleteCoverageDraft(_draftId: string): Promise<SchedulingDraftStorageResult> {
      return disabledResult("deleteCoverageDraft");
    },
  };
}
