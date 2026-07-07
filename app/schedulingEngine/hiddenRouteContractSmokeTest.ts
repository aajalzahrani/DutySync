import {
  evaluateSchedulingHiddenRouteAccess,
  formatSchedulingHiddenRouteDefinition,
  getSchedulingHiddenRouteDefinition,
} from "./hiddenRouteContract";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Hidden route contract smoke test failed: ${message}`);
  }
}

export function runHiddenRouteContractSmokeTest(): void {
  const route = getSchedulingHiddenRouteDefinition();

  assert(route.routeName === "SchedulingProfileReview", "Route name should be SchedulingProfileReview.");
  assert(route.screenFile === "app/SchedulingProfileReviewPreviewScreen.tsx", "Route should target preview screen.");
  assert(route.publicMenuEntryAllowed === false, "Public menu entry should remain blocked.");
  assert(route.firebaseRequired === false, "Hidden route contract should not require Firebase.");
  assert(route.writesAllowed === false, "Hidden route contract should not allow writes.");
  assert(route.allowedRoles.includes("Owner"), "Owner should be an allowed role.");
  assert(route.allowedRoles.includes("Admin"), "Admin should be an allowed role.");
  assert(route.allowedRoles.includes("ScheduleOwner"), "ScheduleOwner should be an allowed role.");

  const access = evaluateSchedulingHiddenRouteAccess({ role: "Owner" });
  assert(access.featureEnabled === false, "Feature flag should remain disabled by default.");
  assert(access.canRegisterRoute === false, "Route registration should remain blocked while feature is disabled.");
  assert(access.canShowEntryPoint === false, "Entry point should never show from this contract.");

  const formatted = formatSchedulingHiddenRouteDefinition(route);
  assert(formatted.includes("Writes allowed: no"), "Formatted contract should block writes.");
}
