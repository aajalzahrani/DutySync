export type TimeBalanceAccount = {
  employeeDocumentId: string;
  employeeId: string;
  employeeIdNormalized: string;
  employeeName: string;
  postedMinutes: number;
  reservedMinutes: number;
  availableMinutes: number;
  updatedAt?: string | null;
};

export type TimeBalancePolicy = {
  enabled: boolean;
  coverageMultiplier: number;
  timeBackRequestThresholdMinutes: number;
  educationMarginMinutes: number;
  minimumOnDutyStaff: number | null;
  lineManagerManualAdjustmentsEnabled: boolean;
  policyRevision: number;
  fixedRules?: {
    maximumCalendarDayWorkMinutes: number;
    minimumCoverageBlockMinutes: number;
    minimumCustomCoverageMinutes?: number;
    minimumTimeBackBlockMinutes: number;
    allowedCoverageBlockMinutes?: number[];
    allowedCoverageDurationModes?: CoverageDurationMode[];
    allowedCoverageTypes?: CoverageType[];
    allowedTimeBackBlockMinutes?: number[];
    intervalStepMinutes: number;
    maximumTimeBackLookaheadDays: number;
    orienteeEligible: boolean;
  };
};

export type TimeBalanceLedgerRow = {
  id: string;
  source: string;
  sourceId: string;
  sourceRevision: number;
  minutes: number;
  reason: string;
  note?: string;
  effectiveAt?: string | null;
  createdAt?: string | null;
  createdByName?: string;
  reversalOf?: string;
  metadata?: Record<string, any>;
};

export type CoverageDurationMode = '6h' | '12h' | 'other';
export type CoverageType = 'shift' | 'cctt' | 'admin';

export type CoverageWindow = {
  startAt: string;
  endAt: string;
  minutes: number;
  expectedBalanceMinutes?: number;
  seatIndexes?: number[];
};

export type CoverageOpportunity = {
  id: string;
  date: string;
  endDate: string;
  startTime: string;
  endTime: string;
  durationMode: CoverageDurationMode;
  coverageType: CoverageType;
  durationMinutes: number;
  employeesNeeded: number;
  allowOvertime: boolean;
  allowTimeBalance: boolean;
  status: string;
  requestDeadlineAt?: string | null;
  publishedAt?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  createdByName?: string;
  eligibleWindows?: CoverageWindow[];
  eligibilityGuidance?: {
    availableDurations?: number[];
    unavailableByMinutes?: Record<string, string>;
    reason?: string;
  } | null;
};

export type CoverageClaim = {
  id: string;
  opportunityId: string;
  employeeDocumentId: string;
  employeeId: string;
  employeeIdNormalized: string;
  employeeName: string;
  startAt: string;
  endAt: string;
  minutes: number;
  settlement: 'overtime' | 'time_balance' | string;
  coverageType?: CoverageType;
  expectedBalanceMinutes: number;
  actualWorkedMinutes?: number | null;
  seatIndex?: number | null;
  status: string;
  scheduleStatus?: string;
  linkedEventId?: string;
  linkedEventRevision?: number | null;
  scheduleConfirmationSource?: string;
  scheduledByEmployeeId?: string;
  scheduledByName?: string;
  createdAt?: string | null;
  decidedAt?: string | null;
  scheduledAt?: string | null;
  completedAt?: string | null;
  decisionReason?: string;
  requestDailyWorkBeforeMinutes?: number | null;
  requestDailyWorkAfterMinutes?: number | null;
  requestNextShiftStartAt?: string | null;
  approvalDailyWorkBeforeMinutes?: number | null;
  approvalDailyWorkAfterMinutes?: number | null;
  approvalNextShiftStartAt?: string | null;
};

export type TimeBackRequest = {
  id: string;
  employeeDocumentId: string;
  employeeId: string;
  employeeIdNormalized: string;
  employeeName: string;
  date: string;
  shift: string;
  startAt: string;
  endAt: string;
  minutes: number;
  status: string;
  scheduleStatus?: string;
  requestedAt?: string | null;
  decidedAt?: string | null;
  scheduledAt?: string | null;
  completedAt?: string | null;
  cancelledAt?: string | null;
  decisionReason?: string;
};

export type TimeBackOption = {
  date: string;
  shift: string;
  startAt: string;
  endAt: string;
  minutes: number;
  onDutyStaff: number;
  minimumOnDutyStaff: number;
};

export type TimeBackGuidance = {
  lookaheadDays: number;
  unavailableReason?: string;
};

export type TimeBalanceSnapshot = {
  eligible: boolean;
  excludedReason?: string;
  account: TimeBalanceAccount;
  policy: TimeBalancePolicy;
  ledger: TimeBalanceLedgerRow[];
  opportunities: CoverageOpportunity[];
  myCoverageClaims: CoverageClaim[];
  timeBackRequests: TimeBackRequest[];
  management?: { canManage?: boolean; allowed?: boolean; source: string };
  isPreview?: boolean;
};

export type TimeBalanceHomeSummary = {
  eligible: boolean;
  excludedReason?: string;
  account: TimeBalanceAccount;
  opportunityCount: number;
  nextOpportunity?: CoverageOpportunity | null;
  pendingTimeBackCount: number;
  approvedTimeBackCount: number;
  canRequestTimeBack: boolean;
  policy?: Pick<TimeBalancePolicy, 'timeBackRequestThresholdMinutes' | 'coverageMultiplier'>;
  management?: { canManage?: boolean; allowed?: boolean; source: string };
  isPreview?: boolean;
};

export type TimeBalanceManagementSnapshot = {
  canManage: boolean;
  source: string;
  canManageCoverage?: boolean;
  canApproveTimeBack?: boolean;
  canEditPolicy?: boolean;
  canManualAdjust?: boolean;
  policy: TimeBalancePolicy;
  opportunities: CoverageOpportunity[];
  coverageClaims: CoverageClaim[];
  timeBackRequests: TimeBackRequest[];
};

export type TimeBalanceEmployeeSearchRow = TimeBalanceAccount & { role?: string };

export type EducationTimeBalanceSettings = {
  activityId: string;
  enabled: boolean;
  maxCreditMinutes: number;
  revision: number;
  lockedAt?: string | null;
  updatedAt?: string | null;
  updatedByName?: string;
};

export type EducationTimeBalanceSettingsSnapshot = {
  settings: EducationTimeBalanceSettings;
  locked: boolean;
  educationMarginMinutes: number;
  policyRevision: number;
};

export type LegacyTimeBalanceMigrationPreview = {
  sourceFileName: string;
  sourceFileSha256: string;
  sourceSheet: string;
  rowCount: number;
  totalMinutes: number;
  matchedRows: number;
  unmatched: Array<Record<string, any>>;
  ambiguous: Array<Record<string, any>>;
  nameWarnings: Array<Record<string, any>>;
  employeeTotals: Array<{
    employeeDocumentId: string;
    employeeId: string;
    employeeName: string;
    rowCount: number;
    totalMinutes: number;
  }>;
  importable: boolean;
  migrationStatus: string;
  importedRows: number;
  completedAt?: string | null;
};
