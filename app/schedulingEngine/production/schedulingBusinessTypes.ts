export type IsoDate = string;
export type WorkforceGroup = 'CC' | 'GC';
export type SchedulingShift = 'Day' | 'Night';
export type ShiftScope = SchedulingShift | 'Both';
export type ReligionGroup = 'Muslim' | 'Non-Muslim' | 'Unknown';
export type IssueSeverity = 'blocker' | 'warning' | 'information';
export type HomeScheduleArea = WorkforceGroup | 'None' | 'Needs Review';
export type SchedulingCategory = '12-Hour Shift Staff' | '9-Hour Staff' | 'Trainee / Student' | 'Special Role' | 'Not Scheduled' | 'Needs Review';
export type CrossCoverageEligibility = 'Yes' | 'No' | 'Needs Review';
export type SchedulingPeriodParticipationStatus = 'Automatic' | 'Included' | 'Excluded';
export type CrossCoverageMode = 'Disabled' | 'Minimum Coverage Only' | 'Minimum and Maximum Coverage';

export type PreviousScheduleTokenCategory =
  | 'DAY_WORK'
  | 'NIGHT_WORK'
  | 'OFF'
  | 'NON_WORK_EVENT'
  | 'DAY_SPECIAL_ROLE'
  | 'NIGHT_SPECIAL_ROLE'
  | 'OTHER_WORK'
  | 'UNKNOWN';

export type PreviousScheduleTokenDefinition = {
  token: string;
  category: PreviousScheduleTokenCategory;
  shift: SchedulingShift | null;
  countsAsWork: boolean;
  countsAsRest: boolean;
  contributesToWorkBlock: boolean;
  contributesToOffBlock: boolean;
  affectsRotation: boolean;
  supportedForGeneration: boolean;
  supportedForPreviousContextOnly: boolean;
  description: string;
  roleCategory?: SchedulingCategory | null;
  graduation?: boolean;
};

export type AuditActor = {
  employeeId: string | null;
  email: string | null;
  fullName: string | null;
  role: string;
};

export type SettingSource = 'Employee override' | 'Period override' | 'Area override' | 'Group override' | 'Global default';

export type EffectiveSetting<T> = {
  value: T;
  source: SettingSource;
  sourceId?: string | null;
  effectivePeriod?: { startDate: IsoDate | null; endDate: IsoDate | null } | null;
  fallbackPath?: SettingSource[];
};

export type SchedulingSettings = {
  schemaVersion: 2;
  weeklyTargetHours: number;
  plannedWorkingDays: number;
  shiftDurationHours: number;
  muslimWeeklyTargetHours: number;
  nonMuslimWeeklyTargetHours: number;
  ramadanWeeklyTargetHours: number;
  ramadanActive: boolean;
  workBlockMinimum: number;
  workBlockMaximum: number;
  offBlockMinimum: number;
  periodsBeforeRotation: number;
  nightToDayRestDays: number;
  dayToNightRestDays: number;
  weekendDays: [number, number];
  targetWeekendScore: number;
  minimumWeekendScore: number;
  previousWeekendWeight: number;
  codeContinuityWeight: number;
  fairnessWeight: number;
  shortageDistribution: 'even';
  crossCoverageMode: CrossCoverageMode;
  ccWorkingAreaAliases: string[];
  gcWorkingAreaAliases: string[];
  groupOverrides: Partial<Record<WorkforceGroup, Partial<SchedulingSettings>>>;
  areaUnitOverrides?: Record<string, Partial<SchedulingSettings>>;
  periodOverride: Partial<SchedulingSettings> | null;
  employeeOverrides: Record<string, Partial<SchedulingSettings>>;
};

export type ResolvedEmployeeSchedulingSettings = {
  plannedWorkingDays: EffectiveSetting<number>;
  shiftDurationHours: EffectiveSetting<number>;
  workBlockMinimum: EffectiveSetting<number>;
  workBlockMaximum: EffectiveSetting<number>;
  offBlockMinimum: EffectiveSetting<number>;
  periodsBeforeRotation: EffectiveSetting<number>;
  nightToDayRestDays: EffectiveSetting<number>;
  dayToNightRestDays: EffectiveSetting<number>;
  targetWeekendScore: EffectiveSetting<number>;
  minimumWeekendScore: EffectiveSetting<number>;
  previousWeekendWeight: EffectiveSetting<number>;
  codeContinuityWeight: EffectiveSetting<number>;
  fairnessWeight: EffectiveSetting<number>;
};

