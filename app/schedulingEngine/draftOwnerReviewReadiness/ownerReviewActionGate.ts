export interface OwnerReviewActionGate {
  localOnly: true;
  gateOnly: true;
  approveEnabled: false;
  rejectEnabled: false;
  saveEnabled: false;
  publishEnabled: false;
  assignmentCreationEnabled: false;
  firebaseWriteEnabled: false;
  gateLines: readonly string[];
}

export function buildOwnerReviewActionGate(): OwnerReviewActionGate {
  return {
    localOnly: true,
    gateOnly: true,
    approveEnabled: false,
    rejectEnabled: false,
    saveEnabled: false,
    publishEnabled: false,
    assignmentCreationEnabled: false,
    firebaseWriteEnabled: false,
    gateLines: [
      "Owner review actions are planned but disabled.",
      "Approve and reject actions do not exist yet.",
      "Save and publish remain disabled.",
      "Assignments remain disabled.",
    ],
  };
}
