import { buildEmployeeProfileDataQualityPreview } from "./employeeProfileDataQualityPreview";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Employee profile data quality preview smoke test failed: ${message}`);
  }
}

export function runEmployeeProfileDataQualityPreviewSmokeTest(): void {
  const preview = buildEmployeeProfileDataQualityPreview();
  const { summary } = preview;

  assert(preview.isSampleData === true, "Preview should explicitly identify sample data.");
  assert(preview.sampleRows.length === 3, "Preview should include a compact fixture set.");
  assert(summary.totalProfiles === 3, "Preview summary should include all sample profiles.");
  assert(summary.activeEmployees === 2, "Preview should identify active employees.");
  assert(summary.readyForDemand === 1, "Preview should expose one ready profile.");
  assert(summary.blockedForDemand === 1, "Preview should expose one demand blocker.");
  assert(summary.unknownReligion === 1, "Preview should keep Unknown religion visible.");
  assert(summary.metrics.length >= 10, "Preview should expose the full quality metric set.");
  assert(
    summary.metrics.some((metric) => metric.key === "validationErrors"),
    "Preview metrics should include validation errors.",
  );
  assert(
    summary.blockers.some((blocker) => blocker.reason === "unknown_religion_ramadan_review"),
    "Preview blockers should include Ramadan religion review.",
  );
}
