export interface ControlledDraftDisabledAdapterInterface {
  name: "controlledDraftDisabledAdapter";
  localOnly: true;
  designOnly: true;
  canRead: false;
  canWrite: false;
  canDelete: false;
  canListen: false;
  canRunTransaction: false;
  reason: string;
}

export function createControlledDraftDisabledAdapterInterface(): ControlledDraftDisabledAdapterInterface {
  return {
    name: "controlledDraftDisabledAdapter",
    localOnly: true,
    designOnly: true,
    canRead: false,
    canWrite: false,
    canDelete: false,
    canListen: false,
    canRunTransaction: false,
    reason: "Adapter is design-only. No Firebase SDK import or runtime operation exists.",
  };
}

export function assertControlledDraftAdapterDisabled(
  adapter: ControlledDraftDisabledAdapterInterface,
): true {
  if (adapter.canRead || adapter.canWrite || adapter.canDelete || adapter.canListen || adapter.canRunTransaction) {
    throw new Error("Controlled draft adapter must remain disabled.");
  }

  return true;
}
