export interface SchedulingNoGoMatrixItem {
  id: string;
  label: string;
  blocked: true;
  requiresSeparateReview: true;
  notes: readonly string[];
}

export interface SchedulingNoGoMatrix {
  cleanupOnly: true;
  allBlocked: boolean;
  items: readonly SchedulingNoGoMatrixItem[];
}

export function buildSchedulingNoGoMatrix(): SchedulingNoGoMatrix {
  const items: SchedulingNoGoMatrixItem[] = [
    {
      id: "firebase-writes",
      label: "Real Firebase writes",
      blocked: true,
      requiresSeparateReview: true,
      notes: ["No scheduling Firebase writes are approved."],
    },
    {
      id: "assignments",
      label: "Assignment draft or employee assignment",
      blocked: true,
      requiresSeparateReview: true,
      notes: ["No assignment path is approved."],
    },
    {
      id: "employee-selection",
      label: "Employee selection",
      blocked: true,
      requiresSeparateReview: true,
      notes: ["Candidate previews must remain non-selectable."],
    },
    {
      id: "workspace-mutation",
      label: "Workspace mutation",
      blocked: true,
      requiresSeparateReview: true,
      notes: ["No schedule/workspace mutation is approved."],
    },
    {
      id: "publish-execution",
      label: "Publish execution",
      blocked: true,
      requiresSeparateReview: true,
      notes: ["Publish remains dry-run/contract only."],
    },
    {
      id: "auto-scheduler-execution",
      label: "Auto-scheduler execution",
      blocked: true,
      requiresSeparateReview: true,
      notes: ["Scheduler remains dry-run/contract only."],
    },
    {
      id: "owner-approval-action",
      label: "Owner approval action",
      blocked: true,
      requiresSeparateReview: true,
      notes: ["Owner review requirements are not actions."],
    },
  ];

  return {
    cleanupOnly: true,
    allBlocked: items.every((item) => item.blocked),
    items,
  };
}