export type CodeCatalogEntry = {
  catalogEntryId: string;
  workforceGroup: WorkforceGroup;
  codeNumber: number;
  dayCode: string;
  nightCode: string;
  unit: string;
  patientAgeGroup: 'Adult' | 'Pediatric' | 'Neonatal' | 'Mixed';
  hospital: string;
  active: boolean;
  roleType: 'normal_coverage' | 'special_role';
  seasonalStatus: 'all_year' | 'seasonal';
  transitionGroup: string;
  notes: string | null;
};

export type WorkforceEmployee = {
  employeeId: string;
  employeeName: string;
  workforceGroup: WorkforceGroup;
  homeArea: WorkforceGroup;
  sourceWorkingArea: string;
  classificationReason: string;
  religionGroup: ReligionGroup;
  gender?: string | null;
  qualifications?: string[];
  patientAgeGroups?: string[];
  defaultShift: SchedulingShift | null;
  scheduleType: string;
  schedulingCategory: SchedulingCategory;
  crossCoverageEligible: CrossCoverageEligibility;
  allowedCoverageAreas: WorkforceGroup[];
  effectiveFirstWorkingDate: IsoDate;
  lastWorkingDate: IsoDate | null;
  activeStart: IsoDate;
  activeEnd: IsoDate;
  activeCalendarDays: number;
  participationStatus?: SchedulingPeriodParticipationStatus;
  participationExcludedDates?: IsoDate[];
  participationExclusionReason?: string | null;
  employmentDateSource: 'First Working Date Override' | 'Respiratory Hiring Date' | 'Schedule period start';
  employmentWarnings: string[];
  targetHoursOverride: number | null;
  included: true;
  reviewStatus: 'ready' | 'needs_review';
  profile: Record<string, unknown> | null;
};

export type WorkforceReviewEmployee = {
  employeeId: string;
  employeeName: string;
  sourceWorkingArea: string;
  reason: string;
  category?: SchedulingCategory;
  homeArea?: HomeScheduleArea;
};

export type WorkforceClassification = {
  included: WorkforceEmployee[];
  needsReview: WorkforceReviewEmployee[];
  excluded: WorkforceReviewEmployee[];
  ccCount: number;
  gcCount: number;
  exclusionCounts: Record<string, number>;
  startingDuringPeriod: number;
  leavingDuringPeriod: number;
  crossCoverageEligibleCount: number;
};

export type CoverageRange = {
  coverageId: string;
  workforceGroup: WorkforceGroup;
  unit: string;
  dayMinimum: number;
  dayMaximum: number;
  nightMinimum: number;
  nightMaximum: number;
};

export type CoverageAdjustment = {
  adjustmentId: string;
  startDate: IsoDate;
  endDate: IsoDate;
  workforceGroup: WorkforceGroup;
  unit: string;
  shift: ShiftScope;
  adjustedMinimum: number;
  adjustedMaximum: number;
  reason: string;
  notes: string | null;
  active: boolean;
  createdBy: string | null;
  createdAt: unknown;
  updatedBy: string | null;
  updatedAt: unknown;
};

export type DailyCoverageRequirement = {
  requirementId: string;
  date: IsoDate;
  shift: SchedulingShift;
  workforceGroup: WorkforceGroup;
  unit: string;
  minimum: number;
  maximum: number;
  effectiveAdjustmentId: string | null;
};

export type PlannedBooking = {
  bookingId: string;
  employeeId: string;
  status: string;
  leaveType: string;
  startDate: IsoDate;
  endDate: IsoDate;
};

export type LeaveImpact = {
  employeeId: string;
  dates: IsoDate[];
  completeWeeks: number;
  partialDays: number;
  deductedHours: number;
  requestedHours?: number;
  appliedHours?: number;
  overlapSuppressedHours?: number;
  shiftEquivalent: number;
  bookingIds: string[];
};

export type OtherPlanEffectType = 'FULL_EXCLUSION' | 'CAPACITY_REDUCTION' | 'CODE_RESTRICTION' | 'SHIFT_RESTRICTION';

