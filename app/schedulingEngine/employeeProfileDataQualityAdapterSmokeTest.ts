import { buildSchedulingProfileReview } from "./profileReview";
import type { StaffDirectoryRow } from "./staffDirectoryMapper";
import { buildEmployeeProfileDataQualityReadOnlySnapshot } from "./employeeProfileDataQualityAdapter";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Employee profile data quality adapter smoke test failed: ${message}`);
  }
}

const ROWS: readonly StaffDirectoryRow[] = [
  {
    Status: "Active",
    "Employee ID": "007001",
    "E mail Display Name": "Adapter Ready Employee",
    "Working Areas": "(CC)",
    Religion: "Muslim",
    Position: "Respiratory Therapist",
    Department: "Respiratory",
    Section: "Critical Care",
  },
  {
    Status: "Active",
    "Employee ID": "007002",
    "E mail Display Name": "Adapter Review Employee",
    "Working Areas": "",
    Religion: "Unknown",
    Position: "Respiratory Therapist",
    Department: "Respiratory",
    Section: "General Care",
  },
];

export function runEmployeeProfileDataQualityAdapterSmokeTest(): void {
  const fallback = buildEmployeeProfileDataQualityReadOnlySnapshot();

  assert(fallback.sourceKind === "sample_fallback", "Empty input should use the explicit sample fallback.");
  assert(fallback.isSampleData === true, "Fallback snapshot should be marked as sample data.");
  assert(fallback.warnings.length === 1, "Fallback snapshot should explain why sample data is shown.");
  assert(fallback.summary.totalProfiles === 3, "Fallback should preserve the Sprint 4 sample preview.");

  const rowsSnapshot = buildEmployeeProfileDataQualityReadOnlySnapshot({
    rows: ROWS,
    sourceLabel: "Smoke Staff Directory rows",
  });

  assert(rowsSnapshot.sourceKind === "staff_directory_rows", "Rows input should create a local rows snapshot.");
  assert(rowsSnapshot.isSampleData === false, "Rows input should not be marked as sample data.");
  assert(rowsSnapshot.summary.totalProfiles === 2, "Rows input should build a two-profile review set.");
  assert(rowsSnapshot.summary.unknownReligion === 1, "Rows input should preserve Unknown religion readiness.");
  assert(rowsSnapshot.warnings.length === 1, "Rows input should disclose that existing profiles were not loaded.");

  const review = buildSchedulingProfileReview([...ROWS]);
  const reviewSnapshot = buildEmployeeProfileDataQualityReadOnlySnapshot({
    review,
    sourceLabel: "Smoke Profile Review",
  });

  assert(reviewSnapshot.sourceKind === "profile_review_result", "Review input should be treated as the real Profile Review source.");
  assert(reviewSnapshot.sourceLabel === "Smoke Profile Review", "Review snapshot should keep the provided source label.");
  assert(reviewSnapshot.summary.totalProfiles === review.items.length, "Review snapshot summary should match review items.");
  assert(reviewSnapshot.warnings.length === 0, "Review snapshot should not add fallback warnings.");
}
