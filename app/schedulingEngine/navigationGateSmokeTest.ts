import {
  getSchedulingReviewNavigationGate,
  SCHEDULING_REVIEW_ROUTE_NAME,
  shouldShowSchedulingReviewEntry,
} from "./navigationGate";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling navigation gate smoke test failed: ${message}`);
  }
}

export function runSchedulingNavigationGateSmokeTest(): void {
  const ownerGate = getSchedulingReviewNavigationGate({
    role: "Owner",
  });

  assert(ownerGate.routeName === SCHEDULING_REVIEW_ROUTE_NAME, "Gate should return the scheduling review route name.");
  assert(!ownerGate.allowed, "Feature flag is false, so owner should still be blocked.");
  assert(!ownerGate.visible, "Feature flag is false, so route entry should remain hidden.");

  const employeeGate = getSchedulingReviewNavigationGate({
    role: "Employee",
  });

  assert(!employeeGate.allowed, "Employee should not be allowed.");
  assert(!shouldShowSchedulingReviewEntry({ role: "Employee" }), "Employee should not see scheduling review entry.");

  const adminGate = getSchedulingReviewNavigationGate({
    isAdmin: true,
  });

  assert(!adminGate.allowed, "Admin should still be blocked while feature flag is false.");
}
