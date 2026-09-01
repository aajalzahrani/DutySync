export type EducatorHubAccessReason = 'owner' | 'employee_8994' | 'education_9d';
export type SpotCheckResponseState = 'done' | 'review';
export type SpotCheckDecision = 'approved' | 'rejected';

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
};

export type EducatorOnDutyTraineeOption = {
  rosterIdentity: string;
  displayName: string;
  email: string;
  shiftCode: string;
  dutyContext: EducatorDutyContext;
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
  dutyContext?: EducatorDutyContext;
};

export type SpotCheckResponse = {
  state: SpotCheckResponseState;
  note?: string;
};

export type SpotCheckHistoryItem = {
  id: string;
  dateKey: string;
  shift: string;
  section: string;
  category: string;
  unit: string;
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
  submittedAtMs: number;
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
  lastSpotCheckAtMs: number;
  observedItemCount: number;
  needsReviewCount: number;
  coveragePercent: number;
  domainCoverage: Record<string, { observed: number; total: number; percent: number }>;
  latestItemStates: Record<string, { state: SpotCheckResponseState; note?: string; dateKey: string; spotCheckId: string; observedAtMs: number }>;
  recentNeedsReviewTrend: Array<{ dateKey: string; value: number }>;
  recentWorkloadTrend: Array<{ dateKey: string; value: number }>;
};

export type EducatorHubTraineeBundle = {
  trainee: OrienteeHubRecord;
  summary: TraineeSpotCheckSummary | null;
  history: SpotCheckHistoryItem[];
  nextCursorKey: string | null;
};

export type SpotCheckDetails = SpotCheckHistoryItem & {
  templateVersion: number;
  precepteeEmail: string;
  educatorEmail: string;
  responses: Record<string, SpotCheckResponse>;
  additionalObservedActivity: string;
  educatorComments: string;
  assignments: string;
  preceptorRecommendations: string;
  precepteeReflectionStatus: string;
};

export type SubmitSpotCheckInput = {
  dutyContextVersion: 1;
  clientRequestId: string;
  directoryId: string;
  dateKey: string;
  shift: string;
  section: string;
  category: string;
  unit: string;
  preceptorEmployeeId: string;
  preceptorName: string;
  preceptorEmail: string;
  workloadHandled: number;
  workloadTotal: number;
  responses: Record<string, SpotCheckResponse>;
  additionalObservedActivity: string;
  educatorComments: string;
  assignments: string;
  preceptorRecommendations: string;
  precepteeReflectionStatus: string;
  decision: SpotCheckDecision;
  templateVersion: number;
};
