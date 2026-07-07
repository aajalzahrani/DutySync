import { summarizeIsolatedEmulatorDraftAdapter } from "../isolatedEmulatorDraftAdapter";
import { buildEmulatorDraftIoCollectionContract } from "./emulatorDraftIoCollection";
import {
  buildClosedEmulatorDraftIoExecutionOverride,
  EMULATOR_DRAFT_IO_EXECUTION_FLAGS,
} from "./emulatorDraftIoExecutionFlags";
import { assertEmulatorDraftIoNoProductionPaths, buildEmulatorDraftIoExecutionGuardDecision } from "./emulatorDraftIoExecutionGuard";
import type { EmulatorDraftIoExecutionPlan } from "./emulatorDraftIoExecutionTypes";

export interface EmulatorDraftIoExecutionSummary {
  localOnly: true;
  emulatorOnly: true;
  readyForCodexReview: boolean;
  defaultClosed: true;
  readyForProductionWrite: false;
  readyForProductionRead: false;
  readyForVisibleSaveButton: false;
  readyForApproval: false;
  readyForAssignments: false;
  readyForWorkspaceMutation: false;
  readyForPublish: false;
  plan: EmulatorDraftIoExecutionPlan;
  summaryLines: readonly string[];
}

export function summarizeEmulatorDraftIoExecution(): EmulatorDraftIoExecutionSummary {
  const baseAdapter = summarizeIsolatedEmulatorDraftAdapter();
  const closed = buildClosedEmulatorDraftIoExecutionOverride();
  const guard = buildEmulatorDraftIoExecutionGuardDecision(closed);
  const collection = buildEmulatorDraftIoCollectionContract();

  assertEmulatorDraftIoNoProductionPaths(guard);

  return {
    localOnly: true,
    emulatorOnly: true,
    readyForCodexReview:
      baseAdapter.readyForCodexReview &&
      EMULATOR_DRAFT_IO_EXECUTION_FLAGS.defaultClosed &&
      guard.guardClosedByDefault &&
      collection.collectionName === "schedulingV1_manualPlanningDrafts",
    defaultClosed: true,
    readyForProductionWrite: false,
    readyForProductionRead: false,
    readyForVisibleSaveButton: false,
    readyForApproval: false,
    readyForAssignments: false,
    readyForWorkspaceMutation: false,
    readyForPublish: false,
    plan: {
      localOnly: true,
      emulatorOnly: true,
      productionWrite: false,
      productionRead: false,
      visibleSaveButton: false,
      approval: false,
      assignments: false,
      workspaceMutation: false,
      publish: false,
      operations: ["create", "read", "list", "version"],
    },
    summaryLines: [
      "Emulator IO functions exist but are closed by default.",
      "Explicit test-only override is required for emulator create/read/list/version.",
      `Collection: ${collection.collectionName}`,
      `Forbidden collection: ${collection.forbiddenCollectionName}`,
      `Guard closed by default: ${guard.guardClosedByDefault}`,
      "Production write/read, visible Save button, approval, assignments, workspace mutation, and publish are disabled.",
    ],
  };
}
