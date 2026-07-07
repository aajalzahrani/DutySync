export interface SchedulingRollbackPlan {
  scope: string;
  safeRollbackType: "git_revert_only";
  affectedPaths: string[];
  unaffectedPaths: string[];
  commands: string[];
  notes: string[];
}

export const SCHEDULING_ROLLBACK_PLAN: SchedulingRollbackPlan = {
  scope: "Scheduling Engine hidden/pre-real-data work",
  safeRollbackType: "git_revert_only",
  affectedPaths: [
    "app/schedulingEngine/",
    "app/SchedulingProfileReviewScreen.tsx",
    "app/SchedulingProfileReviewPreviewScreen.tsx",
  ],
  unaffectedPaths: [
    "app/components/RosterImport.tsx",
    "app/useRoster.ts",
    "app/useEmployees.ts",
    "app/OperationsDashboardScreen.tsx",
    "functions/",
  ],
  commands: [
    "git log --oneline -- app/schedulingEngine app/SchedulingProfileReviewScreen.tsx app/SchedulingProfileReviewPreviewScreen.tsx",
    "git revert <commit>",
    "npx tsc --noEmit",
  ],
  notes: [
    "No Firebase deploy is needed to rollback this hidden code.",
    "No EAS update/build is needed unless the code has already shipped.",
    "Current roster/sync/publish behavior should remain unaffected.",
    "Prefer reverting the latest scheduling commits one by one instead of broad reset.",
  ],
};

export function formatSchedulingRollbackPlan(plan: SchedulingRollbackPlan = SCHEDULING_ROLLBACK_PLAN): string {
  return [
    `Scope: ${plan.scope}`,
    `Rollback type: ${plan.safeRollbackType}`,
    `Affected paths: ${plan.affectedPaths.join(", ")}`,
    `Unaffected paths: ${plan.unaffectedPaths.join(", ")}`,
    "Commands:",
    ...plan.commands.map((command) => `- ${command}`),
    "Notes:",
    ...plan.notes.map((note) => `- ${note}`),
  ].join("\n");
}
