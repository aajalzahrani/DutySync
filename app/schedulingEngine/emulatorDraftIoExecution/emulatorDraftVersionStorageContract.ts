export const EMULATOR_DRAFT_VERSION_SUBCOLLECTION = "versions" as const;

export interface EmulatorDraftVersionStorageContract {
  emulatorOnly: true;
  designFinalizedForEmulatorTests: true;
  parentCollection: "schedulingV1_manualPlanningDrafts";
  versionSubcollection: typeof EMULATOR_DRAFT_VERSION_SUBCOLLECTION;
  versionDocIdShape: "v{number}";
  productionWriteEnabled: false;
  productionReadEnabled: false;
  notes: readonly string[];
}

export function buildEmulatorDraftVersionStorageContract(): EmulatorDraftVersionStorageContract {
  return {
    emulatorOnly: true,
    designFinalizedForEmulatorTests: true,
    parentCollection: "schedulingV1_manualPlanningDrafts",
    versionSubcollection: EMULATOR_DRAFT_VERSION_SUBCOLLECTION,
    versionDocIdShape: "v{number}",
    productionWriteEnabled: false,
    productionReadEnabled: false,
    notes: [
      "Draft versions are stored under each draft document in a versions subcollection for emulator tests.",
      "This does not enable production reads or writes.",
      "Approval, publish, assignments, and workspace mutation remain disabled.",
    ],
  };
}
