import { buildSchedulingFinalReleaseReadinessReport } from "./schedulingFinalReleaseReadinessReport";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling final release readiness report smoke test failed: ${message}`);
  }
}

export function runSchedulingFinalReleaseReadinessReportSmokeTest(): void {
  const report = buildSchedulingFinalReleaseReadinessReport({
    latestCommit: "local",
    typeScriptPassed: true,
    smokePassed: true,
    smokeCount: 96,
    gitClean: true,
    draftSaveStatus: "isolated Firestore enabled",
    publishStatus: "dry-run only",
    rollbackStatus: "dry-run only",
    livePublishPathVerified: false,
    manualQaPassed: false,
  });

  assert(report.canRecommendExpoUpdate === true, "Passing JS validation can recommend internal Expo update.");
  assert(report.canRecommendProductionBuild === false, "Unverified live publish should not recommend production build.");
  assert(report.firebaseFunctionsDeployRequired === false, "Scheduling UI/contracts should not require functions deploy.");
  assert(report.ownerDecisionsNeeded.length === 3, "Owner path decisions should remain explicit.");

  const liveButUntested = buildSchedulingFinalReleaseReadinessReport({
    latestCommit: "local",
    typeScriptPassed: true,
    smokePassed: true,
    smokeCount: 101,
    gitClean: true,
    draftSaveStatus: "isolated Firestore enabled",
    publishStatus: "versioned Firestore enabled",
    rollbackStatus: "live enabled",
    livePublishPathVerified: true,
    manualQaPassed: false,
  });
  assert(liveButUntested.canRecommendProductionBuild === false, "Manual QA must pass before production build recommendation.");
}
