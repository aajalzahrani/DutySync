export type SchedulingHiddenEntryPointStatus =
  | "not_started"
  | "planned"
  | "blocked_until_owner_approval"
  | "approved";

export interface SchedulingHiddenEntryPointPlan {
  status: SchedulingHiddenEntryPointStatus;
  allowedLocationCandidates: readonly string[];
  blockedLocationCandidates: readonly string[];
  requiredGate: string;
  requiredFeatureFlag: "schedulingEngineV1";
  publicEntryAllowed: false;
  firebaseRequired: false;
  writesAllowed: false;
  nextSteps: readonly string[];
}

export const SCHEDULING_HIDDEN_ENTRY_POINT_PLAN: SchedulingHiddenEntryPointPlan = {
  status: "blocked_until_owner_approval",
  allowedLocationCandidates: [
    "OperationsPortal internal/admin area",
    "Owner/Admin-only development tools area",
    "Temporary direct navigation during owner testing only",
  ],
  blockedLocationCandidates: [
    "Public Home tab",
    "Employee normal request flow",
    "Roster import screen",
    "Sync/publish flow",
  ],
  requiredGate: "getSchedulingReviewNavigationGate",
  requiredFeatureFlag: "schedulingEngineV1",
  publicEntryAllowed: false,
  firebaseRequired: false,
  writesAllowed: false,
  nextSteps: [
    "Owner chooses exact hidden entry location.",
    "Keep feature flag false until preview approval.",
    "Add entry only if gate allows Owner/Admin/ScheduleOwner.",
    "Do not connect Firebase during entry-point sprint.",
  ],
} as const;

export function canAddSchedulingHiddenEntryPoint(ownerApproved: boolean): boolean {
  return ownerApproved && SCHEDULING_HIDDEN_ENTRY_POINT_PLAN.status === "approved";
}

export function formatSchedulingHiddenEntryPointPlan(
  plan: SchedulingHiddenEntryPointPlan = SCHEDULING_HIDDEN_ENTRY_POINT_PLAN,
): string {
  return [
    `Status: ${plan.status}`,
    `Required gate: ${plan.requiredGate}`,
    `Feature flag: ${plan.requiredFeatureFlag}`,
    `Public entry allowed: ${plan.publicEntryAllowed ? "yes" : "no"}`,
    `Firebase required: ${plan.firebaseRequired ? "yes" : "no"}`,
    `Writes allowed: ${plan.writesAllowed ? "yes" : "no"}`,
    `Allowed locations: ${plan.allowedLocationCandidates.join(", ")}`,
    `Blocked locations: ${plan.blockedLocationCandidates.join(", ")}`,
    `Next steps: ${plan.nextSteps.join(" | ")}`,
  ].join("\n");
}
