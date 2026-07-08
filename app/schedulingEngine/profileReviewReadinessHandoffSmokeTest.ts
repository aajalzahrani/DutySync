import { buildSchedulingProfileReview } from "./profileReview";
import type { StaffDirectoryRow } from "./staffDirectoryMapper";
import {
  buildProfileReviewReadinessHandoffParams,
  buildProfileReviewReadinessNavigationAction,
  canOpenProfileReviewReadinessSummary,
  getProfileReviewReadinessHandoffDisabledReason,
  PROFILE_REVIEW_READINESS_ROUTE_NAME,
} from "./profileReviewReadinessHandoff";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Profile Review readiness handoff smoke test failed: ${message}`);
  }
}

const ROWS: readonly StaffDirectoryRow[] = [
  {
    Status: "Active",
    "Employee ID": "009001",
    "E mail Display Name": "Handoff Ready Employee",
    "Working Areas": "(CC)",
    Religion: "Muslim",
    Position: "Respiratory Therapist",
    Department: "Respiratory",
    Section: "Critical Care",
  },
  {
    Status: "Active",
    "Employee ID": "009002",
    "E mail Display Name": "Handoff Review Employee",
    "Working Areas": "",
    Religion: "Unknown",
    Position: "Respiratory Therapist",
    Department: "Respiratory",
    Section: "General Care",
  },
];

export function runProfileReviewReadinessHandoffSmokeTest(): void {
  const missingReason = getProfileReviewReadinessHandoffDisabledReason(null);

  assert(missingReason === "Profile Review result is not available yet.", "Missing review should have a clear disabled reason.");
  assert(canOpenProfileReviewReadinessSummary(null) === false, "Missing review should not be openable.");

  const emptyReview = buildSchedulingProfileReview([]);
  const emptyAction = buildProfileReviewReadinessNavigationAction({ profileReview: emptyReview });

  assert(emptyAction.routeName === PROFILE_REVIEW_READINESS_ROUTE_NAME, "Disabled action should still expose the readiness route name.");
  assert(emptyAction.params === null, "Empty review action should not create route params.");
  assert(emptyAction.disabledReason !== null, "Empty review action should include a disabled reason.");

  const review = buildSchedulingProfileReview([...ROWS]);
  const params = buildProfileReviewReadinessHandoffParams({
    user: { role: "owner" },
    profileReview: review,
    sourceLabel: "Profile Review smoke handoff",
  });

  assert(params.profileReview.items.length === 2, "Handoff params should preserve Profile Review items.");
  assert(params.sourceLabel === "Profile Review smoke handoff", "Handoff params should preserve source label.");
  assert(params.handoffSource === "profile_review", "Handoff source should be profile_review.");
  assert(params.handoffMode === "readiness_summary", "Handoff mode should be readiness_summary.");

  const action = buildProfileReviewReadinessNavigationAction({
    user: { role: "owner" },
    profileReview: review,
  });

  assert(action.routeName === PROFILE_REVIEW_READINESS_ROUTE_NAME, "Navigation action should target the readiness screen.");
  assert(action.params?.profileReview.summary.totalProfiles === 2, "Navigation action should carry the real review summary.");
  assert(action.params?.sourceLabel === "Profile Review handoff", "Navigation action should provide a default source label.");
  assert(action.disabledReason === null, "Valid review action should not be disabled.");
}
