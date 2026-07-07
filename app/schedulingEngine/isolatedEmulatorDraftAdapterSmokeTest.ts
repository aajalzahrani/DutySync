import {
  assertEmulatorDraftAdapterGuardClosed,
  buildEmulatorDraftAdapterGuardDecision,
  buildEmulatorDraftCollectionPathContract,
  buildEmulatorDraftCreateRequestPreview,
  buildEmulatorDraftListRequestPreview,
  buildEmulatorDraftReadRequestPreview,
  buildEmulatorDraftVersionRequestPreview,
  createDraftEmulatorOnly,
  createDraftVersionEmulatorOnly,
  describeIsolatedEmulatorDraftAdapter,
  getEmulatorDraftAdapterFlagState,
  listDraftsEmulatorOnly,
  readDraftEmulatorOnly,
  summarizeIsolatedEmulatorDraftAdapter,
} from "./isolatedEmulatorDraftAdapter";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Isolated emulator draft adapter smoke test failed: ${message}`);
  }
}

export function runIsolatedEmulatorDraftAdapterSmokeTest(): void {
  const flags = getEmulatorDraftAdapterFlagState();

  assert(flags.localOnly, "Flags should be local-only.");
  assert(!flags.adapterEnabled, "Adapter should be disabled by default.");
  assert(flags.firebaseSdkImportIsolated, "Firebase SDK import should be isolated.");
  assert(!flags.emulatorWriteEnabled, "Emulator write should be disabled.");
  assert(!flags.emulatorReadEnabled, "Emulator read should be disabled.");
  assert(!flags.emulatorListEnabled, "Emulator list should be disabled.");
  assert(!flags.emulatorVersioningEnabled, "Emulator versioning should be disabled.");
  assert(!flags.productionWriteEnabled, "Production write should be disabled.");
  assert(!flags.productionReadEnabled, "Production read should be disabled.");
  assert(!flags.visibleSaveButtonEnabled, "Visible Save button should be disabled.");
  assert(!flags.approvalEnabled, "Approval should be disabled.");
  assert(!flags.assignmentCreationEnabled, "Assignments should be disabled.");
  assert(!flags.workspaceMutationEnabled, "Workspace mutation should be disabled.");
  assert(!flags.publishEnabled, "Publish should be disabled.");

  const guard = buildEmulatorDraftAdapterGuardDecision();
  assertEmulatorDraftAdapterGuardClosed();

  assert(guard.localOnly, "Guard should be local-only.");
  assert(guard.guardClosed, "Guard should be closed.");
  assert(guard.firebaseSdkImportIsolated, "Guard should acknowledge isolated Firebase import.");
  assert(!guard.canUseEmulatorWrite, "Guard should not allow emulator write.");
  assert(!guard.canUseEmulatorRead, "Guard should not allow emulator read.");
  assert(!guard.canUseEmulatorList, "Guard should not allow emulator list.");
  assert(!guard.canUseEmulatorVersioning, "Guard should not allow emulator versioning.");
  assert(!guard.canUseProductionWrite, "Guard should not allow production write.");
  assert(!guard.canUseProductionRead, "Guard should not allow production read.");
  assert(!guard.canShowSaveButton, "Guard should not allow Save button.");
  assert(!guard.canApprove, "Guard should not allow approval.");
  assert(!guard.canCreateAssignments, "Guard should not allow assignments.");
  assert(!guard.canMutateWorkspace, "Guard should not allow workspace mutation.");
  assert(!guard.canPublish, "Guard should not allow publish.");

  const paths = buildEmulatorDraftCollectionPathContract();

  assert(paths.collectionName === "schedulingV1_manualPlanningDrafts", "Collection must be manual planning drafts.");
  assert(paths.forbiddenEmployeeCollection === "schedulingV1_employees", "Forbidden employees collection should be documented.");
  assert(paths.ownerScoped, "Owner scope should be required.");
  assert(paths.statusScoped, "Status scope should be required.");
  assert(!paths.productionCollectionAccessEnabled, "Production collection access should be disabled.");

  const createRequest = buildEmulatorDraftCreateRequestPreview();
  const readRequest = buildEmulatorDraftReadRequestPreview();
  const listRequest = buildEmulatorDraftListRequestPreview();
  const versionRequest = buildEmulatorDraftVersionRequestPreview();

  assert(createRequest.collectionName === "schedulingV1_manualPlanningDrafts", "Create request should target draft collection.");
  assert(readRequest.operation === "read", "Read request operation should be read.");
  assert(listRequest.operation === "list", "List request operation should be list.");
  assert(versionRequest.operation === "version", "Version request operation should be version.");
  assert(typeof createRequest.draftId === "string", "Draft ID should be string.");
  assert(typeof createRequest.ownerUid === "string", "Owner UID should be string.");
  assert(createRequest.payloadPreviewOnly, "Payload should be preview-only.");

  const adapter = describeIsolatedEmulatorDraftAdapter();

  assert(adapter.firebaseSdkImportIsolated, "Adapter should isolate Firebase SDK import.");
  assert(!adapter.adapterEnabled, "Adapter should be disabled.");
  assert(!adapter.emulatorWriteEnabled, "Adapter should not write emulator.");
  assert(!adapter.emulatorReadEnabled, "Adapter should not read emulator.");
  assert(!adapter.emulatorListEnabled, "Adapter should not list emulator.");
  assert(!adapter.productionWriteEnabled, "Adapter should not write production.");
  assert(!adapter.productionReadEnabled, "Adapter should not read production.");
  assert(!adapter.assignmentsEnabled, "Adapter should not create assignments.");
  assert(!adapter.publishEnabled, "Adapter should not publish.");

  const create = createDraftEmulatorOnly();
  const read = readDraftEmulatorOnly();
  const list = listDraftsEmulatorOnly();
  const version = createDraftVersionEmulatorOnly();

  assert(create.localOnly, "Create should be local-only result.");
  assert(create.emulatorOnly, "Create should be emulator-only boundary.");
  assert(!create.productionWrite, "Create should not production write.");
  assert(!create.productionRead, "Create should not production read.");
  assert(!create.attempted, "Create should not be attempted.");
  assert(!create.succeeded, "Create should not succeed.");
  assert(create.status === "blocked", "Create should be blocked.");

  assert(!read.attempted, "Read should not be attempted.");
  assert(!read.succeeded, "Read should not succeed.");
  assert(read.status === "blocked", "Read should be blocked.");

  assert(!list.attempted, "List should not be attempted.");
  assert(!list.succeeded, "List should not succeed.");
  assert(list.status === "blocked", "List should be blocked.");

  assert(!version.attempted, "Version should not be attempted.");
  assert(!version.succeeded, "Version should not succeed.");
  assert(version.status === "blocked", "Version should be blocked.");

  const summary = summarizeIsolatedEmulatorDraftAdapter();

  assert(summary.localOnly, "Summary should be local-only.");
  assert(summary.emulatorOnly, "Summary should be emulator-only boundary.");
  assert(summary.readyForCodexReview, "Summary should be ready for Codex review.");
  assert(!summary.readyForRealEmulatorWrite, "Summary should not allow real emulator write.");
  assert(!summary.readyForProductionWrite, "Summary should not allow production write.");
  assert(!summary.readyForProductionRead, "Summary should not allow production read.");
  assert(!summary.readyForVisibleSaveButton, "Summary should not allow visible Save button.");
  assert(!summary.readyForApproval, "Summary should not allow approval.");
  assert(!summary.readyForAssignments, "Summary should not allow assignments.");
  assert(!summary.readyForWorkspaceMutation, "Summary should not allow workspace mutation.");
  assert(!summary.readyForPublish, "Summary should not allow publish.");
}
