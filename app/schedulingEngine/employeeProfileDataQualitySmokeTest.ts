import { buildSchedulingProfileReview } from "./profileReview";
import { setProfileHomeGroup, setProfileReviewStatus } from "./profileActions";
import type { StaffDirectoryRow } from "./staffDirectoryMapper";
import {
  buildEmployeeProfileDataQualitySummary,
  isEmployeeProfileReadyForDemand,
} from "./employeeProfileDataQuality";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Employee profile data quality smoke test failed: ${message}`);
  }
}

export function runEmployeeProfileDataQualitySmokeTest(): void {
  const rows: StaffDirectoryRow[] = [
    {
      Status: "Active",
      "Employee ID": "001306",
      "E mail Display Name": "Ready Employee",
      "Working Areas": "(CC);#(GC)",
      Religion: "Muslim",
      Position: "Respiratory Therapist",
      Department: "Respiratory",
      Section: "Critical Care",
    },
    {
      Status: "Active",
      "Employee ID": "009999",
      "E mail Display Name": "Needs Review Employee",
      "Working Areas": "",
      Religion: "Unknown",
      Position: "Respiratory Therapist",
      Department: "Respiratory",
      Section: "General Care",
    },
    {
      Status: "Inactive",
      "Employee ID": "008888",
      "E mail Display Name": "Inactive Admin",
      "Working Areas": "(Admin Support)",
      Religion: "Non-Muslim",
      Position: "Admin Support",
      Department: "Respiratory Administration",
    },
  ];

  const initial = buildSchedulingProfileReview(rows);
  const readyProfile = setProfileReviewStatus(
    setProfileHomeGroup(initial.items[0].profile, "CC_SHIFTS").profile,
    "confirmed",
  ).profile;

  const inactiveAdminProfile = setProfileReviewStatus(
    setProfileHomeGroup(initial.items[2].profile, "ADMIN").profile,
    "confirmed",
  ).profile;

  const review = buildSchedulingProfileReview(rows, {
    "001306": readyProfile,
    "008888": inactiveAdminProfile,
  });

  const summary = buildEmployeeProfileDataQualitySummary(review);

  assert(summary.totalProfiles === 3, "Summary should include all reviewed profiles.");
  assert(summary.activeEmployees === 2, "Only active employees should count toward activeEmployees.");
  assert(summary.inactiveEmployees === 1, "Inactive employees should be counted separately.");
  assert(summary.confirmedProfiles === 2, "Confirmed profiles should include ready active and inactive admin profile.");
  assert(summary.readyForDemand === 1, "Only the active confirmed valid profile should be ready for demand.");
  assert(summary.blockedForDemand === 1, "The active needs-review profile should block demand readiness.");
  assert(summary.unknownReligion === 1, "Unknown religion should stay visible for Ramadan review.");
  assert(summary.unassignedHomeGroup === 1, "Unassigned Home Group should be counted.");
  assert(!summary.canProceedToDemand, "Demand should stay blocked while an active profile needs review.");
  assert(isEmployeeProfileReadyForDemand(review.items[0]), "Ready fixture should pass demand readiness.");
  assert(!isEmployeeProfileReadyForDemand(review.items[1]), "Needs-review fixture should fail demand readiness.");
  assert(
    summary.metrics.some((item) => item.key === "readyForDemand" && item.value === 1),
    "Metrics should expose readyForDemand count.",
  );
  assert(
    summary.blockers.some((item) => item.reason === "unknown_religion_ramadan_review"),
    "Blockers should include Unknown religion Ramadan review.",
  );
}
