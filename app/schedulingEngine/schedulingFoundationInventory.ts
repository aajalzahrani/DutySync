export type SchedulingFoundationArea =
  | "types"
  | "profiles"
  | "preferences"
  | "rules"
  | "manual_sandbox"
  | "coverage_targets"
  | "candidate_matrix"
  | "workspace_shell"
  | "decision_guardrails"
  | "governance"
  | "ui_preview"
  | "docs";

export interface SchedulingFoundationInventoryItem {
  area: SchedulingFoundationArea;
  label: string;
  status: "foundation_ready" | "preview_ready" | "blocked_by_design";
  productionEnabled: false;
  firebaseEnabled: false;
  assignmentEnabled: false;
  notes: string[];
}

export interface SchedulingFoundationInventory {
  localOnly: true;
  productionSchedulingEnabled: false;
  firebaseSchedulingEnabled: false;
  assignmentEnabled: false;
  autoSchedulingEnabled: false;
  items: SchedulingFoundationInventoryItem[];
}

export function buildSchedulingFoundationInventory(): SchedulingFoundationInventory {
  return {
    localOnly: true,
    productionSchedulingEnabled: false,
    firebaseSchedulingEnabled: false,
    assignmentEnabled: false,
    autoSchedulingEnabled: false,
    items: [
      {
        area: "types",
        label: "Scheduling V1 type foundation",
        status: "foundation_ready",
        productionEnabled: false,
        firebaseEnabled: false,
        assignmentEnabled: false,
        notes: ["Employee IDs remain strings.", "Religion groups are constrained."],
      },
      {
        area: "profiles",
        label: "Profile review foundation",
        status: "preview_ready",
        productionEnabled: false,
        firebaseEnabled: false,
        assignmentEnabled: false,
        notes: ["Owner-only preview route.", "No operational Firebase store."],
      },
      {
        area: "preferences",
        label: "Preference model and review summary",
        status: "preview_ready",
        productionEnabled: false,
        firebaseEnabled: false,
        assignmentEnabled: false,
        notes: ["Local sample data only.", "No employee writes."],
      },
      {
        area: "rules",
        label: "Rules foundation",
        status: "foundation_ready",
        productionEnabled: false,
        firebaseEnabled: false,
        assignmentEnabled: false,
        notes: ["Coverage targets are disabled by default.", "Ramadan rules are review-only."],
      },
      {
        area: "manual_sandbox",
        label: "Manual planning sandbox",
        status: "preview_ready",
        productionEnabled: false,
        firebaseEnabled: false,
        assignmentEnabled: false,
        notes: ["Sandbox structure only.", "No assignments."],
      },
      {
        area: "coverage_targets",
        label: "Coverage target placeholders",
        status: "blocked_by_design",
        productionEnabled: false,
        firebaseEnabled: false,
        assignmentEnabled: false,
        notes: ["Targets are zero placeholders.", "Owner target entry is not built yet."],
      },
      {
        area: "candidate_matrix",
        label: "Candidate pool and constraint matrix",
        status: "preview_ready",
        productionEnabled: false,
        firebaseEnabled: false,
        assignmentEnabled: false,
        notes: ["Scores are informational.", "No candidate is selected for assignment."],
      },
      {
        area: "workspace_shell",
        label: "Manual planning workspace shell",
        status: "blocked_by_design",
        productionEnabled: false,
        firebaseEnabled: false,
        assignmentEnabled: false,
        notes: ["assignedEmployeeIds stays empty.", "Manual actions are disabled."],
      },
      {
        area: "decision_guardrails",
        label: "Decision guardrails and explanations",
        status: "preview_ready",
        productionEnabled: false,
        firebaseEnabled: false,
        assignmentEnabled: false,
        notes: ["Assignment, Firebase, publishing, and auto-scheduler paths are blocked."],
      },
      {
        area: "governance",
        label: "Governance and owner gates",
        status: "blocked_by_design",
        productionEnabled: false,
        firebaseEnabled: false,
        assignmentEnabled: false,
        notes: ["Go/no-go is NO_GO.", "Approval actions are disabled."],
      },
      {
        area: "ui_preview",
        label: "Owner local preview UI",
        status: "preview_ready",
        productionEnabled: false,
        firebaseEnabled: false,
        assignmentEnabled: false,
        notes: ["Feature flag remains off by default.", "Preview screen remains locked in production."],
      },
      {
        area: "docs",
        label: "Safety documentation",
        status: "foundation_ready",
        productionEnabled: false,
        firebaseEnabled: false,
        assignmentEnabled: false,
        notes: ["Closeout and Codex review docs are included."],
      },
    ],
  };
}

export function summarizeSchedulingFoundationInventory(
  inventory: SchedulingFoundationInventory = buildSchedulingFoundationInventory(),
): {
  total: number;
  foundationReady: number;
  previewReady: number;
  blockedByDesign: number;
  productionEnabled: false;
  firebaseEnabled: false;
  assignmentEnabled: false;
  autoSchedulingEnabled: false;
} {
  return {
    total: inventory.items.length,
    foundationReady: inventory.items.filter((item) => item.status === "foundation_ready").length,
    previewReady: inventory.items.filter((item) => item.status === "preview_ready").length,
    blockedByDesign: inventory.items.filter((item) => item.status === "blocked_by_design").length,
    productionEnabled: false,
    firebaseEnabled: false,
    assignmentEnabled: false,
    autoSchedulingEnabled: false,
  };
}
