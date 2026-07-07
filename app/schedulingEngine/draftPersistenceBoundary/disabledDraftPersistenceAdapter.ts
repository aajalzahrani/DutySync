export interface DisabledDraftPersistenceAdapter {
  name: "disabledDraftPersistenceAdapter";
  localOnly: true;
  dryRunOnly: true;
  canRead: false;
  canWrite: false;
  canDelete: false;
  canList: false;
  reason: string;
}

export function createDisabledDraftPersistenceAdapter(): DisabledDraftPersistenceAdapter {
  return {
    name: "disabledDraftPersistenceAdapter",
    localOnly: true,
    dryRunOnly: true,
    canRead: false,
    canWrite: false,
    canDelete: false,
    canList: false,
    reason: "Persistence adapter is disabled until a separately reviewed Firebase phase.",
  };
}

export function assertDraftPersistenceAdapterDisabled(adapter: DisabledDraftPersistenceAdapter): true {
  if (adapter.canRead || adapter.canWrite || adapter.canDelete || adapter.canList) {
    throw new Error("Draft persistence adapter must remain disabled.");
  }

  return true;
}
