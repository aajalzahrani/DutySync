import { SCHEDULING_FEATURES } from "./features";
import { getSchedulingHiddenRouteDefinition } from "./hiddenRouteContract";
import { getSchedulingReleaseImpactAssessment } from "./releaseImpactAssessment";

export interface SchedulingPostHiddenRouteAudit {
  routeRegisteredExpected: true;
  menuEntryExpected: false;
  featureEnabled: boolean;
  firebaseExpected: false;
  writesExpected: false;
  userVisibleExpected: false;
  safeStatus: boolean;
  notes: string[];
}

export function buildSchedulingPostHiddenRouteAudit(): SchedulingPostHiddenRouteAudit {
  const route = getSchedulingHiddenRouteDefinition();
  const releaseImpact = getSchedulingReleaseImpactAssessment();
  const featureEnabled: boolean = Boolean(SCHEDULING_FEATURES.schedulingEngineV1);

  const safeStatus =
    route.routeName === "SchedulingProfileReview" &&
    route.publicMenuEntryAllowed === false &&
    route.firebaseRequired === false &&
    route.writesAllowed === false &&
    featureEnabled === false &&
    releaseImpact.userVisibleChange === false;

  return {
    routeRegisteredExpected: true,
    menuEntryExpected: false,
    featureEnabled,
    firebaseExpected: false,
    writesExpected: false,
    userVisibleExpected: false,
    safeStatus,
    notes: [
      "App.tsx route registration is expected after hidden route sprint.",
      "No public menu entry should exist.",
      "The screen remains blocked because schedulingEngineV1 is false.",
      "No Firebase read or write is expected.",
      "No current roster/sync/publish behavior should change.",
    ],
  };
}

export function formatSchedulingPostHiddenRouteAudit(
  audit: SchedulingPostHiddenRouteAudit = buildSchedulingPostHiddenRouteAudit(),
): string {
  return [
    `Route registered expected: ${audit.routeRegisteredExpected ? "yes" : "no"}`,
    `Menu entry expected: ${audit.menuEntryExpected ? "yes" : "no"}`,
    `Feature enabled: ${audit.featureEnabled ? "yes" : "no"}`,
    `Firebase expected: ${audit.firebaseExpected ? "yes" : "no"}`,
    `Writes expected: ${audit.writesExpected ? "yes" : "no"}`,
    `User visible expected: ${audit.userVisibleExpected ? "yes" : "no"}`,
    `Safe status: ${audit.safeStatus ? "yes" : "no"}`,
    `Notes: ${audit.notes.join(" | ")}`,
  ].join("\n");
}


