export type FirebaseActivationApprovalStatus =
  | "not_requested"
  | "requested"
  | "approved_read_only"
  | "approved_writes"
  | "rejected";

export interface FirebaseActivationApprovalState {
  status: FirebaseActivationApprovalStatus;
  approvedBy: string | null;
  approvedAt: string | null;
  notes: string[];
}

export const DEFAULT_FIREBASE_ACTIVATION_APPROVAL_STATE: FirebaseActivationApprovalState = {
  status: "not_requested",
  approvedBy: null,
  approvedAt: null,
  notes: [
    "Firebase integration is not active.",
    "Read-only integration requires explicit owner approval.",
    "Write integration requires separate explicit owner approval.",
  ],
};

export function canEnableFirebaseReadOnly(
  approval: FirebaseActivationApprovalState = DEFAULT_FIREBASE_ACTIVATION_APPROVAL_STATE,
): boolean {
  return approval.status === "approved_read_only" || approval.status === "approved_writes";
}

export function canEnableFirebaseWrites(
  approval: FirebaseActivationApprovalState = DEFAULT_FIREBASE_ACTIVATION_APPROVAL_STATE,
): boolean {
  return approval.status === "approved_writes";
}

export function createFirebaseReadOnlyApproval(
  approvedBy: string,
  approvedAt: string,
  notes: string[] = [],
): FirebaseActivationApprovalState {
  return {
    status: "approved_read_only",
    approvedBy,
    approvedAt,
    notes,
  };
}
