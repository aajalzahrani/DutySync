import { buildPersistenceReadinessChecks } from "./persistenceReadinessChecks";
import type { PersistenceReadinessPreflightReport } from "./persistenceReadinessPreflightTypes";

export function buildPersistenceReadinessPreflightReport(): PersistenceReadinessPreflightReport {
  const checks = buildPersistenceReadinessChecks();
  const readyForCodexReview = checks.every((check) => check.passed);

  return {
    localOnly: true,
    dryRunOnly: true,
    status: readyForCodexReview ? "ready_for_codex_review_only" : "not_ready_for_real_persistence",
    readyForCodexReview,
    readyForRealPersistence: false,
    readyForFirebaseWrite: false,
    readyForAssignments: false,
    readyForPublish: false,
    checks,
  };
}
