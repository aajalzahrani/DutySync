import { SCHEDULING_FEATURES } from "./features";
import { SCHEDULING_COLLECTIONS } from "./defaults";
import { SCHEDULING_IMPLEMENTATION_RUNBOOK } from "./implementationRunbook";
import { SCHEDULING_ACTIVATION_CHECKLIST } from "./activationChecklist";
import { SCHEDULING_FIREBASE_READ_ONLY_PLAN } from "./firebaseReadOnlyPlan";
import { SCHEDULING_READ_ONLY_INTEGRATION_STEPS } from "./readOnlyIntegrationPlan";

export interface SchedulingMilestoneReport {
  title: string;
  phase: string;
  safeStatus: boolean;
  featureFlags: typeof SCHEDULING_FEATURES;
  collections: typeof SCHEDULING_COLLECTIONS;
  completedAreas: string[];
  inProgressAreas: string[];
  blockedAreas: string[];
  nextRecommendedPhase: string;
  buildRequired: boolean;
  updateRequired: boolean;
  firebaseDeployRequired: boolean;
}

export function buildSchedulingMilestoneReport(): SchedulingMilestoneReport {
  const completedAreas = SCHEDULING_IMPLEMENTATION_RUNBOOK
    .filter((step) => step.status === "done")
    .map((step) => `${step.stage}: ${step.title}`);

  const inProgressAreas = SCHEDULING_IMPLEMENTATION_RUNBOOK
    .filter((step) => step.status === "in_progress")
    .map((step) => `${step.stage}: ${step.title}`);

  const blockedAreas = [
    ...SCHEDULING_IMPLEMENTATION_RUNBOOK
      .filter((step) => step.status === "blocked" || step.status === "not_started")
      .map((step) => `${step.stage}: ${step.title}`),
    ...SCHEDULING_READ_ONLY_INTEGRATION_STEPS
      .filter((step) => step.status === "blocked")
      .map((step) => `read_only_integration: ${step.title}`),
  ];

  return {
    title: "Scheduling Engine Milestone Report",
    phase: "hidden_ui_and_read_only_planning",
    safeStatus: true,
    featureFlags: SCHEDULING_FEATURES,
    collections: SCHEDULING_COLLECTIONS,
    completedAreas,
    inProgressAreas,
    blockedAreas,
    nextRecommendedPhase: "owner_review_then_hidden_preview_decision",
    buildRequired: false,
    updateRequired: false,
    firebaseDeployRequired: false,
  };
}

export function formatSchedulingMilestoneReport(report: SchedulingMilestoneReport = buildSchedulingMilestoneReport()): string {
  return [
    report.title,
    `Phase: ${report.phase}`,
    `Safe status: ${report.safeStatus ? "yes" : "no"}`,
    `Build required: ${report.buildRequired ? "yes" : "no"}`,
    `Update required: ${report.updateRequired ? "yes" : "no"}`,
    `Firebase deploy required: ${report.firebaseDeployRequired ? "yes" : "no"}`,
    `Profiles collection: ${report.collections.profiles}`,
    `Read-only plan status: ${SCHEDULING_FIREBASE_READ_ONLY_PLAN.status}`,
    `Completed: ${report.completedAreas.length}`,
    `In progress: ${report.inProgressAreas.length}`,
    `Blocked/not started: ${report.blockedAreas.length}`,
    `Next: ${report.nextRecommendedPhase}`,
  ].join("\n");
}

export function getSchedulingRemainingWorkEstimate(): {
  beforeHiddenPreview: string[];
  beforeFirebaseRead: string[];
  beforeFirebaseWrite: string[];
  beforeScheduler: string[];
} {
  return {
    beforeHiddenPreview: [
      "Run full TypeScript check.",
      "Run or manually review smoke test registry.",
      "Owner approves hidden preview route exposure.",
      "Decide where the hidden entry should live.",
    ],
    beforeFirebaseRead: [
      "Owner approves read-only Firebase integration.",
      "Implement actual Firebase read adapter.",
      "Verify Firestore rules/read access.",
      "Keep writes disabled.",
    ],
    beforeFirebaseWrite: [
      "Approve profile review workflow.",
      "Implement guarded writes to schedulingV1_profiles only.",
      "Add audit metadata.",
      "Validate before every write.",
    ],
    beforeScheduler: [
      "Approve profile data quality.",
      "Build analyzer first.",
      "Build draft scheduler only.",
      "Keep publish manual and owner-approved.",
    ],
  };
}