export type OtherPlanSegment = {
  segmentId: string;
  startDate: IsoDate;
  endDate: IsoDate;
  shift: ShiftScope;
  effectType: OtherPlanEffectType;
  deductedHours: number | null;
  deductedShifts: number | null;
  affectedCodes: string[];
  affectedAreas: string[];
  notes: string | null;
  active: boolean;
};

export type OtherPlan = {
  planId: string;
  employeeId: string;
  title: string;
  reason: string;
  details: string;
  active: boolean;
  segments: OtherPlanSegment[];
  createdBy: string | null;
  createdAt: unknown;
  updatedBy: string | null;
  updatedAt: unknown;
};

export type SchedulingException = {
  exceptionId: string;
  scope: 'employee' | 'code';
  employeeId: string | null;
  codeIds: string[];
  areaIds: string[];
  allowedEmployeeIds: string[];
  allowedWorkforceGroups: WorkforceGroup[];
  requiredGender: string | null;
  requiredQualification?: string | null;
  requiredPatientAgeGroup?: string | null;
  startDate: IsoDate | null;
  endDate: IsoDate | null;
  shift: ShiftScope;
  restriction: 'prohibit' | 'allow_only' | 'warn';
  reason: string;
  details: string;
  active: boolean;
};

export type AvailabilityState =
  | 'OUTSIDE_EMPLOYMENT_WINDOW'
  | 'PERIOD_PARTICIPATION_EXCLUDED'
  | 'OTHER_PLAN_FULL_EXCLUSION'
  | 'PLANNED_LEAVE'
  | 'AVAILABLE'
  | 'AVAILABLE_WITH_CAPACITY_REDUCTION'
  | 'AVAILABLE_WITH_SHIFT_RESTRICTION'
  | 'AVAILABLE_WITH_CODE_RESTRICTION';

export type AvailabilityLedgerDay = {
  date: IsoDate;
  activeEmployment: boolean;
  primaryAvailabilityState: AvailabilityState;
  sourceReasons: string[];
  assignmentEligible: boolean;
  dayEligible: boolean;
  nightEligible: boolean;
  codeRestrictions: string[];
  areaRestrictions: string[];
  fullExclusionOwner: string | null;
  requestedDeductionHours: number;
  appliedDeductionHours: number;
  overlapSuppressedHours: number;
  fairnessEligible: boolean;
};

export type EmployeeAvailabilityLedger = {
  employeeId: string;
  startDate: IsoDate;
  endDate: IsoDate;
  weeklyTargetHours: number;
  shiftDurationHours: number;
  days: AvailabilityLedgerDay[];
  baseEmploymentWindowHours: number;
  periodParticipationHours: number;
  fullExclusionHours: number;
  plannedLeaveRequestedHours: number;
  plannedLeaveAppliedHours: number;
  capacityReductionRequestedHours: number;
  capacityReductionAppliedHours: number;
  capacityReductionUnappliedHours: number;
  overlapSuppressedHours: number;
  finalExactTargetHours: number;
  warnings: string[];
};

export type PreviousEmployeeContext = {
  employeeId: string;
  lastShift: SchedulingShift | null;
  lastCode: string | null;
  trailingWorkDays: number;
  trailingOffDays: number;
  consecutiveDayPeriods: number;
  consecutiveNightPeriods: number;
  previousWeekendScore: number;
  expectedNextShift: SchedulingShift | null;
  finalRelevantDate?: IsoDate | null;
  finalWorkingDate?: IsoDate | null;
  trailingQualifyingRestDays?: number;
  unresolvedTrailingActivities?: string[];
  transitionRestSatisfied?: boolean | null;
  requiresManualReview?: boolean;
  historyConfidence?: 'workbook_period_only' | 'active_schedule' | 'user_confirmed' | 'no_usable_context';
  userConfirmedShift?: boolean;
  userConfirmedNoContext?: boolean;
  historicalCategorySuggestion?: SchedulingCategory | null;
  graduationDate?: IsoDate | null;
};

export type PreviousScheduleConflict = {
  employeeId: string;
  date: IsoDate;
  shifts: SchedulingShift[];
  tokens: string[];
};

