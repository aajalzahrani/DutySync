import type { StaffDirectoryRow } from "./staffDirectoryMapper";
import {
  buildSchedulingProfileImportDryRun,
  getDryRunBlockingReasons,
  getDryRunProfilesNeedingReview,
  getDryRunProfilesReadyForPayload,
} from "./profileImportDryRun";
import {
  buildSchedulingReadinessReport,
  formatSchedulingReadinessReport,
} from "./readinessReport";
import {
  getBlockedSchedulingActivationItems,
  isSchedulingActivationStageReady,
} from "./activationChecklist";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Profile import dry run smoke test failed: ${message}`);
  }
}

export function runProfileImportDryRunSmokeTest(): void {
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

  const dryRun = buildSchedulingProfileImportDryRun({
    rows,
    context: {
      source: "profileReview",
      nowIso: "2026-07-07T00:00:00.000Z",
      actorEmployeeId: "admin",
      actorEmail: "admin@example.com",
    },
  });

  assert(dryRun.summary.totalRows === 2, "Dry run should include all rows.");
  assert(dryRun.profiles.length === 2, "Dry run should create profile candidates.");
  assert(dryRun.validPayloads.length === 2, "Generated sample profiles should produce valid payloads.");
  assert(dryRun.invalidPayloads.length === 0, "Generated sample profiles should not have invalid payloads.");
  assert(dryRun.exportPackage.csv.includes("employeeId"), "Dry run should include CSV export package.");

  const needingReview = getDryRunProfilesNeedingReview(dryRun);
  assert(needingReview.length >= 1, "Dry run should identify profiles needing review.");

  const readyForPayload = getDryRunProfilesReadyForPayload(dryRun);
  assert(readyForPayload.length === 2, "Dry run should identify valid payload profiles.");

  const reasons = getDryRunBlockingReasons(dryRun);
  assert(reasons.some((reason) => reason.includes("UNASSIGNED")), "Dry run should warn about unassigned homeGroup.");

  const report = buildSchedulingReadinessReport(dryRun);
  assert(report.verdict === "ready_with_warnings", "Dry run should be ready with warnings, not fully approved.");
  assert(!report.firebaseConnected, "Readiness report should keep Firebase disconnected.");
  assert(!report.writesEnabled, "Readiness report should keep writes disabled.");

  const formatted = formatSchedulingReadinessReport(report);
  assert(formatted.includes("Verdict:"), "Formatted readiness report should include verdict.");

  assert(!isSchedulingActivationStageReady("hidden_preview"), "Hidden preview should not be fully ready until smoke command is approved.");
  assert(getBlockedSchedulingActivationItems().length > 0, "Checklist should show remaining activation work.");
}
