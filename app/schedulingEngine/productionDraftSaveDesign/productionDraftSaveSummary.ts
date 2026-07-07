import { summarizeEmulatorDraftIoExecution } from "../emulatorDraftIoExecution";
import { buildProductionDraftSaveGuardDecision } from "./productionDraftSaveGuard";
import { buildProductionDraftSaveRequirements } from "./productionDraftSaveRequirements";

export interface ProductionDraftSaveDesignSummary {
  designOnly: true;
  readyForCodexReview: boolean;
  readyForProductionWrite: false;
  readyForProductionRead: false;
  readyForSaveButton: false;
  readyForApproval: false;
  readyForAssignments: false;
  readyForWorkspaceMutation: false;
  readyForPublish: false;
  requirementCount: number;
  summaryLines: readonly string[];
  requirementLines: readonly string[];
}

export function summarizeProductionDraftSaveDesign(): ProductionDraftSaveDesignSummary {
  const emulator = summarizeEmulatorDraftIoExecution();
  const guard = buildProductionDraftSaveGuardDecision();
  const requirements = buildProductionDraftSaveRequirements();

  return {
    designOnly: true,
    readyForCodexReview: emulator.readyForCodexReview && guard.guardClosed,
    readyForProductionWrite: false,
    readyForProductionRead: false,
    readyForSaveButton: false,
    readyForApproval: false,
    readyForAssignments: false,
    readyForWorkspaceMutation: false,
    readyForPublish: false,
    requirementCount: requirements.length,
    summaryLines: [
      `Emulator IO design ready: ${emulator.readyForCodexReview ? "yes" : "no"}`,
      `Production save guard closed: ${guard.guardClosed}`,
      `Requirements before production write: ${requirements.length}`,
      "Production draft save remains design-only.",
      "No production write/read, Save button, approval, assignments, workspace mutation, or publish is enabled.",
    ],
    requirementLines: requirements.map((item) => `${item.label}: required, not satisfied in this phase`),
  };
}