export type PreviousScheduleSheetSummary = {
  sheetName: string;
  startDate: IsoDate | null;
  endDate: IsoDate | null;
  dateColumnCount: number;
  employeeRowCount: number;
  unresolvedRowCount: number;
  excludedFromCoverage: boolean;
};

export type PreviousScheduleContext = {
  source: 'none' | 'excel' | 'active_schedule' | 'onedrive_sync';
  sourceLabel: string;
  employees: Record<string, PreviousEmployeeContext>;
  unresolvedEmployeeIds: string[];
  ambiguousEmployeeIds?: string[];
  connectedAt: string | null;
  tokenCounts?: Record<string, number>;
  unknownTokens?: string[];
  conflicts?: PreviousScheduleConflict[];
  sheetSummaries?: PreviousScheduleSheetSummary[];
  sourceFingerprint?: string | null;
  sourceStartDate?: IsoDate | null;
  sourceEndDate?: IsoDate | null;
  sourceUpdatedAt?: string | null;
  sourceRecordCount?: number;
  sourceUploadKeys?: string[];
  overlap?: {
    detected: boolean;
    overlapStartDate: IsoDate | null;
    overlapEndDate: IsoDate | null;
    usedThroughDate: IsoDate | null;
    excludedOverlappingDates: boolean;
  } | null;
  unresolvedRecords?: Array<{
    sourceEmployeeId: string;
    employeeName: string;
    activities: Array<{ date: IsoDate; token: string; sheetShift: SchedulingShift | null }>;
  }>;
};

export type EmployeeCapacity = {
  employeeId: string;
  employeeName: string;
  workforceGroup: WorkforceGroup;
  weeklyTargetHours: number;
  weeklyTargetSource: SettingSource;
  weeklyTargetSetting?: EffectiveSetting<number>;
  resolvedSettings?: ResolvedEmployeeSchedulingSettings;
  plannedWorkingDays?: number;
  shiftDurationHours?: number;
  exactPeriodHours: number;
  activeStart: IsoDate;
  activeEnd: IsoDate;
  activeCalendarDays: number;
  availableCalendarDays: number;
  exactEmploymentWindowHours: number;
  periodExclusionHours: number;
  fullExclusionHours?: number;
  plannedLeaveRequestedHours?: number;
  plannedLeaveAppliedHours?: number;
  capacityReductionRequestedHours?: number;
  capacityReductionAppliedHours?: number;
  capacityReductionUnappliedHours?: number;
  overlapSuppressedHours?: number;
  leaveHours: number;
  otherPlanHours: number;
  exactTargetHours: number;
  exactTargetShifts: number;
  roundedTargetShifts: number;
  roundingBalanceHours: number;
  warnings: string[];
};

export type SurplusAllocation = {
  plannedLeaveShifts: number;
  otherPlanShifts: number;
  bufferShifts: number;
  confirmed: boolean;
};

export type ScheduleAssignment = {
  assignmentId: string;
  date: IsoDate;
  shift: SchedulingShift;
  workforceGroup: WorkforceGroup;
  homeArea?: WorkforceGroup;
  assignedArea?: WorkforceGroup;
  isCrossCoverage?: boolean;
  crossCoverageDirection?: 'CC to GC' | 'GC to CC' | null;
  crossCoverageReason?: string | null;
  unit: string;
  code: string;
  employeeId: string;
  employeeName: string;
  source: 'generated' | 'manual' | 'locked';
  locked: boolean;
  overrideReason: string | null;
  updatedBy: string | null;
  updatedAt: string | null;
};

export type ManualEdit = {
  editId: string;
  assignmentId: string;
  before: ScheduleAssignment | null;
  after: ScheduleAssignment | null;
  reason: string;
  actor: string;
  createdAt: string;
};

export type SchedulingIssue = {
  issueId: string;
  severity: IssueSeverity;
  title: string;
  explanation: string;
  actionLabel: string | null;
  step: number | null;
  date: IsoDate | null;
  shift: SchedulingShift | null;
  unit: string | null;
  employeeId: string | null;
};

