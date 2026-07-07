import { buildNextPersistencePhaseRecommendation } from "./nextPersistencePhaseRecommendation";
import { buildPersistenceReadinessPreflightReport } from "./persistenceReadinessPreflightReport";

export interface PersistenceReadinessPreflightSummary {
  localOnly: true;
  dryRunOnly: true;
  readyForCodexReview: boolean;
  readyForRealPersistence: false;
  readyForFirebaseWrite: false;
  checkPassedCount: number;
  checkTotalCount: number;
  summaryLines: readonly string[];
  recommendationLines: readonly string[];
  forbiddenLines: readonly string[];
}

export function summarizePersistenceReadinessPreflight(): PersistenceReadinessPreflightSummary {
  const report = buildPersistenceReadinessPreflightReport();
  const recommendation = buildNextPersistencePhaseRecommendation();
  const checkPassedCount = report.checks.filter((check) => check.passed).length;

  return {
    localOnly: true,
    dryRunOnly: true,
    readyForCodexReview: report.readyForCodexReview,
    readyForRealPersistence: false,
    readyForFirebaseWrite: false,
    checkPassedCount,
    checkTotalCount: report.checks.length,
    summaryLines: [
      `Preflight status: ${report.status}`,
      `Checks passed: ${checkPassedCount}/${report.checks.length}`,
      `Ready for Codex review: ${report.readyForCodexReview ? "yes" : "no"}`,
      "Real persistence is still disabled.",
      "Firebase writes are still disabled.",
    ],
    recommendationLines: recommendation.recommendedScopeLines,
    forbiddenLines: recommendation.forbiddenLines,
  };
}
