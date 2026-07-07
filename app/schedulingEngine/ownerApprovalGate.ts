export type OwnerApprovalGateStatus =
  | "blocked"
  | "not_requested"
  | "ready_for_owner_review"
  | "owner_approved_for_next_sprint";

export interface OwnerApprovalGateItem {
  id: string;
  label: string;
  status: OwnerApprovalGateStatus;
  required: boolean;
  ownerActionEnabled: false;
  notes: string[];
}

export interface OwnerApprovalGateChecklist {
  localOnly: true;
  approvalActionsEnabled: false;
  firebaseWritesAllowed: false;
  items: OwnerApprovalGateItem[];
}

export function buildOwnerApprovalGateChecklist(): OwnerApprovalGateChecklist {
  return {
    localOnly: true,
    approvalActionsEnabled: false,
    firebaseWritesAllowed: false,
    items: [
      {
        id: "coverage-targets",
        label: "Coverage targets reviewed",
        status: "blocked",
        required: true,
        ownerActionEnabled: false,
        notes: [
          "Coverage targets are placeholders.",
          "Owner approval action is not implemented yet.",
        ],
      },
      {
        id: "candidate-review",
        label: "Candidate review completed",
        status: "ready_for_owner_review",
        required: true,
        ownerActionEnabled: false,
        notes: [
          "Candidate matrix is informational only.",
          "No assignment can be created.",
        ],
      },
      {
        id: "guardrails",
        label: "Decision guardrails accepted",
        status: "ready_for_owner_review",
        required: true,
        ownerActionEnabled: false,
        notes: [
          "Guardrails block assignment, Firebase, publish, and auto-scheduling.",
        ],
      },
      {
        id: "workspace",
        label: "Manual workspace reviewed",
        status: "blocked",
        required: true,
        ownerActionEnabled: false,
        notes: [
          "Workspace slots are empty because coverage targets are missing.",
        ],
      },
    ],
  };
}

export function summarizeOwnerApprovalGateChecklist(
  checklist: OwnerApprovalGateChecklist = buildOwnerApprovalGateChecklist(),
): {
  total: number;
  required: number;
  blocked: number;
  readyForOwnerReview: number;
  approvalActionsEnabled: false;
} {
  return {
    total: checklist.items.length,
    required: checklist.items.filter((item) => item.required).length,
    blocked: checklist.items.filter((item) => item.status === "blocked").length,
    readyForOwnerReview: checklist.items.filter((item) => item.status === "ready_for_owner_review").length,
    approvalActionsEnabled: false,
  };
}
