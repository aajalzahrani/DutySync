export const EMULATOR_DRAFT_COLLECTION_NAME = "schedulingV1_manualPlanningDrafts" as const;
export const FORBIDDEN_SCHEDULING_EMPLOYEES_COLLECTION = "schedulingV1_employees" as const;

export interface EmulatorDraftCollectionPathContract {
  collectionName: typeof EMULATOR_DRAFT_COLLECTION_NAME;
  forbiddenEmployeeCollection: typeof FORBIDDEN_SCHEDULING_EMPLOYEES_COLLECTION;
  ownerScoped: true;
  statusScoped: true;
  productionCollectionAccessEnabled: false;
}

export function buildEmulatorDraftCollectionPathContract(): EmulatorDraftCollectionPathContract {
  return {
    collectionName: EMULATOR_DRAFT_COLLECTION_NAME,
    forbiddenEmployeeCollection: FORBIDDEN_SCHEDULING_EMPLOYEES_COLLECTION,
    ownerScoped: true,
    statusScoped: true,
    productionCollectionAccessEnabled: false,
  };
}
