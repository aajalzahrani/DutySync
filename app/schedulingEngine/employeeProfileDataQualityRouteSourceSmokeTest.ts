import { buildSchedulingProfileReview } from "./profileReview";
import type { StaffDirectoryRow } from "./staffDirectoryMapper";
import { buildEmployeeProfileDataQualitySnapshotFromRouteParams } from "./employeeProfileDataQualityRouteSource";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Employee profile data quality route source smoke test failed: ${message}`);
  }
}

const ROWS: readonly StaffDirectoryRow[] = [
  {
    Status: "Active",
    "Employee ID": "008001",
    "E mail Display Name": "Route Ready Employee",
    "Working Areas": "(CC)",
    Religion: "Muslim",
    Position: "Respiratory Therapist",
    Department: "Respiratory",
    Section: "Critical Care",
  },
  {
    Status: "Active",
    "Employee ID": "008002",
    "E mail Display Name": "Route Review Employee",
    "Working Areas": "",
    Religion: "Unknown",
    Position: "Respiratory Therapist",
    Department: "Respiratory",
    Section: "General Care",
  },
];

export function runEmployeeProfileDataQualityRouteSourceSmokeTest(): void {
  const fallback = buildEmployeeProfileDataQualitySnapshotFromRouteParams(null);

  assert(fallback.routeSourceKind === "route_sample_fallback", "Empty route params should use sample fallback.");
  assert(fallback.isSampleData === true, "Fallback route snapshot should be marked as sample data.");
  assert(fallback.summary.totalProfiles === 3, "Fallback route snapshot should preserve sample preview size.");

  const rowsSnapshot = buildEmployeeProfileDataQualitySnapshotFromRouteParams({
    staffDirectoryRows: ROWS,
    sourceLabel: "Route Staff Directory rows",
  });

  assert(rowsSnapshot.routeSourceKind === "route_staff_directory_rows", "Route rows should build a Staff Directory rows snapshot.");
  assert(rowsSnapshot.isSampleData === false, "Route rows should not be sample data.");
  assert(rowsSnapshot.summary.totalProfiles === 2, "Route rows should build two profile review items.");
  assert(rowsSnapshot.summary.unknownReligion === 1, "Route rows should preserve Unknown religion readiness.");

  const review = buildSchedulingProfileReview([...ROWS]);
  const reviewSnapshot = buildEmployeeProfileDataQualitySnapshotFromRouteParams({
    profileReview: review,
    staffDirectoryRows: [],
    sourceLabel: "Route Profile Review",
  });

  assert(reviewSnapshot.routeSourceKind === "route_profile_review", "Profile Review route source should win over rows.");
  assert(reviewSnapshot.sourceLabel === "Route Profile Review", "Profile Review route source should keep its label.");
  assert(reviewSnapshot.summary.totalProfiles === review.items.length, "Profile Review route snapshot should match review items.");
  assert(reviewSnapshot.warnings.length === 0, "Profile Review route source should not add fallback warnings.");
}
