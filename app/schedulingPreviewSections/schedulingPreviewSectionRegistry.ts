export type SchedulingPreviewSectionGroup =
  | "publishSafety"
  | "autoSchedulerDryRun"
  | "governance";

export interface SchedulingPreviewSectionRegistryItem {
  id: string;
  group: SchedulingPreviewSectionGroup;
  title: string;
  componentName: string;
  behaviorChangeAllowed: false;
  firebaseAllowed: false;
  assignmentsAllowed: false;
  workspaceMutationAllowed: false;
  publishAllowed: false;
  schedulerExecutionAllowed: false;
  notes: readonly string[];
}

export interface SchedulingPreviewSectionRegistry {
  localOnly: true;
  cleanupOnly: true;
  items: readonly SchedulingPreviewSectionRegistryItem[];
}

export function buildSchedulingPreviewSectionRegistry(): SchedulingPreviewSectionRegistry {
  return {
    localOnly: true,
    cleanupOnly: true,
    items: [
      {
        id: "publish-safety-dry-run",
        group: "publishSafety",
        title: "Publish Safety Dry-run",
        componentName: "PublishSafetyDryRunSection",
        behaviorChangeAllowed: false,
        firebaseAllowed: false,
        assignmentsAllowed: false,
        workspaceMutationAllowed: false,
        publishAllowed: false,
        schedulerExecutionAllowed: false,
        notes: ["Dry-run publish contract section only."],
      },
      {
        id: "auto-scheduler-dry-run",
        group: "autoSchedulerDryRun",
        title: "Auto Scheduler Dry-run",
        componentName: "AutoSchedulerDryRunReadinessSection",
        behaviorChangeAllowed: false,
        firebaseAllowed: false,
        assignmentsAllowed: false,
        workspaceMutationAllowed: false,
        publishAllowed: false,
        schedulerExecutionAllowed: false,
        notes: ["Dry-run scheduler contract section only."],
      },
      {
        id: "phase-governance-closeout",
        group: "governance",
        title: "Phase Governance Closeout",
        componentName: "SchedulingPhaseGovernanceCloseoutSection",
        behaviorChangeAllowed: false,
        firebaseAllowed: false,
        assignmentsAllowed: false,
        workspaceMutationAllowed: false,
        publishAllowed: false,
        schedulerExecutionAllowed: false,
        notes: ["Cleanup and review gate section only."],
      },
    ],
  };
}

export function summarizeSchedulingPreviewSectionRegistry(): {
  total: number;
  cleanupOnly: true;
  allSectionsSafe: boolean;
  sectionNames: readonly string[];
} {
  const registry = buildSchedulingPreviewSectionRegistry();

  return {
    total: registry.items.length,
    cleanupOnly: true,
    allSectionsSafe: registry.items.every(
      (item) =>
        !item.behaviorChangeAllowed &&
        !item.firebaseAllowed &&
        !item.assignmentsAllowed &&
        !item.workspaceMutationAllowed &&
        !item.publishAllowed &&
        !item.schedulerExecutionAllowed,
    ),
    sectionNames: registry.items.map((item) => item.componentName),
  };
}
