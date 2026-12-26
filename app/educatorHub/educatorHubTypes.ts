export type EducatorHubAccessReason = 'owner' | 'employee_8994' | 'education_9d' | 'weekend_duty';
export type SpotCheckResponseState = 'done' | 'review';
export type SpotCheckDecision = 'approved' | 'rejected';
export type SpotCheckStatus = 'pending_trainee_review' | 'pending_final_approval' | 'finalized';
export type SpotCheckLevel = 'beginner' | 'intermediate' | 'advanced';
import type { DailyClinicalPreceptorInsights, DailyClinicalTrainerContent } from '../dailyClinicalProgress/dailyClinicalProgressTypes';

export type TraineeReviewType = 'spot_check' | 'summative' | 'daily_clinical_progress';

export type TraineeEventImpactKind = 'unavailable' | 'code_change' | 'timing' | 'support' | 'other';
export type TraineeEventStatus = 'active' | 'cancelled';
export type TraineeEventType =
  | 'sick_leave'
  | 'emergency_leave'
  | 'death_leave'
  | 'absence'
  | 'code_change'
  | 'early_leave'
  | 'late_coming';

export type TraineeEventItem = {
  id: string;
  directoryId: string;
  stableKey: string;
  orienteeId: string;
  traineeName: string;
  traineeEmail: string;
  eventType: TraineeEventType | string;
  eventTypeLabel: string;
  impactKind: TraineeEventImpactKind;
  status: TraineeEventStatus | string;
  startDate: string;
  endDate: string;
  durationDays: number;
  affectedDates: string[];
  originalShiftCode: string;
  newShiftCode: string;
  shift: string;
  newShift: string;
  area: string;
  code: string;
  hours: number;
  lateMinutes?: number;
  reason: string;
  notes: string;
  createdAtMs: number;
  createdByEmployeeId: string;
  createdByName: string;
  updatedAtMs: number;
  updatedByEmployeeId: string;
  updatedByName: string;
  cancelledAtMs: number;
  cancelledByName: string;
  revision: number;
};

export type TraineeEventScheduleContext = {
  matched: boolean;
  dateKey: string;
  shiftCode: string;
  shift: string;
  area: string;
  section: string;
  unit: string;
  codeSuggestions: string[];
};

export type TraineeEventFormContext = {
  trainee: OrienteeHubRecord;
  schedule: TraineeEventScheduleContext;
  activeEvents: TraineeEventItem[];
};

export type TraineeEventReportPeriod = { id: string; startDate: string; endDate: string };
export type TraineeEventReport = {
  trainee: OrienteeHubRecord;
  periods: TraineeEventReportPeriod[];
  items: TraineeEventItem[];
  summary: {
    eventCount: number;
    activeCount: number;
    cancelledCount: number;
    totalAffectedDays: number;
    unavailableDays: number;
    typeTotals: Record<string, number>;
  };
  periodSummaries: Array<TraineeEventReportPeriod & { eventCount: number; affectedDayCount: number; unavailableDayCount: number }>;
  generatedAtMs: number;
};


export type TraineeEventOverviewRow = {
  trainee: OrienteeHubRecord;
  trainingMonths: number;
  eventCount: number;
  lateMinutes?: number;
  typeTotals: Record<string, number>;
};

export type TraineeEventOverviewReport = {
  periods: TraineeEventReportPeriod[];
  rows: TraineeEventOverviewRow[];
  summary: {
    traineeCount: number;
    eventCount: number;
    typeTotals: Record<string, number>;
  };
  asOfDate: string;
  generatedAtMs: number;
};

export type TraineeEventHomeData = {
  dateKey: string;
  selfEvent: TraineeEventItem | null;
  traineeEvents: Array<{ orienteeId: string; displayName: string; event: TraineeEventItem }>;
};

export type SaveTraineeEventInput = {
  eventId?: string;
  expectedRevision?: number;
  clientRequestId: string;
  directoryId: string;
  eventType: TraineeEventType | string;
  startDate: string;
  endDate: string;
  newShiftCode?: string;
  newShift?: 'day' | 'night' | string;
  code?: string;
  hours?: number;
  lateMinutes?: number;
  reason?: string;
  notes?: string;
};

