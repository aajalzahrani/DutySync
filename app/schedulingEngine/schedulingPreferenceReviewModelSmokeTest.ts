import { buildLocalSchedulingPreferencePreviewData } from "./schedulingPreferenceLocalPreviewData";
import {
  buildSchedulingPreferenceReviewModel,
  buildSchedulingPreferenceReviewRow,
  formatSchedulingPreferenceReviewSummary,
} from "./schedulingPreferenceReviewModel";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling preference review model smoke test failed: ${message}`);
  }
}

export function runSchedulingPreferenceReviewModelSmokeTest(): void {
  const preferences = buildLocalSchedulingPreferencePreviewData();
  assert(preferences.length === 3, "Local preview data should include three profiles.");

  const firstRow = buildSchedulingPreferenceReviewRow(preferences[0]);
  assert(firstRow.employeeId === "000101", "Employee ID should preserve leading zeros.");
  assert(firstRow.preferredShifts.includes("Day"), "First preview profile should prefer Day.");
  assert(firstRow.avoidedShifts.includes("Night"), "First preview profile should avoid Night.");
  assert(firstRow.requiresRamadanReview, "Muslim preview profile should require Ramadan review.");

  const model = buildSchedulingPreferenceReviewModel(preferences);
  assert(model.total === 3, "Review model should include all local preview profiles.");
  assert(model.invalid === 0, "Local preview data should not have validation errors.");
  assert(model.needsOwnerReview >= 2, "Preview should show owner review workload.");

  const summary = formatSchedulingPreferenceReviewSummary(model);
  assert(summary.includes("Total preference profiles: 3"), "Summary should include total.");
  assert(summary.includes("Needs owner review:"), "Summary should include owner review count.");
}
