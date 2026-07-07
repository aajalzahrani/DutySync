import { type StaffDirectoryRow } from "./staffDirectoryMapper";
import { buildSchedulingProfileReview } from "./profileReview";
import {
  buildProfileReviewDiagnostics,
  buildProfileReviewExportPackage,
  getProfileReviewRowsReadyToConfirm,
  getProfileReviewRowsWithValidationErrors,
  getProfileReviewRowsWithWarnings,
  profileReviewRowsToCsv,
} from "./profileReviewExport";
import { confirmSchedulingProfile, setProfileHomeGroup } from "./profileActions";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Profile review export smoke test failed: ${message}`);
  }
}

export function runProfileReviewExportSmokeTest(): void {
  const rows: StaffDirectoryRow[] = [
    {
      Status: "Active",
      "Employee ID": "001306",
      "E mail Display Name": "Employee One",
      "Working Areas": "(CC);#(GC)",
      Religion: "Muslim",
      Position: "Respiratory Therapist",
      Department: "Respiratory",
      Section: "Critical Care",
    },
    {
      Status: "Active",
      "Employee ID": "009999",
      "E mail Display Name": "Admin User",
      "Working Areas": "(Admin Support)",
      Religion: "Non-Muslim",
      Position: "Admin Support",
      Department: "Respiratory Administration",
    },
  ];

  const review = buildSchedulingProfileReview(rows);
  const generatedAt = "2026-07-07T00:00:00.000Z";
  const diagnostics = buildProfileReviewDiagnostics(review, generatedAt);

  assert(diagnostics.summary.totalRows === 2, "Diagnostics should preserve total rows.");
  assert(diagnostics.rowsNeedingAction >= 1, "Diagnostics should identify rows needing action.");

  const pkg = buildProfileReviewExportPackage(review, generatedAt);

  assert(pkg.rows.length === 2, "Export package should include one row per review item.");
  assert(pkg.csv.includes("employeeId"), "CSV should include header.");
  assert(pkg.csv.includes("001306"), "CSV should include preserved Employee ID.");
  assert(pkg.json.includes("diagnostics"), "JSON should include diagnostics.");

  const csv = profileReviewRowsToCsv(pkg.rows);
  assert(csv.split("\r\n").length === 3, "CSV should include header plus two rows.");

  const errorRows = getProfileReviewRowsWithValidationErrors(review);
  assert(errorRows.length === 0, "Initial generated profiles should not have validation errors.");

  const warningRows = getProfileReviewRowsWithWarnings(review);
  assert(warningRows.length >= 1, "Unassigned profiles should produce warnings.");

  const assignedProfile = setProfileHomeGroup(review.items[1].profile, "ADMIN").profile;
  const confirmCheck = confirmSchedulingProfile(assignedProfile);

  assert(confirmCheck.validation.isValid, "Assigned fixture profile should be valid before export readiness check.");
  assert(confirmCheck.profile.reviewStatus === "confirmed", "Assigned fixture profile should be confirmable.");

  const assignedReview = buildSchedulingProfileReview(rows, {
    "009999": assignedProfile,
  });

  const readyToConfirm = getProfileReviewRowsReadyToConfirm(assignedReview);
  assert(readyToConfirm.length === 1, "Assigned valid profile should be ready to confirm.");
  assert(readyToConfirm[0].employeeId === "009999", "Ready-to-confirm row should be the assigned admin fixture.");
}



