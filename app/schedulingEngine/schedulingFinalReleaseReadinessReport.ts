export interface SchedulingFinalReleaseReadinessReportInput {
  latestCommit: string;
  typeScriptPassed: boolean;
  smokePassed: boolean;
  smokeCount: number;
  gitClean: boolean;
  draftSaveStatus: "dry-run only" | "isolated Firestore enabled" | "blocked pending owner path decision";
  publishStatus: "dry-run only" | "versioned Firestore enabled" | "blocked pending owner path decision";
  rollbackStatus: "dry-run only" | "live enabled" | "blocked pending owner path decision";
  livePublishPathVerified: boolean;
  manualQaPassed?: boolean;
}

export interface SchedulingFinalReleaseReadinessReport {
  canRecommendProductionBuild: boolean;
  canRecommendExpoUpdate: boolean;
  firebaseFunctionsDeployRequired: false;
  summary: readonly string[];
  ownerDecisionsNeeded: readonly string[];
}

export function buildSchedulingFinalReleaseReadinessReport(input: SchedulingFinalReleaseReadinessReportInput): SchedulingFinalReleaseReadinessReport {
  const validationPassed = input.typeScriptPassed && input.smokePassed && input.gitClean;
  const canRecommendProductionBuild = validationPassed && input.livePublishPathVerified && input.manualQaPassed === true;

  return {
    canRecommendProductionBuild,
    canRecommendExpoUpdate: validationPassed,
    firebaseFunctionsDeployRequired: false,
    summary: [
      `Latest commit: ${input.latestCommit}`,
      `Smoke tests: ${input.smokeCount}`,
      `Draft save: ${input.draftSaveStatus}`,
      `Publish: ${input.publishStatus}`,
      `Rollback: ${input.rollbackStatus}`,
      "Current live schedule behavior unchanged.",
      "Roster import/sync unchanged.",
      "Employee screens unchanged.",
    ],
    ownerDecisionsNeeded: input.livePublishPathVerified
      ? input.manualQaPassed
        ? ["Confirm production release timing after internal QA."]
        : ["Complete manual QA before production store update."]
      : [
          "Confirm the versioned schedule publish path.",
          "Confirm active schedule pointer behavior.",
          "Confirm rollback snapshot path before issuing the real next schedule.",
        ],
  };
}
