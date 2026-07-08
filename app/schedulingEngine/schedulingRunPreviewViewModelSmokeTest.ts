import { buildSchedulingRunPreviewViewModel } from "./schedulingRunPreviewViewModel";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`Scheduling run preview view model smoke test failed: ${message}`);
  }
}

export function runSchedulingRunPreviewViewModelSmokeTest(): void {
  const preview = buildSchedulingRunPreviewViewModel({
    summary: {
      runLabel: "Owner preview run",
      canGenerateDraft: true,
      canSaveDraft: true,
      canPublish: true,
      assignmentCount: 3,
      blockingIssueCount: 0,
      warningIssueCount: 1,
      conflictCount: 0,
      workloadEmployeeCount: 3,
    },
  });

  assert(preview.title === "Scheduling Preview", "Preview title should be stable.");
  assert(preview.subtitle === "Owner preview run", "Preview subtitle should use run label when present.");
  assert(preview.isReadOnly === true, "Preview must be read-only.");
  assert(preview.canSaveDraft === false, "Preview must not expose save action.");
  assert(preview.canPublish === false, "Preview must not expose publish action.");
  assert(preview.primarySeverity === "warning", "Warnings should set warning severity when no blockers exist.");
  assert(preview.metrics.length === 5, "Preview should expose compact metrics.");
  assert(preview.sections.length === 3, "Preview should expose draft, review, and publish sections.");
  assert(
    preview.sections.some((section) => section.id === "publish" && section.statusLabel === "Locked in preview mode"),
    "Publish section should stay locked.",
  );

  const blockedPreview = buildSchedulingRunPreviewViewModel({
    analyzer: {
      canGenerateDraft: false,
      blockingIssues: [{ message: "No candidates" }],
      warningIssues: [],
    },
    draft: {
      assignments: [],
    },
    conflicts: {
      conflicts: [{ message: "Double booked" }],
    },
  });

  assert(blockedPreview.primarySeverity === "blocking", "Blockers or conflicts should set blocking severity.");
  assert(blockedPreview.canPublish === false, "Blocked preview must still not publish.");
  assert(blockedPreview.metrics.some((metric) => metric.id === "conflicts" && metric.value === "1"), "Conflicts should be counted.");
}
