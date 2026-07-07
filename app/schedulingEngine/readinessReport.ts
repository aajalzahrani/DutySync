import type { SchedulingProfileImportDryRunResult } from "./profileImportDryRun";
import { getDryRunBlockingReasons } from "./profileImportDryRun";
import { getSchedulingFeatureGate } from "./featureGate";
import { SCHEDULING_MANUAL_ACCESS_NOTES } from "./manualAccessNotes";

export type SchedulingReadinessVerdict =
  | "ready_for_hidden_preview"
  | "ready_with_warnings"
  | "blocked";

export interface SchedulingReadinessReport {
  verdict: SchedulingReadinessVerdict;
  featureEnabled: boolean;
  safeHiddenStatus: boolean;
  firebaseConnected: boolean;
  writesEnabled: boolean;
  totalRows: number;
  needsReview: number;
  unassignedHomeGroup: number;
  invalidPayloads: number;
  blockingReasons: string[];
  warnings: string[];
  nextSteps: string[];
}

export function buildSchedulingReadinessReport(
  dryRun: SchedulingProfileImportDryRunResult,
): SchedulingReadinessReport {
  const featureGate = getSchedulingFeatureGate("schedulingEngineV1");
  const blockingReasons = getDryRunBlockingReasons(dryRun);
  const warnings: string[] = [];

  if (dryRun.summary.needsReview > 0) {
    warnings.push(`${dryRun.summary.needsReview} profile(s) still need review.`);
  }

  if (dryRun.summary.autoMapped > 0) {
    warnings.push(`${dryRun.summary.autoMapped} profile(s) were auto-mapped and should be spot-checked.`);
  }

  const hardBlocked = dryRun.summary.invalidPayloads > 0;
  const verdict: SchedulingReadinessVerdict = hardBlocked
    ? "blocked"
    : warnings.length > 0
      ? "ready_with_warnings"
      : "ready_for_hidden_preview";

  return {
    verdict,
    featureEnabled: featureGate.enabled,
    safeHiddenStatus: SCHEDULING_MANUAL_ACCESS_NOTES.safeToShipAsHiddenCode,
    firebaseConnected: false,
    writesEnabled: false,
    totalRows: dryRun.summary.totalRows,
    needsReview: dryRun.summary.needsReview,
    unassignedHomeGroup: dryRun.summary.unassignedHomeGroup,
    invalidPayloads: dryRun.summary.invalidPayloads,
    blockingReasons,
    warnings,
    nextSteps: [
      "Keep schedulingEngineV1 false by default.",
      "Review warnings before any real data connection.",
      "Start with hidden read-only preview only.",
      "Do not enable Firebase writes before owner approval.",
    ],
  };
}

export function formatSchedulingReadinessReport(report: SchedulingReadinessReport): string {
  return [
    `Verdict: ${report.verdict}`,
    `Feature enabled: ${report.featureEnabled ? "yes" : "no"}`,
    `Safe hidden status: ${report.safeHiddenStatus ? "yes" : "no"}`,
    `Firebase connected: ${report.firebaseConnected ? "yes" : "no"}`,
    `Writes enabled: ${report.writesEnabled ? "yes" : "no"}`,
    `Total rows: ${report.totalRows}`,
    `Needs review: ${report.needsReview}`,
    `Unassigned homeGroup: ${report.unassignedHomeGroup}`,
    `Invalid payloads: ${report.invalidPayloads}`,
    `Blocking reasons: ${report.blockingReasons.length > 0 ? report.blockingReasons.join("; ") : "-"}`,
    `Warnings: ${report.warnings.length > 0 ? report.warnings.join("; ") : "-"}`,
    `Next steps: ${report.nextSteps.join(" | ")}`,
  ].join("\n");
}
