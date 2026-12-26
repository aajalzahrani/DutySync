import type { DailyClinicalArea, DailyClinicalRating, DailyClinicalAmbulatoryTrackId } from '../../functions/shared/domain/dailyClinicalProgress';

export type DailyClinicalProgressStatus = 'draft' | 'returned_to_trainee' | 'pending_trainer' | 'returned_to_trainer' | 'pending_educator' | 'finalized';
export type DailyClinicalEvaluationDomain = 'communication' | 'knowledge' | 'practical_skills' | 'professionalism';

export type DailyClinicalAssignedEducator = {
  employeeId: string;
  name: string;
  assignedAtMs: number;
};

export type DailyClinicalTimelineChange = {
  key: string;
  label: string;
  section: string;
  before: string;
  after: string;
  kind: 'value' | 'text' | 'rating';
};

export type DailyClinicalTimelineEvent = {
  id: string;
  action: string;
  actionLabel: string;
  actorRole: 'orientee' | 'preceptor' | 'educator' | 'system';
  actorEmployeeId: string;
  actorName: string;
  statusFrom: DailyClinicalProgressStatus | '';
  statusTo: DailyClinicalProgressStatus;
  atMs: number;
  revision: number;
  returnReason: string;
  systemReason: string;
  changeSummary: string[];
  changes: DailyClinicalTimelineChange[];
  baselineAvailable: boolean;
};

export type DailyClinicalSummativeInsight = {
  finalizedCount: number;
  averageScore: number;
  percentageScore: number;
  latestScore: number;
  previousScore: number;
  latestEvaluationAtMs: number;
};

export type DailyClinicalFocusItem = {
  id: string;
  label: string;
  unit: string;
  state: 'below_one' | 'no_previous_entry';
  total: number;
  recordedDays: number;
};

export type DailyClinicalPreceptorInsights = {
  summative: DailyClinicalSummativeInsight;
  dailyStatistics: {
    priorFinalizedRecords: number;
    focusItems: DailyClinicalFocusItem[];
  };
};

export type DailyClinicalProgressContext = {
  traineeName: string;
  dateKey: string;
  eligible: boolean;
  reason: string;
  area: DailyClinicalArea | '';
  areaLabel: string;
  trackId: DailyClinicalAmbulatoryTrackId | '';
  trackLabel: string;
  requiresTrainer: boolean;
  trainerScheduleCode: string;
  shiftCode: string;
  shift: string;
  section: string;
  category: string;
  unit: string;
  trainerEmployeeId: string;
  trainerName: string;
  trainerEmail: string;
  trainerMatchStatus: 'matched' | 'unmatched' | 'unassigned' | 'not_required';
  assignedEducatorEmployeeId: string;
  assignedEducatorName: string;
  assignedEducatorAssignedAtMs: number;
};

export type DailyClinicalProgressRecord = {
  id: string;
  schemaVersion: number;
  templateVersion: number;
  area: DailyClinicalArea;
  sourceForm: string;
  trackId: DailyClinicalAmbulatoryTrackId | '';
  trackLabel: string;
  requiresTrainer: boolean;
  trainerScheduleCode: string;
  status: DailyClinicalProgressStatus;
  directoryId: string;
  orienteeId: string;
  traineeName: string;
  traineeEmail: string;
  traineeLevel: string;
  dateKey: string;
  shiftCode: string;
  shift: string;
  section: string;
  category: string;
  unit: string;
  trainerEmployeeId: string;
  trainerName: string;
  trainerEmail: string;
  assignedEducatorEmployeeId: string;
  assignedEducatorName: string;
  assignedEducatorAssignedAtMs: number;
  statistics: Record<string, number>;
  trainerVerifiedStatistics: Record<string, number>;
  educatorVerifiedStatistics: Record<string, number>;
  education: Record<string, number>;
  observationOnly: boolean;
  shiftSatisfaction: number;
  traineeReflection: string;
  trainerRatings: Partial<Record<DailyClinicalEvaluationDomain, DailyClinicalRating>>;
  trainerCriterionComments: Partial<Record<DailyClinicalEvaluationDomain, string>>;
  educatorRatings: Partial<Record<DailyClinicalEvaluationDomain, DailyClinicalRating>>;
  educatorCriterionComments: Partial<Record<DailyClinicalEvaluationDomain, string>>;
  preceptorComment: string;
  assignment: string;
  trainerReturnReason: string;
  educatorComment: string;
  educatorReturnReason: string;
  actionDueAtMs: number;
  lastActionAtMs: number;
  lastActionByName: string;
  lastActionType: string;
  preceptorAutoProcessed?: boolean;
  preceptorAutoProcessedAtMs?: number;
  firstTraineeSubmittedAtMs?: number;
  lastTraineeResubmittedAtMs?: number;
  traineeSubmissionDueAtMs?: number;
  traineeSubmissionDueSource?: string;
  lateEntry?: boolean;
  lateEntryVerified?: boolean;
  revision: number;
  createdAtMs: number;
  updatedAtMs: number;
  traineeSubmittedAtMs: number;
  trainerApprovedAtMs: number;
  trainerReturnedAtMs: number;
  educatorApprovedAtMs: number;
  finalizedAtMs: number;
  finalizedByName: string;
  timeline: DailyClinicalTimelineEvent[];
};

