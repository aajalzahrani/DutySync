import {
  getSchedulingFeatureGate,
  type SchedulingFeatureGateResult,
} from "./featureGate";

export const SCHEDULING_REVIEW_ROUTE_NAME = "SchedulingProfileReview" as const;

export type SchedulingRouteName = typeof SCHEDULING_REVIEW_ROUTE_NAME;

export type SchedulingNavigationRole =
  | "Owner"
  | "Admin"
  | "ScheduleOwner"
  | "Manager"
  | "Employee"
  | "Unknown";

export interface SchedulingNavigationGateInput {
  role?: SchedulingNavigationRole | string | null;
  isOwner?: boolean | null;
  isAdmin?: boolean | null;
  isScheduleOwner?: boolean | null;
}

export interface SchedulingNavigationGateResult {
  routeName: SchedulingRouteName;
  visible: boolean;
  allowed: boolean;
  featureGate: SchedulingFeatureGateResult;
  reason: string | null;
}

function hasPrivilegedSchedulingAccess(input: SchedulingNavigationGateInput): boolean {
  const role = (input.role ?? "Unknown").toString();

  return (
    input.isOwner === true ||
    input.isAdmin === true ||
    input.isScheduleOwner === true ||
    role === "Owner" ||
    role === "Admin" ||
    role === "ScheduleOwner"
  );
}

export function getSchedulingReviewNavigationGate(
  input: SchedulingNavigationGateInput = {},
): SchedulingNavigationGateResult {
  const featureGate = getSchedulingFeatureGate("schedulingEngineV1");
  const privileged = hasPrivilegedSchedulingAccess(input);

  if (!featureGate.enabled) {
    return {
      routeName: SCHEDULING_REVIEW_ROUTE_NAME,
      visible: false,
      allowed: false,
      featureGate,
      reason: featureGate.reason ?? "Scheduling Engine is disabled.",
    };
  }

  if (!privileged) {
    return {
      routeName: SCHEDULING_REVIEW_ROUTE_NAME,
      visible: false,
      allowed: false,
      featureGate,
      reason: "Scheduling review is restricted to Owner/Admin/ScheduleOwner.",
    };
  }

  return {
    routeName: SCHEDULING_REVIEW_ROUTE_NAME,
    visible: true,
    allowed: true,
    featureGate,
    reason: null,
  };
}

export function shouldShowSchedulingReviewEntry(input: SchedulingNavigationGateInput = {}): boolean {
  return getSchedulingReviewNavigationGate(input).visible;
}

export function assertCanOpenSchedulingReview(input: SchedulingNavigationGateInput = {}): void {
  const gate = getSchedulingReviewNavigationGate(input);

  if (!gate.allowed) {
    throw new Error(gate.reason ?? "Scheduling review is not allowed.");
  }
}
