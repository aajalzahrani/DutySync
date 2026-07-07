import {
  assertEmulatorDraftIoNoProductionPaths,
  buildClosedEmulatorDraftIoExecutionOverride,
  buildEmulatorDraftIoCollectionContract,
  buildEmulatorDraftIoExecutionGuardDecision,
  buildEmulatorDraftIoPayloadPreview,
  buildEmulatorDraftVersionStorageContract,
  createDraftInEmulatorOnly,
  createDraftVersionInEmulatorOnly,
  listDraftsFromEmulatorOnly,
  readDraftFromEmulatorOnly,
  summarizeEmulatorDraftIoExecution,
} from "./emulatorDraftIoExecution";
import {
  buildProductionDraftSaveGuardDecision,
  buildProductionDraftSaveRequirements,
  summarizeProductionDraftSaveDesign,
} from "./productionDraftSaveDesign";
import {
  buildOwnerDraftReadQueryContract,
  buildOwnerDraftVersionReadContract,
  summarizeOwnerDraftReadDesign,
} from "./ownerDraftReadDesign";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Emulator IO and production design smoke test failed: ${message}`);
  }
}

export async function runEmulatorIoProductionDesignSmokeTest(): Promise<void> {
  const closedOverride = buildClosedEmulatorDraftIoExecutionOverride();
  const guard = buildEmulatorDraftIoExecutionGuardDecision(closedOverride);

  assertEmulatorDraftIoNoProductionPaths(guard);

  assert(guard.emulatorOnly, "Guard should be emulator-only.");
  assert(guard.guardClosedByDefault, "Guard should be closed by default.");
  assert(!guard.canCreate, "Create should be disabled by default.");
  assert(!guard.canRead, "Read should be disabled by default.");
  assert(!guard.canList, "List should be disabled by default.");
  assert(!guard.canVersion, "Version should be disabled by default.");
  assert(!guard.canProductionWrite, "Production write should be disabled.");
  assert(!guard.canProductionRead, "Production read should be disabled.");
  assert(!guard.canShowSaveButton, "Save button should be disabled.");
  assert(!guard.canApprove, "Approval should be disabled.");
  assert(!guard.canCreateAssignments, "Assignments should be disabled.");
  assert(!guard.canMutateWorkspace, "Workspace mutation should be disabled.");
  assert(!guard.canPublish, "Publish should be disabled.");

  const collection = buildEmulatorDraftIoCollectionContract();

  assert(collection.collectionName === "schedulingV1_manualPlanningDrafts", "Collection should be manual planning drafts.");
  assert(collection.forbiddenCollectionName === "schedulingV1_employees", "Forbidden employees collection should be documented.");
  assert(collection.ownerScoped, "Owner scope should be required.");
  assert(collection.statusScoped, "Status scope should be required.");
  const versionStorage = buildEmulatorDraftVersionStorageContract();
  assert(versionStorage.versionSubcollection === "versions", "Version storage should use versions subcollection.");
  assert(versionStorage.versionDocIdShape === "v{number}", "Version document ID shape should be deterministic.");
  assert(!versionStorage.productionWriteEnabled, "Version storage should not enable production write.");
  assert(!versionStorage.productionReadEnabled, "Version storage should not enable production read.");
  assert(!collection.productionAccess, "Production access should be disabled.");

  const payload = buildEmulatorDraftIoPayloadPreview();

  assert(typeof payload.draftId === "string", "Draft ID should be string.");
  assert(typeof payload.ownerUid === "string", "Owner UID should be string.");
  assert(payload.status === "draft_review", "Status should be draft_review.");
  assert(payload.schemaVersion === 1, "Schema version should be 1.");
  assert(payload.payloadPreviewOnly, "Payload should be preview-only.");

  const create = await createDraftInEmulatorOnly(null);
  const read = await readDraftFromEmulatorOnly(null);
  const list = await listDraftsFromEmulatorOnly(null);
  const version = await createDraftVersionInEmulatorOnly(null);

  assert(create.blocked, "Create should be blocked without explicit emulator override and db.");
  assert(!create.attempted, "Create should not be attempted by default.");
  assert(!create.succeeded, "Create should not succeed by default.");

  assert(read.blocked, "Read should be blocked without explicit emulator override and db.");
  assert(!read.attempted, "Read should not be attempted by default.");
  assert(!read.succeeded, "Read should not succeed by default.");

  assert(list.blocked, "List should be blocked without explicit emulator override and db.");
  assert(!list.attempted, "List should not be attempted by default.");
  assert(!list.succeeded, "List should not succeed by default.");

  assert(version.blocked, "Version should be blocked without explicit emulator override and db.");
  assert(!version.attempted, "Version should not be attempted by default.");
  assert(!version.succeeded, "Version should not succeed by default.");

  const emulatorSummary = summarizeEmulatorDraftIoExecution();

  assert(emulatorSummary.localOnly, "Emulator summary should be local-only.");
  assert(emulatorSummary.emulatorOnly, "Emulator summary should be emulator-only.");
  assert(emulatorSummary.readyForCodexReview, "Emulator summary should be ready for Codex review.");
  assert(emulatorSummary.defaultClosed, "Emulator summary should be closed by default.");
  assert(!emulatorSummary.readyForProductionWrite, "Production write should not be ready.");
  assert(!emulatorSummary.readyForProductionRead, "Production read should not be ready.");
  assert(!emulatorSummary.readyForVisibleSaveButton, "Save button should not be ready.");
  assert(!emulatorSummary.readyForApproval, "Approval should not be ready.");
  assert(!emulatorSummary.readyForAssignments, "Assignments should not be ready.");
  assert(!emulatorSummary.readyForWorkspaceMutation, "Workspace mutation should not be ready.");
  assert(!emulatorSummary.readyForPublish, "Publish should not be ready.");

  const requirements = buildProductionDraftSaveRequirements();

  assert(requirements.length >= 5, "Production save requirements should be listed.");
  assert(requirements.every((item) => item.requiredBeforeProductionWrite), "Every production requirement should be required.");
  assert(requirements.every((item) => !item.satisfiedInThisPhase), "Production requirements should not be satisfied in this phase.");

  const productionGuard = buildProductionDraftSaveGuardDecision();

  assert(productionGuard.designOnly, "Production guard should be design-only.");
  assert(productionGuard.guardClosed, "Production guard should be closed.");
  assert(!productionGuard.canWriteProductionDraft, "Production write should be disabled.");
  assert(!productionGuard.canReadProductionDraft, "Production read should be disabled.");
  assert(!productionGuard.canShowSaveButton, "Save button should be disabled.");
  assert(!productionGuard.canApprove, "Approval should be disabled.");
  assert(!productionGuard.canWriteAudit, "Audit write should be disabled.");
  assert(!productionGuard.canExecuteRollback, "Rollback should be disabled.");
  assert(!productionGuard.canCreateAssignments, "Assignments should be disabled.");
  assert(!productionGuard.canMutateWorkspace, "Workspace mutation should be disabled.");
  assert(!productionGuard.canPublish, "Publish should be disabled.");

  const productionSummary = summarizeProductionDraftSaveDesign();

  assert(productionSummary.designOnly, "Production save summary should be design-only.");
  assert(productionSummary.readyForCodexReview, "Production save design should be ready for Codex review.");
  assert(!productionSummary.readyForProductionWrite, "Production save should not be ready.");
  assert(!productionSummary.readyForProductionRead, "Production read should not be ready.");
  assert(!productionSummary.readyForSaveButton, "Save button should not be ready.");
  assert(!productionSummary.readyForApproval, "Approval should not be ready.");
  assert(!productionSummary.readyForAssignments, "Assignments should not be ready.");
  assert(!productionSummary.readyForWorkspaceMutation, "Workspace mutation should not be ready.");
  assert(!productionSummary.readyForPublish, "Publish should not be ready.");

  const queryContract = buildOwnerDraftReadQueryContract();

  assert(queryContract.designOnly, "Owner read query should be design-only.");
  assert(queryContract.collectionName === "schedulingV1_manualPlanningDrafts", "Owner read should target draft collection.");
  assert(queryContract.ownerUidFilterRequired, "Owner UID filter should be required.");
  assert(queryContract.statusFilterRequired, "Status filter should be required.");
  assert(queryContract.limitRequired, "Limit should be required.");
  assert(queryContract.orderByRequiredBeforeProduction, "OrderBy should be required before production.");
  assert(!queryContract.productionReadEnabled, "Production read should be disabled.");

  const versionContract = buildOwnerDraftVersionReadContract();

  assert(versionContract.designOnly, "Version read should be design-only.");
  assert(versionContract.versionReadRequiredBeforeApproval, "Version read should be required before approval.");
  assert(!versionContract.versionReadEnabled, "Version read should be disabled.");
  assert(!versionContract.approvalEnabled, "Approval should be disabled.");
  assert(!versionContract.publishEnabled, "Publish should be disabled.");

  const ownerReadSummary = summarizeOwnerDraftReadDesign();

  assert(ownerReadSummary.designOnly, "Owner read summary should be design-only.");
  assert(ownerReadSummary.readyForCodexReview, "Owner read design should be ready for Codex review.");
  assert(!ownerReadSummary.readyForProductionRead, "Owner read should not be production-ready.");
  assert(!ownerReadSummary.readyForApproval, "Approval should not be ready.");
  assert(!ownerReadSummary.readyForProductionWrite, "Production write should not be ready.");
  assert(!ownerReadSummary.readyForPublish, "Publish should not be ready.");
}