export type EducatorDutyStaffOption = {
  employeeId: string;
  displayName: string;
  email: string;
  shift: string;
  section: string;
  category: string;
  unit: string;
  shiftCode: string;
};

export type EducatorDutyContext = {
  dateKey: string;
  matched: boolean;
  shift: string;
  section: string;
  category: string;
  unit: string;
  shiftOptions: string[];
  sectionOptions: string[];
  categoryOptions: string[];
  unitOptions: string[];
  preceptorCandidates: EducatorDutyStaffOption[];
  preceptorEmployeeId: string;
  expectedTrainerCode?: string;
  targetArea?: string;
  targetShift?: string;
  trainerMatchStatus?: 'matched' | 'unmatched' | 'unassigned';
  activeEvent?: TraineeEventItem | null;
};

export type EducatorOnDutyTraineeOption = {
  rosterIdentity: string;
  displayName: string;
  email: string;
  shiftCode: string;
  dutyContext: EducatorDutyContext;
  activeEvent?: TraineeEventItem | null;
};

export type EducatorHubHomeData = {
  todayDateKey: string;
  onDutyTrainees: EducatorOnDutyTraineeOption[];
  recent: TraineeSpotCheckSummary[];
};

export type OrienteeHubRecord = {
  directoryId: string;
  displayName: string;
  orienteeId: string;
  kfmcEmail: string;
  level: string;
  startDate: string;
  finishDate: string;
  orienteeActive: boolean;
  assignedEducatorEmployeeId?: string;
  assignedEducatorName?: string;
  assignedEducatorAssignedAtMs?: number;
  dutyContext?: EducatorDutyContext;
  activeEvent?: TraineeEventItem | null;
};

export type SpotCheckResponse = {
  state: SpotCheckResponseState;
  note?: string;
};

export type SpotCheckHistoryItem = {
  id: string;
  workflowVersion: number;
  status: SpotCheckStatus;
  statusLabel: string;
  dateKey: string;
  shift: string;
  section: string;
  category: string;
  unit: string;
  totalMonths: number;
  level: SpotCheckLevel | '';
  workloadHandled: number;
  workloadTotal: number;
  workloadPercent: number;
  doneCount: number;
  reviewCount: number;
  decision: SpotCheckDecision;
  educatorName: string;
  preceptorEmployeeId: string;
  preceptorName: string;
  preceptorEmail: string;
  traineeComment: string;
  traineeAcknowledgedAtMs: number;
  finalizedAtMs: number;
  finalizedByName: string;
  submittedAtMs: number;
  updatedAtMs: number;
};

export type TraineeSpotCheckSummary = {
  directoryId: string;
  stableKey: string;
  displayName: string;
  orienteeId: string;
  kfmcEmail: string;
  level: string;
  startDate: string;
  finishDate: string;
  spotCheckCount: number;
  workflowV2SpotCheckCount: number;
  pendingTraineeReviewCount: number;
  pendingFinalApprovalCount: number;
  finalizedCount: number;
  latestSpotCheckId: string;
  latestSpotCheckDateKey: string;
  latestSpotCheckStatus: SpotCheckStatus | '';
  latestSpotCheckUpdatedAtMs: number;
  lastSpotCheckAtMs: number;
  observedItemCount: number;
  needsReviewCount: number;
  coveragePercent: number;
  domainCoverage: Record<string, { observed: number; total: number; percent: number }>;
  latestItemStates: Record<string, { state: SpotCheckResponseState; note?: string; dateKey: string; spotCheckId: string; observedAtMs: number }>;
  recentNeedsReviewTrend: Array<{ dateKey: string; value: number }>;
  recentWorkloadTrend: Array<{ dateKey: string; value: number }>;
  activeEvent?: TraineeEventItem | null;
};

export type EducatorHubTraineeBundle = {
  trainee: OrienteeHubRecord;
  summary: TraineeSpotCheckSummary | null;
  history: SpotCheckHistoryItem[];
  nextCursorKey: string | null;
};

