export type SchedulingNextPhaseRiskLevel =
  | "low"
  | "medium"
  | "high";

export interface SchedulingNextPhaseStep {
  order: number;
  title: string;
  riskLevel: SchedulingNextPhaseRiskLevel;
  mustHaveCodexReview: boolean;
  firebaseRequired: boolean;
  assignmentRequired: boolean;
  description: string;
  safetyBoundary: string;
}

export interface SchedulingNextPhaseRoadmap {
  localOnly: true;
  currentPhase: "foundation_closeout";
  recommendedNextStep: string;
  steps: SchedulingNextPhaseStep[];
}

export function buildSchedulingNextPhaseRoadmap(): SchedulingNextPhaseRoadmap {
  return {
    localOnly: true,
    currentPhase: "foundation_closeout",
    recommendedNextStep: "Run Codex foundation closeout review before adding new scheduling behavior.",
    steps: [
      {
        order: 1,
        title: "Codex foundation closeout review",
        riskLevel: "low",
        mustHaveCodexReview: true,
        firebaseRequired: false,
        assignmentRequired: false,
        description: "Review all foundation files, feature gates, UI preview panels, and docs.",
        safetyBoundary: "Audit only. No code behavior changes unless fixes are required.",
      },
      {
        order: 2,
        title: "Owner coverage target entry UI - local only",
        riskLevel: "medium",
        mustHaveCodexReview: true,
        firebaseRequired: false,
        assignmentRequired: false,
        description: "Allow owner to enter draft local coverage targets for preview.",
        safetyBoundary: "Local state only. No Firebase writes. No assignments.",
      },
      {
        order: 3,
        title: "Manual assignment draft - local only",
        riskLevel: "high",
        mustHaveCodexReview: true,
        firebaseRequired: false,
        assignmentRequired: true,
        description: "Create a local-only assignment draft concept with undo and blockers.",
        safetyBoundary: "No Firebase. No publish. No existing schedule changes.",
      },
      {
        order: 4,
        title: "Firebase read-only profile/coverage source",
        riskLevel: "high",
        mustHaveCodexReview: true,
        firebaseRequired: true,
        assignmentRequired: false,
        description: "Read scheduling profiles and targets from an approved read-only path.",
        safetyBoundary: "Read-only only. No writes. No existing collection mutations.",
      },
      {
        order: 5,
        title: "Guarded Firebase draft writes",
        riskLevel: "high",
        mustHaveCodexReview: true,
        firebaseRequired: true,
        assignmentRequired: true,
        description: "Write scheduling drafts only to a new approved draft collection.",
        safetyBoundary: "New collection only. Owner approval required. No publish.",
      },
      {
        order: 6,
        title: "Publish integration design",
        riskLevel: "high",
        mustHaveCodexReview: true,
        firebaseRequired: true,
        assignmentRequired: true,
        description: "Design how approved drafts could become official schedules.",
        safetyBoundary: "Design first. No implementation until owner approval.",
      },
    ],
  };
}
