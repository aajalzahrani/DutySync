import { httpsCallable } from '../viewAs/guardedFunctions';
import { cloudFunctions } from '../firebaseConfig';
import type {
  CoverageClaim,
  CoverageDurationMode,
  CoverageOpportunity,
  CoverageType,
  TimeBackGuidance,
  TimeBackOption,
  TimeBackRequest,
  EducationTimeBalanceSettingsSnapshot,
  LegacyTimeBalanceMigrationPreview,
  TimeBalanceEmployeeSearchRow,
  TimeBalanceHomeSummary,
  TimeBalanceManagementSnapshot,
  TimeBalancePolicy,
  TimeBalanceSnapshot,
} from './timeBalanceTypes';

function cleanFirebaseMessage(error: any, fallback: string) {
  const raw = String(error?.message || '').replace(/^FirebaseError:\s*/i, '').replace(/^functions\/[a-z-]+:\s*/i, '').trim();
  if (!raw) return fallback;
  if (/internal|firebase|firestore|cloud function|stack|collection|document/i.test(raw)) return fallback;
  return raw;
}

async function call<T>(name: string, payload: Record<string, any> = {}, fallback = 'DutySync could not complete this action. Please try again.') {
  try {
    const fn = httpsCallable<Record<string, any>, T>(cloudFunctions, name);
    const response: any = await fn(payload);
    return response?.data as T;
  } catch (error: any) {
    const next: any = new Error(cleanFirebaseMessage(error, fallback));
    next.code = String(error?.code || 'time-balance/unknown');
    throw next;
  }
}

export const loadMyTimeBalance = () => call<TimeBalanceSnapshot>(
  'loadMyTimeBalance',
  {},
  'Your Time Balance is temporarily unavailable.',
);

export const loadTimeBalanceHomeSummary = () => call<TimeBalanceHomeSummary>(
  'loadTimeBalanceHomeSummary',
  {},
  'Time Balance summary is temporarily unavailable.',
);

export const loadTimeBackOptions = () => call<{ account: TimeBalanceSnapshot['account']; policy: TimeBalancePolicy; options: TimeBackOption[]; guidance?: TimeBackGuidance }>(
  'loadTimeBackOptions',
  {},
  'DutySync could not check Time Back options right now.',
);

export const requestCoverageClaim = (payload: {
  opportunityId: string;
  startAt: string;
  endAt: string;
  settlement: 'overtime' | 'time_balance';
}) => call<{ claim: CoverageClaim }>('requestCoverageClaim', payload, 'This coverage request could not be submitted.');

export const requestTimeBack = (startAt: string, endAt: string) => call<{ request: TimeBackRequest; account: TimeBalanceSnapshot['account'] }>(
  'requestTimeBack', { startAt, endAt }, 'This Time Back request could not be submitted.',
);

export const cancelTimeBackRequest = (requestId: string) => call(
  'cancelTimeBackRequest', { requestId }, 'This Time Back request could not be cancelled.',
);

export const loadTimeBalanceManagement = () => call<TimeBalanceManagementSnapshot>(
  'loadTimeBalanceManagement', {}, 'Coverage & Time Balance management is temporarily unavailable.',
);

export const createCoverageOpportunity = (payload: {
  date: string;
  endDate: string;
  startTime: string;
  endTime: string;
  durationMode: CoverageDurationMode;
  coverageType: CoverageType;
  employeesNeeded: number;
  allowOvertime: boolean;
  allowTimeBalance: boolean;
  publish: boolean;
}) => call<{ opportunity: CoverageOpportunity }>('createCoverageOpportunity', payload, 'Coverage could not be created.');

export const updateCoverageOpportunity = (
  opportunityId: string,
  action: 'publish' | 'cancel' | 'edit',
  changes: Partial<{
    date: string;
    endDate: string;
    startTime: string;
    endTime: string;
    durationMode: CoverageDurationMode;
    coverageType: CoverageType;
    employeesNeeded: number;
    allowOvertime: boolean;
    allowTimeBalance: boolean;
  }> = {},
) => call<{ opportunity: CoverageOpportunity }>(
  'updateCoverageOpportunity', { opportunityId, action, ...changes }, 'Coverage could not be updated.',
);

export const decideCoverageClaim = (claimId: string, decision: 'approve' | 'decline', reason = '') => call<{ claim: CoverageClaim }>(
  'decideCoverageClaim', { claimId, decision, reason }, 'Coverage request could not be updated.',
);

export const confirmCoverageSchedulePlacement = (claimId: string) => call<{ claim: CoverageClaim }>(
  'confirmCoverageSchedulePlacement', { claimId }, 'Coverage schedule placement could not be confirmed.',
);

export const completeCoverageClaim = (claimId: string, actualWorkedMinutes: number) => call(
  'completeCoverageClaim', { claimId, actualWorkedMinutes }, 'Coverage completion could not be recorded.',
);

export const decideTimeBackRequest = (requestId: string, decision: 'approve' | 'decline', reason = '') => call<{ request: TimeBackRequest }>(
  'decideTimeBackRequest', { requestId, decision, reason }, 'Time Back request could not be updated.',
);

export const markTimeBackScheduled = (requestId: string) => call<{ request: TimeBackRequest; account: TimeBalanceSnapshot['account'] }>(
  'markTimeBackScheduled', { requestId }, 'Time Back schedule placement could not be confirmed.',
);

export const completeTimeBackRequest = (requestId: string) => call(
  'completeTimeBackRequest', { requestId }, 'Time Back completion could not be recorded.',
);

export const saveTimeBalancePolicy = (policy: {
  enabled: boolean;
  coverageMultiplier: number;
  timeBackRequestThresholdMinutes: number;
  educationMarginMinutes: number;
  minimumOnDutyStaff: number | null;
  lineManagerManualAdjustmentsEnabled: boolean;
}) => call<{ policy: TimeBalancePolicy }>('saveTimeBalancePolicy', policy, 'Time Balance policy could not be saved.');

export const searchTimeBalanceEmployees = (term: string) => call<{ employees: TimeBalanceEmployeeSearchRow[] }>(
  'searchTimeBalanceEmployees', { term }, 'Employee Time Balance search is temporarily unavailable.',
);

export const adjustTimeBalance = (payload: {
  employeeDocumentId: string;
  direction: 'add' | 'deduct';
  hours: number;
  reasonKey: string;
  note?: string;
  effectiveDate?: string;
}) => call('adjustTimeBalance', payload, 'Time Balance adjustment could not be posted.');

export const loadEducationTimeBalanceSettings = (activityId: string) => call<EducationTimeBalanceSettingsSnapshot>(
  'loadEducationTimeBalanceSettings', { activityId }, 'Education Time Balance settings are temporarily unavailable.',
);

export const saveEducationTimeBalanceSettings = (activityId: string, enabled: boolean, maxCreditHours: number) => call<EducationTimeBalanceSettingsSnapshot>(
  'saveEducationTimeBalanceSettings', { activityId, enabled, maxCreditHours }, 'Education Time Balance settings could not be saved.',
);

export const previewLegacyTimeBalanceMigration = () => call<LegacyTimeBalanceMigrationPreview>(
  'previewLegacyTimeBalanceMigration', {}, 'Legacy Time Balance preview is temporarily unavailable.',
);

export const commitLegacyTimeBalanceMigration = (confirmSourceFileSha256: string) => call<{ completed: boolean; alreadyCompleted: boolean; importedRows: number; skippedRows: number; employeeCount?: number; sourceFileSha256: string }>(
  'commitLegacyTimeBalanceMigration', { confirmSourceFileSha256 }, 'Legacy Time Balance import could not be completed.',
);
