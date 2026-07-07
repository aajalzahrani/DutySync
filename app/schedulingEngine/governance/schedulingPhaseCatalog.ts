export type SchedulingPhaseCatalogStatus =
  | "completed_preview_only"
  | "completed_design_only"
  | "completed_dry_run_only"
  | "review_required";

export interface SchedulingPhaseCatalogItem {
  id: string;
  phaseRange: string;
  title: string;
  status: SchedulingPhaseCatalogStatus;
  behaviorChangeAllowed: false;
  firebaseAllowed: false;
  assignmentsAllowed: false;
  workspaceMutationAllowed: false;
  publishAllowed: false;
  autoSchedulerExecutionAllowed: false;
  notes: readonly string[];
}

export interface SchedulingPhaseCatalog {
  localOnly: true;
  reviewRequiredNow: true;
  items: readonly SchedulingPhaseCatalogItem[];
}

export function buildSchedulingPhaseCatalog(): SchedulingPhaseCatalog {
  return {
    localOnly: true,
    reviewRequiredNow: true,
    items: [
      {
        id: "phase-43-47",
        phaseRange: "43-47",
        title: "Publish Safety Contract + Dry-run Publish Preview",
        status: "completed_dry_run_only",
        behaviorChangeAllowed: false,
        firebaseAllowed: false,
        assignmentsAllowed: false,
        workspaceMutationAllowed: false,
        publishAllowed: false,
        autoSchedulerExecutionAllowed: false,
        notes: ["Contract-only publish safety model.", "No publish execution."],
      },
      {
        id: "phase-48-54",
        phaseRange: "48-54",
        title: "Auto Scheduler Contract + Dry-run Scoring Preview",
        status: "completed_dry_run_only",
        behaviorChangeAllowed: false,
        firebaseAllowed: false,
        assignmentsAllowed: false,
        workspaceMutationAllowed: false,
        publishAllowed: false,
        autoSchedulerExecutionAllowed: false,
        notes: ["Contract-only scheduler preview.", "No schedule generation."],
      },
      {
        id: "phase-55-60",
        phaseRange: "55-60",
        title: "Phase Governance + Consolidation Readiness",
        status: "review_required",
        behaviorChangeAllowed: false,
        firebaseAllowed: false,
        assignmentsAllowed: false,
        workspaceMutationAllowed: false,
        publishAllowed: false,
        autoSchedulerExecutionAllowed: false,
        notes: ["Batch closeout and review gate.", "No product behavior changes."],
      },
    ],
  };
}