export type CoverageResult = {
  requirementId: string;
  date: IsoDate;
  shift: SchedulingShift;
  unit: string;
  minimum: number;
  maximum: number;
  assigned: number;
  minimumShortage: number;
  shortageBeforeCrossCoverage?: number;
  maximumOpportunity: number;
  primaryReason: string | null;
};

export type EmployeeScheduleSummary = {
  employeeId: string;
  employeeName: string;
  workforceGroup: WorkforceGroup;
  homeArea?: WorkforceGroup;
  activeStart?: IsoDate;
  activeEnd?: IsoDate;
  crossCoverageShifts?: number;
  exactTargetHours: number;
  weeklyTargetSource?: SettingSource;
  weeklyTargetSetting?: EffectiveSetting<number>;
  roundedTargetShifts: number;
  scheduledShifts: number;
  scheduledHours: number;
  remainingHours: number;
  leaveHours: number;
  otherPlanHours: number;
  periodExclusionHours?: number;
  fullExclusionHours?: number;
  plannedLeaveRequestedHours?: number;
  plannedLeaveAppliedHours?: number;
  capacityReductionRequestedHours?: number;
  capacityReductionAppliedHours?: number;
  overlapSuppressedHours?: number;
  weekendOpportunities?: number;
  earnedFullWeekends?: number;
  earnedHalfWeekends?: number;
  neutralWeekends?: number;
  weekendScore: number;
  shiftMode: SchedulingShift;
  codes: string[];
  workBlockViolations: number;
  offBlockViolations: number;
  transitionViolations: number;
};

export type SchedulingReport = {
  workforce: { cc: number; gc: number; excluded: number; needsReview: number };
  capacity: { exactHours: number; roundedShifts: number; roundingBalanceHours: number; periodExclusionHours?: number; fullExclusionHours?: number; plannedLeaveRequestedHours?: number; plannedLeaveAppliedHours?: number; capacityReductionRequestedHours?: number; capacityReductionAppliedHours?: number; overlapSuppressedHours?: number };
  coverage: CoverageResult[];
  minimumRequiredShifts: number;
  maximumDesiredShifts: number;
  initialSurplus: number;
  initialShortage: number;
  surplusAllocation: SurplusAllocation;
  leaveHours: number;
  otherPlanHours: number;
  assignmentsGenerated: number;
  employeeSummaries: EmployeeScheduleSummary[];
  issues: SchedulingIssue[];
  manualOverrides: ManualEdit[];
  crossCoverage: {
    mode: CrossCoverageMode;
    shortageBefore: number;
    shortageAfter: number;
    ccToGcAssignments: number;
    gcToCcAssignments: number;
    employeesUsed: number;
    rejectedCandidateReasons: Record<string, number>;
  };
  areaBreakdown: Record<WorkforceGroup, { employees: number; assignments: number; crossCoverageOut: number; crossCoverageIn: number; shortageBefore: number; shortageAfter: number; weekendBelowMinimum: number }>;
};

export type SchedulingInputSnapshot = {
  schemaVersion: 2;
  period: { startDate: IsoDate; endDate: IsoDate };
  generatedAt: string;
  generatorVersion: string;
  generationSeed: string;
  workforce: WorkforceClassification;
  capacities: EmployeeCapacity[];
  settings: SchedulingSettings;
  coverageRanges: CoverageRange[];
  coverageRequirements: DailyCoverageRequirement[];
  coverageAdjustments: CoverageAdjustment[];
  bookings: PlannedBooking[];
  leaveImpacts: LeaveImpact[];
  availabilityLedgers?: Record<string, EmployeeAvailabilityLedger>;
  otherPlans: OtherPlan[];
  exceptions: SchedulingException[];
  codeCatalog: CodeCatalogEntry[];
  previousSchedule: PreviousScheduleContext;
  preCrossCoverageAssignments?: ScheduleAssignment[];
  lockedAssignments: ScheduleAssignment[];
  manualEdits: ManualEdit[];
  surplusAllocation: SurplusAllocation;
  sourceRevision: string;
  inputSignature: string;
};

export type ProductionScheduleDraft = {
  schemaVersion: 2;
  generatorVersion: string;
  generationSeed: string;
  assignments: ScheduleAssignment[];
  report: SchedulingReport;
  snapshot: SchedulingInputSnapshot;
  manualEdits: ManualEdit[];
  createdAt: string;
};
