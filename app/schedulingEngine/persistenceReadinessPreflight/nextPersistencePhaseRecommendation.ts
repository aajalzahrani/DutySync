import { buildPersistenceReadinessPreflightReport } from "./persistenceReadinessPreflightReport";

export interface NextPersistencePhaseRecommendation {
  localOnly: true;
  dryRunOnly: true;
  canStartRealFirebasePhaseNow: false;
  requiresCodexReviewFirst: true;
  recommendedPhaseName: "Phase Patch 325-348 - First Controlled Draft Persistence Design";
  recommendedScopeLines: readonly string[];
  forbiddenLines: readonly string[];
}

export function buildNextPersistencePhaseRecommendation(): NextPersistencePhaseRecommendation {
  const report = buildPersistenceReadinessPreflightReport();

  return {
    localOnly: true,
    dryRunOnly: true,
    canStartRealFirebasePhaseNow: false,
    requiresCodexReviewFirst: true,
    recommendedPhaseName: "Phase Patch 325-348 - First Controlled Draft Persistence Design",
    recommendedScopeLines: [
      `Preflight status: ${report.status}`,
      "Run Codex review for Phase 253-324 first.",
      "Next phase may design a controlled Firebase draft persistence adapter.",
      "Do not enable writes until review approves exact collection, schema, rules, and rollback.",
      "Keep assignments and publish blocked.",
    ],
    forbiddenLines: [
      "No immediate Firebase write enablement.",
      "No assignment draft creation.",
      "No employee assignment.",
      "No production employee selection.",
      "No workspace mutation.",
      "No publish execution.",
      "No auto scheduler execution.",
    ],
  };
}
