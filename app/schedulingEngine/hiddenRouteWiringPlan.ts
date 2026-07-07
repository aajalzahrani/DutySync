export type HiddenRouteWiringRisk = "low" | "medium" | "high";

export interface HiddenRouteWiringPlan {
  status: "planned_not_applied";
  risk: HiddenRouteWiringRisk;
  routeName: string;
  targetScreen: string;
  requiredGate: string;
  allowedRoles: string[];
  mustNotChange: string[];
  steps: string[];
  rollback: string[];
}

export const SCHEDULING_HIDDEN_ROUTE_WIRING_PLAN: HiddenRouteWiringPlan = {
  status: "planned_not_applied",
  risk: "medium",
  routeName: "SchedulingProfileReview",
  targetScreen: "app/SchedulingProfileReviewPreviewScreen.tsx",
  requiredGate: "getSchedulingReviewNavigationGate",
  allowedRoles: [
    "Owner",
    "Admin",
    "ScheduleOwner",
  ],
  mustNotChange: [
    "Current roster screen behavior",
    "Current sync behavior",
    "Current publish behavior",
    "Firebase collections",
    "Feature flags default values",
  ],
  steps: [
    "Inspect current navigation structure.",
    "Register route only if navigation stack supports hidden/internal screens safely.",
    "Do not add menu entry until owner approves location.",
    "Use route guard before rendering preview.",
    "Keep schedulingEngineV1 false by default.",
  ],
  rollback: [
    "Remove the route registration.",
    "Remove any hidden menu entry if added.",
    "Run npx tsc --noEmit.",
  ],
};

export function canApplyHiddenRouteWiringAfterReview(ownerApproved: boolean, codexPassed: boolean): boolean {
  return ownerApproved && codexPassed;
}

export function formatHiddenRouteWiringPlan(plan: HiddenRouteWiringPlan = SCHEDULING_HIDDEN_ROUTE_WIRING_PLAN): string {
  return [
    `Status: ${plan.status}`,
    `Risk: ${plan.risk}`,
    `Route: ${plan.routeName}`,
    `Target: ${plan.targetScreen}`,
    `Gate: ${plan.requiredGate}`,
    `Allowed roles: ${plan.allowedRoles.join(", ")}`,
    "Must not change:",
    ...plan.mustNotChange.map((item) => `- ${item}`),
    "Steps:",
    ...plan.steps.map((step) => `- ${step}`),
    "Rollback:",
    ...plan.rollback.map((step) => `- ${step}`),
  ].join("\n");
}
