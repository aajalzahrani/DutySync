import {
  getSchedulingReviewNavigationGate,
  SCHEDULING_REVIEW_ROUTE_NAME,
  type SchedulingNavigationGateInput,
  type SchedulingNavigationGateResult,
} from "./navigationGate";
import { getSchedulingFeatureGate } from "./featureGate";

export interface SchedulingHiddenRouteDefinition {
  routeName: typeof SCHEDULING_REVIEW_ROUTE_NAME;
  screenFile: "app/SchedulingProfileReviewPreviewScreen.tsx";
  intendedStack: "internal_admin_stack";
  publicMenuEntryAllowed: false;
  featureFlagRequired: "schedulingEngineV1";
  allowedRoles: readonly ["Owner", "Admin", "ScheduleOwner"];
  firebaseRequired: false;
  writesAllowed: false;
}

export interface SchedulingHiddenRouteAccessResult {
  route: SchedulingHiddenRouteDefinition;
  featureEnabled: boolean;
  navigationGate: SchedulingNavigationGateResult;
  canRegisterRoute: boolean;
  canShowEntryPoint: boolean;
  reason: string | null;
}

export const SCHEDULING_HIDDEN_ROUTE_DEFINITION: SchedulingHiddenRouteDefinition = {
  routeName: SCHEDULING_REVIEW_ROUTE_NAME,
  screenFile: "app/SchedulingProfileReviewPreviewScreen.tsx",
  intendedStack: "internal_admin_stack",
  publicMenuEntryAllowed: false,
  featureFlagRequired: "schedulingEngineV1",
  allowedRoles: ["Owner", "Admin", "ScheduleOwner"],
  firebaseRequired: false,
  writesAllowed: false,
} as const;

export function getSchedulingHiddenRouteDefinition(): SchedulingHiddenRouteDefinition {
  return SCHEDULING_HIDDEN_ROUTE_DEFINITION;
}

export function evaluateSchedulingHiddenRouteAccess(
  input: SchedulingNavigationGateInput,
): SchedulingHiddenRouteAccessResult {
  const featureGate = getSchedulingFeatureGate("schedulingEngineV1");
  const navigationGate = getSchedulingReviewNavigationGate(input);

  const canRegisterRoute = featureGate.enabled && navigationGate.allowed;
  const canShowEntryPoint =
    canRegisterRoute && SCHEDULING_HIDDEN_ROUTE_DEFINITION.publicMenuEntryAllowed;

  return {
    route: SCHEDULING_HIDDEN_ROUTE_DEFINITION,
    featureEnabled: featureGate.enabled,
    navigationGate,
    canRegisterRoute,
    canShowEntryPoint,
    reason: featureGate.enabled
      ? navigationGate.reason
      : featureGate.reason ?? "Scheduling Engine is disabled.",
  };
}

export function formatSchedulingHiddenRouteDefinition(
  route: SchedulingHiddenRouteDefinition = SCHEDULING_HIDDEN_ROUTE_DEFINITION,
): string {
  return [
    `Route: ${route.routeName}`,
    `Screen: ${route.screenFile}`,
    `Stack: ${route.intendedStack}`,
    `Feature flag: ${route.featureFlagRequired}`,
    `Allowed roles: ${route.allowedRoles.join(", ")}`,
    `Public menu entry allowed: ${route.publicMenuEntryAllowed ? "yes" : "no"}`,
    `Firebase required: ${route.firebaseRequired ? "yes" : "no"}`,
    `Writes allowed: ${route.writesAllowed ? "yes" : "no"}`,
  ].join("\n");
}
