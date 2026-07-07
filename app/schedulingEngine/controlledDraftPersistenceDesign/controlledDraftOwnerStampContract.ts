export interface ControlledDraftOwnerStampContract {
  localOnly: true;
  designOnly: true;
  ownerUidRequired: true;
  ownerEmailRequired: true;
  createdByRequired: true;
  runtimeAuthReadEnabled: false;
  firebaseWriteEnabled: false;
  ownerLines: readonly string[];
}

export function buildControlledDraftOwnerStampContract(): ControlledDraftOwnerStampContract {
  return {
    localOnly: true,
    designOnly: true,
    ownerUidRequired: true,
    ownerEmailRequired: true,
    createdByRequired: true,
    runtimeAuthReadEnabled: false,
    firebaseWriteEnabled: false,
    ownerLines: [
      "Future draft save must stamp owner UID.",
      "Future draft save must stamp owner email when available.",
      "Future draft save must stamp createdBy metadata.",
      "This phase does not read auth state and does not write Firebase.",
    ],
  };
}
