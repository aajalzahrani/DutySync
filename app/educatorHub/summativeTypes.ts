import type { SummativeRating } from './summativeTemplateV1';
import type { TraineeEventItem } from './educatorHubTypes';

export type SummativeStatus = 'pending_trainee_review' | 'pending_final_approval' | 'review_requested' | 'finalized' | 'rejected';
export type SummativeDecision = 'accept' | 'request_review';
export type SummativeLevel = 'beginner' | 'intermediate' | 'advanced';
export type SummativeReviewResolution = 'revised' | 'maintained' | 'finalized_override' | 'rejected';

export type SummativeScoreSection = { totalPoints: number; ratedCount: number; averageScore: number; percentageScore: number };
export type SummativeScore = { totalPoints: number; ratedCount: number; averageScore: number; percentageScore: number; sections: Record<string, SummativeScoreSection> };

export type SummativeReviewHistoryEntry = {
  round: number;
  traineeDecision: 'request_review';
  traineeReflection: string;
  traineeRespondedAtMs: number;
  resolution: SummativeReviewResolution | string;
  evaluatorResponse: string;
  resolvedAtMs: number;
  resolvedByEmployeeId: string;
  resolvedByName: string;
  previousResponses?: Record<string, SummativeRating>;
  previousCriterionComments?: Record<string, string>;
  previousEducatorNoteAssignment?: string;
  previousPreceptorRecommendations?: string;
  previousPrecepteeRecommendations?: string;
};

export type SummativePreceptorOption = {
  employeeDocumentId: string;
  employeeId: string;
  displayName: string;
  email: string;
  role?: string;
};

export type SummativeCenterItem = {
  id: string;
  directoryId: string;
  traineeKey: string;
  traineeName: string;
  orienteeId: string;
  dateKey: string;
  level: string;
  status: SummativeStatus;
  statusLabel: string;
  evaluatorEmployeeId: string;
  evaluatorName: string;
  averageScore: number;
  percentageScore: number;
  traineeDecision: string;
  finalizedWithOpenReview?: boolean;
  rejectionReason?: string;
  updatedAtMs: number;
  activeEvent?: TraineeEventItem | null;
};

export type SummativeOverview = {
  pendingTraineeReviewCount: number;
  pendingFinalApprovalCount: number;
  reviewRequestedCount: number;
  finalizedCount: number;
  rejectedCount: number;
  totalEvaluations: number;
};

export type SummativeCenterData = {
  overview: SummativeOverview;
  queue: SummativeCenterItem[];
  recentFinalized: SummativeCenterItem[];
  accessReason?: string;
};

export type SummativePerformanceSummary = {
  traineeKey: string;
  directoryId: string;
  traineeName: string;
  orienteeId: string;
  level: string;
  finalizedCount: number;
  totalPoints: number;
  ratedCount: number;
  averageScore: number;
  percentageScore: number;
  latestScore: number;
  previousScore: number;
  latestScorePercent: number;
  previousScorePercent: number;
  latestEvaluationAtMs: number;
  sections: Record<string, { totalPoints: number; ratedCount: number }>;
};

export type SummativeTraineeSummary = {
  traineeKey: string;
  directoryId: string;
  traineeName: string;
  orienteeId: string;
  totalEvaluations: number;
  pendingTraineeReviewCount: number;
  pendingFinalApprovalCount: number;
  reviewRequestedCount: number;
  finalizedCount: number;
  rejectedCount: number;
  latestEvaluationDateKey: string;
  latestEvaluationUpdatedAtMs: number;
  performance: SummativePerformanceSummary | null;
  activeEvent?: TraineeEventItem | null;
};

export type SummativeDashboardData = { overview: SummativeOverview; trainees: SummativeTraineeSummary[] };

export type SummativeEducatorDetails = SummativeCenterItem & {
  templateVersion: number;
  schemaVersion: number;
  traineeName: string;
  precepteeEmail: string;
  evaluatorEmail: string;
  preceptorEmployeeDocumentId?: string;
  preceptorEmployeeId: string;
  preceptorName: string;
  preceptorEmail: string;
  shift: string;
  section: string;
  category: string;
  unit: string;
  workloadHandled: number;
  workloadTotal: number;
  workloadPercent: number;
  totalMonths: number;
  responses: Record<string, SummativeRating>;
  criterionComments: Record<string, string>;
  score: SummativeScore;
  educatorNoteAssignment: string;
  preceptorRecommendations: string;
  precepteeRecommendations: string;
  traineeDecision: string;
  traineeReflection: string;
  traineeRespondedAtMs: number;
  reviewRound: number;
  reviewHistory: SummativeReviewHistoryEntry[];
  lastReviewResponse: string;
  lastReviewRespondedAtMs: number;
  lastReviewRespondedByName: string;
  submittedAtMs: number;
  updatedAtMs: number;
  finalizedAtMs: number;
  finalizedByName?: string;
  finalizedWithOpenReview?: boolean;
  rejectedAtMs?: number;
  rejectedByName?: string;
  rejectionReason?: string;
  revisionCount: number;
};

export type SummativeEducatorDetailsResult = {
  item: SummativeEducatorDetails;
  canFinalize: boolean;
  canRevise: boolean;
  canMaintain: boolean;
  canReject: boolean;
  canDelete: boolean;
  isHubAdmin: boolean;
};

export type MyEvaluationSummary = {
  traineeName: string;
  totalEvaluations: number;
  pendingTraineeReviewCount: number;
  pendingFinalApprovalCount: number;
  reviewRequestedCount: number;
  finalizedCount: number;
  rejectedCount: number;
  latestEvaluationDateKey: string;
};

// Orientee DTO intentionally contains no numeric performance score fields.
export type MyEvaluationItem = {
  id: string;
  templateVersion: number;
  status: SummativeStatus;
  statusLabel: string;
  directoryId: string;
  traineeName: string;
  orienteeId: string;
  dateKey: string;
  level: string;
  shift: string;
  section: string;
  category: string;
  unit: string;
  workloadHandled: number;
  workloadTotal: number;
  workloadPercent: number;
  totalMonths: number;
  evaluatorName: string;
  preceptorName: string;
  responses: Record<string, SummativeRating>;
  criterionComments: Record<string, string>;
  educatorNoteAssignment: string;
  preceptorRecommendations: string;
  precepteeRecommendations: string;
  traineeDecision: string;
  traineeReflection: string;
  traineeRespondedAtMs: number;
  reviewRound: number;
  reviewHistory: SummativeReviewHistoryEntry[];
  lastReviewResponse: string;
  lastReviewRespondedAtMs: number;
  lastReviewRespondedByName: string;
  submittedAtMs: number;
  updatedAtMs: number;
  finalizedAtMs: number;
  finalizedByName?: string;
  finalizedWithOpenReview?: boolean;
  rejectedAtMs?: number;
  rejectedByName?: string;
  rejectionReason?: string;
};

export type SubmitSummativeInput = {
  clientRequestId: string;
  directoryId: string;
  dateKey: string;
  scheduleId: string;
  shift: string;
  section: string;
  category: string;
  unit: string;
  preceptorEmployeeDocumentId?: string;
  preceptorEmployeeId: string;
  workloadHandled: number;
  workloadTotal: number;
  totalMonths: number;
  level: SummativeLevel;
  responses: Record<string, SummativeRating>;
  criterionComments: Record<string, string>;
  educatorNoteAssignment: string;
  preceptorRecommendations: string;
  precepteeRecommendations: string;
};
