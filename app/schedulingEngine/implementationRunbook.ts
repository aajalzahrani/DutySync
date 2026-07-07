export type SchedulingImplementationStage =
  | "foundation"
  | "pre_ui"
  | "hidden_ui"
  | "read_only_data"
  | "guarded_writes"
  | "scheduler_preview"
  | "publish_flow";

export interface SchedulingImplementationRunbookStep {
  stage: SchedulingImplementationStage;
  title: string;
  status: "done" | "in_progress" | "not_started" | "blocked";
  allowed: string[];
  blocked: string[];
  exitCriteria: string[];
}

export const SCHEDULING_IMPLEMENTATION_RUNBOOK: readonly SchedulingImplementationRunbookStep[] = [
  {
    stage: "foundation",
    title: "Foundation, types, mapper, review, validation",
    status: "done",
    allowed: [
      "Types",
      "Pure functions",
      "Local smoke tests",
      "No-op/store contracts",
    ],
    blocked: [
      "Firebase writes",
      "Auto scheduling",
      "Current roster behavior changes",
    ],
    exitCriteria: [
      "npx tsc --noEmit passes",
      "Codex review pass/pass-with-fixes addressed",
    ],
  },
  {
    stage: "pre_ui",
    title: "Pre-UI safety and readiness",
    status: "done",
    allowed: [
      "Runtime guards",
      "Dry-run reports",
      "Readiness reports",
      "Activation checklist",
    ],
    blocked: [
      "Firebase integration",
      "Navigation exposure",
    ],
    exitCriteria: [
      "Dry-run readiness package compiles",
      "Feature flags remain false",
    ],
  },
  {
    stage: "hidden_ui",
    title: "Hidden local UI preview",
    status: "in_progress",
    allowed: [
      "Hidden screen",
      "Local sample data",
      "In-memory controller",
      "Manual preview wrapper",
    ],
    blocked: [
      "App.tsx route exposure",
      "Firebase data loading",
      "Production visibility",
    ],
    exitCriteria: [
      "Hidden UI compiles",
      "No current app behavior changes",
      "Owner approves layout direction",
    ],
  },
  {
    stage: "read_only_data",
    title: "Read-only real data connection",
    status: "not_started",
    allowed: [
      "Read Staff Directory/employees",
      "Read schedulingV1_profiles",
      "No writes",
    ],
    blocked: [
      "Profile writes",
      "Auto profile overwrite",
      "Schedule calculations",
    ],
    exitCriteria: [
      "Read-only adapter reviewed",
      "Rules and collection paths approved",
    ],
  },
  {
    stage: "guarded_writes",
    title: "Guarded profile writes",
    status: "not_started",
    allowed: [
      "Write schedulingV1_profiles only",
      "Validation before save",
      "Admin/Owner/ScheduleOwner only",
    ],
    blocked: [
      "Existing employee collection writes",
      "Roster/schedule publish writes",
    ],
    exitCriteria: [
      "Profile review workflow approved",
      "Write adapter guarded and tested",
    ],
  },
  {
    stage: "scheduler_preview",
    title: "Scheduler preview only",
    status: "not_started",
    allowed: [
      "Local draft generation",
      "Warnings",
      "Analyzer",
    ],
    blocked: [
      "Auto publish",
      "Current roster overwrite",
    ],
    exitCriteria: [
      "Draft is review-only",
      "No publish path active",
    ],
  },
  {
    stage: "publish_flow",
    title: "Manual publish flow",
    status: "not_started",
    allowed: [
      "Owner-approved publish",
      "Audit trail",
      "Rollback/checkpoint",
    ],
    blocked: [
      "Unreviewed auto-scheduling",
    ],
    exitCriteria: [
      "Explicit owner approval",
      "Production build/update plan approved",
    ],
  },
];

export function getCurrentSchedulingImplementationStage(): SchedulingImplementationRunbookStep {
  return SCHEDULING_IMPLEMENTATION_RUNBOOK.find((step) => step.status === "in_progress") ?? SCHEDULING_IMPLEMENTATION_RUNBOOK[0];
}

export function getSchedulingRunbookBlockedItems(): string[] {
  return SCHEDULING_IMPLEMENTATION_RUNBOOK.flatMap((step) =>
    step.status === "in_progress" || step.status === "not_started"
      ? step.blocked.map((item) => `${step.stage}: ${item}`)
      : [],
  );
}