export type DailyClinicalHomeData = {
  todayDateKey: string;
  context: DailyClinicalProgressContext;
  record: DailyClinicalProgressRecord | null;
};

export type DailyClinicalTrainerContent = DailyClinicalProgressRecord & {
  reviewType: 'daily_clinical_progress';
  preceptorInsights: DailyClinicalPreceptorInsights;
};

export type DailyClinicalQueueItem = {
  id: string;
  directoryId: string;
  orienteeId: string;
  traineeName: string;
  dateKey: string;
  area: DailyClinicalArea;
  areaLabel: string;
  trackId: DailyClinicalAmbulatoryTrackId | '';
  trackLabel: string;
  requiresTrainer: boolean;
  trainerEmployeeId: string;
  trainerName: string;
  assignedEducatorEmployeeId: string;
  assignedEducatorName: string;
  status: DailyClinicalProgressStatus;
  updatedAtMs: number;
  actionDueAtMs: number;
};

export type DailyClinicalProgressTrendPoint = {
  recordId: string;
  dateKey: string;
  averageScore: number;
};

export type DailyClinicalProgressEvidence = {
  id: string;
  label: string;
  count: number;
  recordIds: string[];
};

export type DailyClinicalProgressHistoryItem = {
  id: string;
  dateKey: string;
  area: DailyClinicalArea;
  areaLabel: string;
  trackId: DailyClinicalAmbulatoryTrackId | '';
  trackLabel: string;
  requiresTrainer: boolean;
  status: DailyClinicalProgressStatus;
  trainerName: string;
  assignedEducatorName: string;
  updatedAtMs: number;
  finalizedAtMs: number;
  averageScore: number;
};

export type DailyClinicalProgressProfile = {
  trainee: {
    directoryId: string;
    orienteeId: string;
    displayName: string;
    level: string;
    startDate: string;
    finishDate: string;
    assignedEducatorEmployeeId: string;
    assignedEducatorName: string;
  };
  completion: {
    totalRecords: number;
    finalized: number;
    inProgress: number;
    completionRate: number;
  };
  statusCounts: Record<string, number>;
  trends: DailyClinicalProgressTrendPoint[];
  exposureTotals: DailyClinicalProgressEvidence[];
  exposureGaps: DailyClinicalProgressEvidence[];
  repeatedCoachingAreas: DailyClinicalProgressEvidence[];
  history: DailyClinicalProgressHistoryItem[];
};

export type DailyClinicalDashboardData = {
  viewerEmployeeId?: string;
  summary: {
    draft: number;
    returnedToTrainee: number;
    pendingTrainer: number;
    returnedToTrainer: number;
    pendingEducator: number;
    finalized: number;
  };
  pendingEducator: DailyClinicalQueueItem[];
  withPreceptor: DailyClinicalQueueItem[];
};
