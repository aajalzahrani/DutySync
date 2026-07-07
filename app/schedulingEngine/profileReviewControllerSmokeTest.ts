import type { StaffDirectoryRow } from "./staffDirectoryMapper";
import {
  buildProfileReviewControllerState,
  controllerBulkConfirmReadyProfiles,
  controllerConfirmProfile,
  controllerResetProfileToReview,
  controllerSetHomeGroup,
} from "./profileReviewController";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Profile review controller smoke test failed: ${message}`);
  }
}

export function runProfileReviewControllerSmokeTest(): void {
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

  const initial = buildProfileReviewControllerState(rows);
  assert(initial.viewModel.counts.total === 2, "Initial state should include two rows.");
  assert(initial.viewModel.counts.unassigned === 1, "Initial state should include one unassigned non-admin profile.");

  const blockedConfirm = controllerConfirmProfile(initial, "001306");
  assert(!blockedConfirm.changed, "Unassigned profile should not confirm.");

  const assigned = controllerSetHomeGroup(initial, "001306", "CC_SHIFTS");
  assert(assigned.changed, "Setting home group should change state.");
  assert(assigned.state.existingProfiles["001306"]?.homeGroup === "CC_SHIFTS", "Controller should store updated homeGroup.");

  const confirmed = controllerConfirmProfile(assigned.state, "001306");
  assert(confirmed.changed, "Assigned valid profile should confirm.");
  assert(confirmed.state.existingProfiles["001306"]?.reviewStatus === "confirmed", "Confirmed profile should be stored.");

  const reset = controllerResetProfileToReview(confirmed.state, "001306");
  assert(reset.changed, "Reset should change state.");
  assert(reset.state.existingProfiles["001306"]?.reviewStatus === "needs_review", "Reset should mark profile needs_review.");

  const bulk = controllerBulkConfirmReadyProfiles(assigned.state);
  assert(bulk.changed, "Bulk confirm should confirm at least the assigned profile.");
  assert(bulk.state.existingProfiles["001306"]?.reviewStatus === "confirmed", "Bulk confirm should store confirmed profile.");

  const missing = controllerSetHomeGroup(initial, "404", "CC_SHIFTS");
  assert(!missing.changed, "Missing employee should not change state.");
}
