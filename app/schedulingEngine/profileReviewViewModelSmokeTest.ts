import { buildSchedulingProfileReview } from "./profileReview";
import { setProfileHomeGroup } from "./profileActions";
import type { StaffDirectoryRow } from "./staffDirectoryMapper";
import {
  buildProfileReviewViewModel,
  filterProfileReviewRows,
  sortProfileReviewRows,
} from "./profileReviewViewModel";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Profile review view model smoke test failed: ${message}`);
  }
}

export function runProfileReviewViewModelSmokeTest(): void {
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
  const viewModel = buildProfileReviewViewModel(review);

  assert(viewModel.rows.length === 2, "View model should include all rows.");
  assert(viewModel.counts.total === 2, "View model total count should match rows.");
  assert(viewModel.counts.unassigned === 1, "View model should count unassigned profile.");
  assert(viewModel.counts.adminAutoMapped === 1, "View model should count admin auto-mapped profile.");

  const searchResult = filterProfileReviewRows(viewModel.rows, "all", "001306");
  assert(searchResult.length === 1, "Search should match employeeId.");

  const sorted = sortProfileReviewRows(viewModel.rows, "priority");
  assert(sorted[0].priority >= sorted[1].priority, "Priority sort should place highest priority first.");

  const assigned = setProfileHomeGroup(review.items[1].profile, "ADMIN").profile;
  const assignedReview = buildSchedulingProfileReview(rows, {
    "009999": assigned,
  });

  const assignedViewModel = buildProfileReviewViewModel(assignedReview, "ready_to_confirm");
  assert(assignedViewModel.filteredRows.length === 1, "Assigned valid profile should appear in ready_to_confirm filter.");
  assert(assignedViewModel.filteredRows[0].employeeId === "009999", "Ready-to-confirm row should be the assigned admin fixture.");
}

