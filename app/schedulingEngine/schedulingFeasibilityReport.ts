import type { SchedulingCapacityReport } from "./schedulingCoreTypes";

export interface SchedulingFeasibilityReport {
  canGenerateDraft: boolean;
  blockers: string[];
  warnings: string[];
  recommendedNextActions: string[];
  ownerSummary: string[];
}

export function buildSchedulingFeasibilityReport(report: SchedulingCapacityReport): SchedulingFeasibilityReport {
  const blockers: string[] = [];
  const warnings: string[] = [];
  const recommendedNextActions: string[] = [];

  if (report.missingDataSlots > 0) {
    blockers.push(`${report.missingDataSlots} coverage need(s) have missing data.`);
    recommendedNextActions.push("Fix the coverage need date, area, code, or required count.");
  }
  if (report.blockedSlots > 0) {
    blockers.push(`${report.blockedSlots} coverage need(s) have no available employees.`);
    recommendedNextActions.push("Review Assigned Team, eligible codes, leave, and exceptions.");
  }
  if (report.shortSlots > 0) {
    warnings.push(`${report.shortSlots} coverage need(s) are short by ${report.totalShortageCount} total employee(s).`);
    recommendedNextActions.push("Adjust demand or add eligible available staff before publishing.");
  }
  if (report.profileIssues.length > 0) {
    warnings.push(`${report.profileIssues.length} staff profile issue(s) need review.`);
    recommendedNextActions.push("Return to Prepare Staff and complete missing scheduling profile fields.");
  }

  const ownerSummary = [
    `${report.slots.length} coverage need(s) checked.`,
    `${report.okSlots} OK, ${report.shortSlots} short, ${report.blockedSlots} blocked, ${report.missingDataSlots} missing data.`,
  ];
  if (report.totalShortageCount > 0) {
    ownerSummary.push(`${report.totalShortageCount} total employee assignment(s) are missing from demand.`);
  }

  return {
    canGenerateDraft: blockers.length === 0,
    blockers,
    warnings,
    recommendedNextActions: [...new Set(recommendedNextActions)],
    ownerSummary,
  };
}
