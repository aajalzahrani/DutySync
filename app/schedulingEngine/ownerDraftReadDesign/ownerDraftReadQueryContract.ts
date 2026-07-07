export interface OwnerDraftReadQueryContract {
  designOnly: true;
  collectionName: "schedulingV1_manualPlanningDrafts";
  ownerUidFilterRequired: true;
  statusFilterRequired: true;
  limitRequired: true;
  orderByRequiredBeforeProduction: true;
  productionReadEnabled: false;
  queryLines: readonly string[];
}

export function buildOwnerDraftReadQueryContract(): OwnerDraftReadQueryContract {
  return {
    designOnly: true,
    collectionName: "schedulingV1_manualPlanningDrafts",
    ownerUidFilterRequired: true,
    statusFilterRequired: true,
    limitRequired: true,
    orderByRequiredBeforeProduction: true,
    productionReadEnabled: false,
    queryLines: [
      "Future owner draft list must filter by ownerUid.",
      "Future owner draft list must filter by status.",
      "Future owner draft list must use a limit.",
      "Future production list should include stable ordering.",
      "Production read remains disabled.",
    ],
  };
}