export type SpotCheckDetails = SpotCheckHistoryItem & {
  workflowVersion: number;
  templateVersion: number;
  precepteeEmail: string;
  educatorEmail: string;
  responses: Record<string, SpotCheckResponse>;
  additionalObservedActivity: string;
  educatorComments: string;
  assignments: string;
  preceptorRecommendations: string;
  precepteeReflectionStatus: string;
  finalizedByEmployeeId: string;
};

export type MySpotCheckItem = {
  id: string;
  status: SpotCheckStatus;
  statusLabel: string;
  dateKey: string;
  shift: string;
  section: string;
  category: string;
  unit: string;
  totalMonths: number;
  level: SpotCheckLevel | '';
  educatorName: string;
  preceptorEmployeeId: string;
  preceptorName: string;
  educatorComments: string;
  preceptorRecommendations: string;
  precepteeRecommendations: string;
  traineeComment: string;
  traineeAcknowledgedAtMs: number;
  submittedAtMs: number;
  updatedAtMs: number;
  finalizedAtMs: number;
  finalizedByName: string;
};

export type SubmitSpotCheckInput = {
  workflowVersion: 2;
  dutyContextVersion: 1;
  clientRequestId: string;
  directoryId: string;
  dateKey: string;
  scheduleId: string;
  shift: string;
  section: string;
  category: string;
  unit: string;
  preceptorEmployeeId: string;
  preceptorName: string;
  preceptorEmail: string;
  workloadHandled: number;
  workloadTotal: number;
  totalMonths: number;
  level: SpotCheckLevel;
  responses: Record<string, SpotCheckResponse>;
  additionalObservedActivity: string;
  educatorComments: string;
  assignments: string;
  preceptorRecommendations: string;
  precepteeReflectionStatus: string;
  decision: SpotCheckDecision;
  templateVersion: number;
};

export type TraineeReviewHistoryItem = {
  directoryId: string;
  orienteeId: string;
  traineeName: string;
  dateKey: string;
  shift: string;
  shiftCode: string;
  area: string;
  areaLabel: string;
  trackId: string;
  trackLabel: string;
  assignmentSource: 'manual' | 'roster';
  preceptorInsights: DailyClinicalPreceptorInsights;
};

export type TraineeReviewHistoryData = {
  dateKey: string;
  items: TraineeReviewHistoryItem[];
};

export type TraineeReviewListItem = {
  id: string;
  reviewType: TraineeReviewType;
  sourceId: string;
  directoryId: string;
  traineeName: string;
  orienteeId: string;
  traineeFinishDate: string;
  dateKey: string;
  evaluatorName: string;
  dailyClinicalTrackLabel?: string;
  createdAtMs: number;
  expiresAtMs: number;
  viewedAtMs: number;
  activeEvent?: TraineeEventItem | null;
};

export type TraineeReviewSpotContent = MySpotCheckItem & { reviewType: 'spot_check' };
export type TraineeReviewSummativeContent = {
  reviewType: 'summative';
  id: string;
  status: string;
  statusLabel: string;
  dateKey: string;
  level: string;
  shift: string;
  section: string;
  category: string;
  unit: string;
  totalMonths: number;
  evaluatorName: string;
  preceptorName: string;
  responses: Record<string, string>;
  criterionComments: Record<string, string>;
  educatorNoteAssignment: string;
  preceptorRecommendations: string;
  precepteeRecommendations: string;
  traineeDecision: string;
  traineeReflection: string;
  traineeRespondedAtMs: number;
  submittedAtMs: number;
  updatedAtMs: number;
  finalizedAtMs: number;
  finalizedByName: string;
};
export type TraineeReviewDetailsItem = TraineeReviewListItem & { content: TraineeReviewSpotContent | TraineeReviewSummativeContent | DailyClinicalTrainerContent };

export type SpotCheckProgressData = { trainees: TraineeSpotCheckSummary[] };
export type TraineeReviewHomeAvailability = { hasReviews: boolean; availableUntilMs: number };
