import AsyncStorage from '@react-native-async-storage/async-storage';
import { httpsCallable } from '../viewAs/guardedFunctions';
import { viewAsCacheSuffix } from '../viewAs/viewAsRuntime';
import { auth, cloudFunctions } from '../firebaseConfig';
import type {
  EducatorDutyContext,
  EducatorHubHomeData,
  EducatorHubTraineeBundle,
  OrienteeHubRecord,
  MySpotCheckItem,
  SpotCheckDetails,
  SpotCheckHistoryItem,
  SubmitSpotCheckInput,
  TraineeReviewDetailsItem,
  TraineeReviewHomeAvailability,
  TraineeReviewHistoryData,
  TraineeReviewListItem,
  TraineeSpotCheckSummary,
  SpotCheckProgressData,
  SaveTraineeEventInput,
  TraineeEventFormContext,
  TraineeEventHomeData,
  TraineeEventItem,
  TraineeEventReport,
  TraineeEventOverviewReport,
  TraineeEventReportPeriod,
} from './educatorHubTypes';
import type { EffectiveEducationTrainerMatch, EffectiveEducationTrainerAuthority, VerifiedEducationTrainerCandidate } from '../educationOperations/educationEffectiveTrainerView';
import type {
  DailyClinicalDashboardData,
  DailyClinicalHomeData,
  DailyClinicalProgressProfile,
  DailyClinicalProgressRecord,
} from '../dailyClinicalProgress/dailyClinicalProgressTypes';

const API_NAME = 'educatorHubApi';
export type EducatorHubEducationCoverageSnapshot = {
  contextDateKey: string;
  docsByDate: Record<string, any[]>;
  impactMap: Record<string, any[]>;
  availabilityByDate: Record<string, boolean>;
  settings: any;
};

export function educatorCoverageScope() {
  const uid = String(auth.currentUser?.uid || '');
  return uid ? `${uid}${viewAsCacheSuffix()}` : '';
}

export async function loadEducatorHubEducationCoverageSnapshot(): Promise<EducatorHubEducationCoverageSnapshot> {
  const scope = educatorCoverageScope();
  if (!scope) throw new Error('Education coverage unavailable');
  const readCoverage = httpsCallable(cloudFunctions, 'readEducation9DCoverage');
  const result: any = await readCoverage({});
  const value = result?.data as EducatorHubEducationCoverageSnapshot;
  if (scope !== educatorCoverageScope()) throw new Error('Education coverage unavailable');
  return value;
}
const EDUCATOR_HUB_HOME_CACHE_MS = 60 * 1000;
let educatorHomeCache: { key: string; cachedAt: number; value: EducatorHubHomeData } | null = null;
let educatorHomeInFlight: { key: string; promise: Promise<EducatorHubHomeData> } | null = null;

function educatorHubHomeCacheKey(cacheIdentity: string) {
  const identity = String(cacheIdentity || '').trim().toLowerCase();
  return identity ? `${identity}${viewAsCacheSuffix()}` : '';
}

async function callEducatorHub<T>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
  const fn = httpsCallable(cloudFunctions, API_NAME);
  const result: any = await fn({ action, ...payload });
  return result?.data as T;
}


const TRAINEE_REVIEW_HOME_HINT_PREFIX = 'dutysync:trainee-reviews-home-until:v1:';
const TRAINEE_REVIEW_HOME_CACHE_MS = 60 * 1000;
const educatorHubReadInFlight = new Map<string, Promise<unknown>>();
const traineeReviewHomeCache = new Map<string, { cachedAt: number; value: TraineeReviewHomeAvailability }>();

async function callEducatorHubRead<T>(key: string, action: string, payload: Record<string, unknown> = {}): Promise<T> {
  const existing = educatorHubReadInFlight.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const promise = callEducatorHub<T>(action, payload);
  educatorHubReadInFlight.set(key, promise);
  try { return await promise; }
  finally { if (educatorHubReadInFlight.get(key) === promise) educatorHubReadInFlight.delete(key); }
}
export type EducatorWeekendHomeProof = { allowed: boolean; education9DDays: number };

// Riyadh calendar dates are already resolved by dashboardContext. Use UTC noon
// only to obtain the ISO date's weekday without depending on the device timezone.
export function isRiyadhWeekendDateKey(dateKey: string): boolean {
  const match = String(dateKey || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12));
  if (date.getUTCFullYear() !== Number(match[1])
    || date.getUTCMonth() + 1 !== Number(match[2])
    || date.getUTCDate() !== Number(match[3])) return false;
  return date.getUTCDay() === 5 || date.getUTCDay() === 6;
}

// A 9D weekend card must be backed by the *authenticated backend* weekly
// decision, never by a role claim, cached schedule label, or today's empty cell.
export function resolveVerifiedEducatorWeekendAccess(result: {
  allowed?: boolean;
  readOnly?: boolean;
  reason?: string;
  todayDateKey?: string;
  weekendEducationEligibility?: { eligible?: boolean; education9DDays?: number } | null;
} | null | undefined, expectedDateKey: string): EducatorWeekendHomeProof {
  const denied = { allowed: false, education9DDays: 0 };
  if (!isRiyadhWeekendDateKey(expectedDateKey) || !result || result.readOnly === true
    || result.allowed !== true || result.reason !== 'education_9d'
    || result.todayDateKey !== expectedDateKey) return denied;
  const eligibility = result.weekendEducationEligibility;
  const days = eligibility?.education9DDays;
  if (eligibility?.eligible !== true || typeof days !== 'number' || !Number.isInteger(days) || days < 3 || days > 5) return denied;
  return { allowed: true, education9DDays: days };
}

export async function verifyEducatorHubAccess() {
  const uid = String(auth.currentUser?.uid || '');
  const scope = viewAsCacheSuffix();
  if (!uid) throw new Error('Education access unavailable');
  const result = await callEducatorHubRead<{
    allowed: true;
    reason: string;
    todayDateKey: string;
    readOnly?: boolean;
    weekendEducationEligibility?: { eligible: boolean; education9DDays: number };
  }>(`access:${uid}:${scope}`, 'access');
  if (uid !== String(auth.currentUser?.uid || '') || scope !== viewAsCacheSuffix()) {
    throw new Error('Education access unavailable');
  }
  return result;
}

export function peekEducatorHubHomeCache(cacheIdentity = '') {
  const key = educatorHubHomeCacheKey(cacheIdentity);
  if (!key || educatorHomeCache?.key !== key) return null;
  return {
    value: educatorHomeCache.value,
    stale: Date.now() - educatorHomeCache.cachedAt >= EDUCATOR_HUB_HOME_CACHE_MS,
  };
}

export async function loadEducatorHubHome(cacheIdentity = '', force = false) {
  const key = educatorHubHomeCacheKey(cacheIdentity);
  const now = Date.now();
  if (!force && key && educatorHomeCache?.key === key && now - educatorHomeCache.cachedAt < EDUCATOR_HUB_HOME_CACHE_MS) return educatorHomeCache.value;
  if (key && educatorHomeInFlight?.key === key) return educatorHomeInFlight.promise;
  const promise = callEducatorHub<EducatorHubHomeData>('home');
  if (key) educatorHomeInFlight = { key, promise };
  try {
    const value = await promise;
    if (key) educatorHomeCache = { key, cachedAt: Date.now(), value };
    return value;
  } finally {
    if (key && educatorHomeInFlight?.promise === promise) educatorHomeInFlight = null;
  }
}

export function invalidateEducatorHubHomeCache() { educatorHomeCache = null; }

export async function loadEducatorHubRecent() {
  return callEducatorHub<{ items: TraineeSpotCheckSummary[] }>('recent');
}

export async function loadSpotCheckProgress() {
  return callEducatorHubRead<SpotCheckProgressData>('spot_progress', 'spot_progress');
}

export async function searchEducatorHubOrientees(searchText: string) {
  return callEducatorHub<{ items: OrienteeHubRecord[] }>('search_orientee', { query: searchText });
}

export async function loadEducatorDutyContext(directoryId: string, dateKey?: string) {
  return callEducatorHub<{ context: EducatorDutyContext }>('duty_context', { directoryId, ...(dateKey ? { dateKey } : {}) });
}

export async function planEducatorSpotDate(directoryId: string, plannedDateKey: string) {
  return callEducatorHub<{ scheduleId: string; plannedDateKey: string; minDateKey: string; maxDateKey: string }>('plan_spot_date', { directoryId, plannedDateKey });
}

export async function loadEducatorHubTrainee(directoryId: string) {
  return callEducatorHub<EducatorHubTraineeBundle>('trainee', { directoryId });
}

export async function loadEducatorHubHistory(directoryId: string, cursorKey?: string | null) {
  return callEducatorHub<{ items: SpotCheckHistoryItem[]; nextCursorKey: string | null }>('history', {
    directoryId,
    cursorKey: cursorKey || '',
  });
}

export async function loadEducatorSpotCheckDetails(directoryId: string, spotCheckId: string) {
  return callEducatorHub<{ item: SpotCheckDetails; canFinalize: boolean; canDelete: boolean }>('details', { directoryId, spotCheckId });
}

export async function submitEducatorSpotCheck(input: SubmitSpotCheckInput) {
  const result = await callEducatorHub<{ ok: true; spotCheckId: string; duplicate: boolean }>('submit', input as any);
  invalidateEducatorHubHomeCache();
  return result;
}

export async function finalizeEducatorSpotCheck(directoryId: string, spotCheckId: string) {
  const result = await callEducatorHub<{ ok: true; status: string }>('finalize_spot', { directoryId, spotCheckId });
  invalidateEducatorHubHomeCache();
  return result;
}

export async function deleteEducatorSpotCheck(directoryId: string, spotCheckId: string, reason: string) {
  const result = await callEducatorHub<{ ok: true; deleted: true }>('delete_spot', { directoryId, spotCheckId, reason });
  invalidateEducatorHubHomeCache();
  return result;
}

export async function loadTraineeEventHome(cacheIdentity = '', force = false) {
  const scope = `${String(cacheIdentity || '').trim().toLowerCase() || 'home'}${viewAsCacheSuffix()}`;
  return callEducatorHubRead<TraineeEventHomeData>(`trainee_event_home:${scope}:${force ? Date.now() : 'cached'}`, 'trainee_event_home');
}

export async function loadTraineeEventFormContext(directoryId: string, dateKey: string) {
  return callEducatorHub<TraineeEventFormContext>('trainee_event_form_context', { directoryId, dateKey });
}

export async function loadTraineeEvents(input: { directoryId: string; startDate?: string; endDate?: string; eventType?: string; status?: string }) {
  return callEducatorHub<{ trainee: OrienteeHubRecord; items: TraineeEventItem[] }>('trainee_event_list', input as any);
}

export async function loadEducationAssignmentAuthority(dateKey: string): Promise<EffectiveEducationTrainerAuthority> {
  const scope = educatorCoverageScope();
  if (!scope || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) throw new Error('Current preceptor matches are unavailable.');
  const callable = httpsCallable(cloudFunctions, 'traineeAttendanceApi');
  const result: any = await callable({ action: 'education_effective_matches', dateKey });
  if (scope !== educatorCoverageScope()) throw new Error('Current preceptor matches are unavailable.');
  const data = result?.data;
  if (data?.contractVersion !== 1 || data?.dateKey !== dateKey || !Array.isArray(data.items) || data.items.length > 250) {
    throw new Error('Current preceptor matches could not be verified.');
  }
  // Old deployed servers lack this projection. Never fall back to Dashboard
  // guesses; deny new assignments until the authoritative response is available.
  const eligibleTrainers: VerifiedEducationTrainerCandidate[] = Array.isArray(data.eligibleTrainers)
    && data.eligibleTrainers.length <= 640
    && data.eligibleTrainers.every((member: any) => member && typeof member.employeeId === 'string'
      && member.employeeId.length > 0 && typeof member.employeeName === 'string'
      && (member.shift === 'day' || member.shift === 'night'))
    ? data.eligibleTrainers as VerifiedEducationTrainerCandidate[] : [];
  return { items: data.items as EffectiveEducationTrainerMatch[], eligibleTrainers };
}

export async function loadEffectiveEducationTrainerMatches(dateKey: string): Promise<EffectiveEducationTrainerMatch[]> {
  return (await loadEducationAssignmentAuthority(dateKey)).items;
}

export async function loadTraineeEventDayStatus(dateKey: string) {
  return callEducatorHubRead<{ dateKey: string; items: TraineeEventItem[] }>(`trainee_event_day_status:${dateKey}${viewAsCacheSuffix()}`, 'trainee_event_day_status', { dateKey });
}

export async function saveTraineeEvent(input: SaveTraineeEventInput) {
  const result = await callEducatorHub<{ ok: true; eventId: string }>('trainee_event_save', input as any);
  invalidateEducatorHubHomeCache();
  educatorHubReadInFlight.clear();
  return result;
}

export async function cancelTraineeEvent(eventId: string, expectedRevision: number, reason: string) {
  const result = await callEducatorHub<{ ok: true; cancelled: true }>('trainee_event_cancel', { eventId, expectedRevision, reason });
  invalidateEducatorHubHomeCache();
  educatorHubReadInFlight.clear();
  return result;
}

export async function loadTraineeEventReport(input: { directoryId: string; periods: TraineeEventReportPeriod[]; eventType?: string; includeCancelled?: boolean }) {
  return callEducatorHub<TraineeEventReport>('trainee_event_report', input as any);
}

export async function loadTraineeEventOverviewReport(input: { periods: TraineeEventReportPeriod[] }) {
  return callEducatorHub<TraineeEventOverviewReport>('trainee_event_overview_report', input as any);
}

export async function loadMySpotChecks() {
  return callEducatorHubRead<{ items: MySpotCheckItem[] }>('my_spot_list', 'my_spot_list');
}

export async function loadMySpotCheckDetails(spotCheckId: string) {
  return callEducatorHubRead<{ item: MySpotCheckItem }>(`my_spot_details:${spotCheckId}`, 'my_spot_details', { spotCheckId });
}

export async function respondToMySpotCheck(spotCheckId: string, comment: string) {
  return callEducatorHub<{ ok: true; status: string }>('respond_spot', { spotCheckId, comment });
}

function traineeReviewScopeKey(cacheIdentity = '') {
  const identity = String(cacheIdentity || '').trim().toLowerCase() || 'trainer';
  return `${identity}${viewAsCacheSuffix()}`;
}

function traineeReviewHintKey(cacheIdentity: string) {
  const key = traineeReviewScopeKey(cacheIdentity);
  return key ? `${TRAINEE_REVIEW_HOME_HINT_PREFIX}${key}` : '';
}

export async function loadTraineeReviewHomeHint(cacheIdentity: string) {
  const key = traineeReviewHintKey(cacheIdentity);
  if (!key) return 0;
  const raw = await AsyncStorage.getItem(key).catch(() => null);
  const until = Number(raw || 0);
  if (!Number.isFinite(until) || until <= Date.now()) {
    if (raw) await AsyncStorage.removeItem(key).catch(() => null);
    return 0;
  }
  return until;
}

async function persistTraineeReviewHomeHint(cacheIdentity: string, items: TraineeReviewListItem[]) {
  const key = traineeReviewHintKey(cacheIdentity);
  if (!key) return;
  const maxExpiry = items.reduce((max, item) => Math.max(max, Number(item.expiresAtMs || 0)), 0);
  if (maxExpiry > Date.now()) await AsyncStorage.setItem(key, String(maxExpiry)).catch(() => null);
  else await AsyncStorage.removeItem(key).catch(() => null);
}

async function persistTraineeReviewHomeUntil(cacheIdentity: string, availableUntilMs: number) {
  const key = traineeReviewHintKey(cacheIdentity);
  if (!key) return;
  const until = Number(availableUntilMs || 0);
  if (Number.isFinite(until) && until > Date.now()) await AsyncStorage.setItem(key, String(until)).catch(() => null);
  else await AsyncStorage.removeItem(key).catch(() => null);
}

export async function loadTraineeReviewHomeAvailability(cacheIdentity: string, force = false) {
  const identity = String(cacheIdentity || '').trim().toLowerCase();
  if (!identity) return { hasReviews: false, availableUntilMs: 0 } as TraineeReviewHomeAvailability;
  const key = traineeReviewScopeKey(identity);
  const cached = traineeReviewHomeCache.get(key);
  if (!force && cached && Date.now() - cached.cachedAt < TRAINEE_REVIEW_HOME_CACHE_MS) return cached.value;
  const value = await callEducatorHubRead<TraineeReviewHomeAvailability>(`trainer_reviews_home:${key}`, 'trainer_reviews_home');
  const normalized = {
    hasReviews: value?.hasReviews === true,
    availableUntilMs: Math.max(0, Number(value?.availableUntilMs || 0)),
  };
  traineeReviewHomeCache.set(key, { cachedAt: Date.now(), value: normalized });
  await persistTraineeReviewHomeUntil(identity, normalized.hasReviews ? normalized.availableUntilMs : 0);
  return normalized;
}

export async function loadTraineeReviews(cacheIdentity = '') {
  const scope = traineeReviewScopeKey(cacheIdentity);
  const result = await callEducatorHubRead<{ items: TraineeReviewListItem[] }>(`trainer_reviews_list:${scope}`, 'trainer_reviews_list');
  const items = Array.isArray(result?.items) ? result.items : [];
  await persistTraineeReviewHomeHint(cacheIdentity, items);
  return { items };
}
export async function loadTraineeReviewHistory(cacheIdentity = '', force = false) {
  const scope = traineeReviewScopeKey(cacheIdentity);
  const key = `trainer_review_history:${scope}${viewAsCacheSuffix()}:${force ? Date.now() : 'cached'}`;
  return callEducatorHubRead<TraineeReviewHistoryData>(key, 'trainer_review_history');
}
export async function loadTraineeReviewDetails(trainerReviewId: string) { return callEducatorHubRead<{ item: TraineeReviewDetailsItem }>(`trainer_review_details:${trainerReviewId}${viewAsCacheSuffix()}`, 'trainer_review_details', { trainerReviewId }); }
export async function markTraineeReviewViewed(trainerReviewId: string) { return callEducatorHub<{ ok: true; viewedAtMs: number }>('trainer_review_view', { trainerReviewId }); }

export async function loadDailyClinicalOwnHistory(month: string) {
  return callEducatorHub<{ month: string; items: Pick<DailyClinicalProgressRecord, 'id' | 'dateKey' | 'status' | 'trainerName' | 'trainerEmployeeId' | 'trackLabel' | 'area'>[] }>('daily_progress_own_history', { month });
}
export type MonthlyMonitoringRow = { preceptorEmployeeId: string; preceptorName: string; totalEvaluations: number; validAssignments: number; invalidAssignments: number; justifiedEvaluations: number; invalidEvaluations: number; invalidStatistics: number; missedEvaluations: number; technicalMissedEvaluations: number; unclassifiedLate: number; justifiedLate: number; score: number; maximum: number; percentage: number | null; entries: { dateKey: string; directoryId: string; recordId: string; orienteeName: string; educatorName: string; ratings: Record<string, number>; feedback: string; latePreceptorProcessing: { decision: string; classification?: string; comment?: string } | null; source: string; manualNote: string; monitoringKind?: string; counted?: boolean }[] };
export async function loadMonthlyPreceptorMonitoring(month: string, ownOnly: boolean) {
  return callEducatorHub<{ month: string; rows: MonthlyMonitoringRow[] }>(ownOnly ? 'preceptor_monitoring_own' : 'preceptor_monitoring_month', { month });
}

export async function loadDailyClinicalProgressHome(dateKey = '') {
  const cleanDateKey = String(dateKey || '').trim();
  return callEducatorHubRead<DailyClinicalHomeData>(`daily_progress_home:${cleanDateKey || 'today'}${viewAsCacheSuffix()}`, 'daily_progress_home', cleanDateKey ? { dateKey: cleanDateKey } : {});
}

export async function openDailyClinicalProgress(dateKey = '') {
  const cleanDateKey = String(dateKey || '').trim();
  const result = await callEducatorHub<{ record: DailyClinicalProgressRecord; context: DailyClinicalHomeData['context'] }>('daily_progress_open', cleanDateKey ? { dateKey: cleanDateKey } : {});
  educatorHubReadInFlight.clear();
  return result;
}

export async function saveDailyClinicalProgressDraft(input: {
  recordId: string;
  statistics: Record<string, number>;
  education: Record<string, number>;
  observationOnly: boolean;
  shiftSatisfaction: number;
  traineeReflection: string;
  expectedRevision: number;
}) {
  const result = await callEducatorHub<{ ok: true; record: DailyClinicalProgressRecord }>('daily_progress_save_draft', input as any);
  educatorHubReadInFlight.clear();
  return result;
}

export async function submitDailyClinicalProgress(recordId: string, expectedRevision: number) {
  const result = await callEducatorHub<{ ok: true; record: DailyClinicalProgressRecord }>('daily_progress_submit', { recordId, expectedRevision });
  educatorHubReadInFlight.clear();
  traineeReviewHomeCache.clear();
  return result;
}

export async function decideDailyClinicalTrainerReview(input: {
  recordId: string;
  decision: 'approve' | 'return';
  verifiedStatistics?: Record<string, number>;
  ratings?: Record<string, string>;
  criterionComments?: Record<string, string>;
  preceptorComment?: string;
  assignment?: string;
  reason?: string;
  expectedRevision: number;
}) {
  const result = await callEducatorHub<{ ok: true; record: DailyClinicalProgressRecord }>('daily_progress_trainer_decide', input as any);
  educatorHubReadInFlight.clear();
  traineeReviewHomeCache.clear();
  return result;
}

export async function loadDailyClinicalDashboard(force = false) {
  const key = `daily_progress_dashboard${viewAsCacheSuffix()}:${force ? Date.now() : 'cached'}`;
  return callEducatorHubRead<DailyClinicalDashboardData>(key, 'daily_progress_dashboard');
}

export async function loadDailyClinicalProfile(directoryId: string) {
  return callEducatorHubRead<DailyClinicalProgressProfile>(`daily_progress_profile:${directoryId}${viewAsCacheSuffix()}`, 'daily_progress_profile', { directoryId });
}

export async function searchDailyClinicalProgressTrainees(query: string) {
  return callEducatorHubRead<{ items: OrienteeHubRecord[] }>(`daily_progress_search:${String(query || '').trim().toLowerCase()}${viewAsCacheSuffix()}`, 'daily_progress_search', { query });
}

export async function loadDailyClinicalEducatorRecord(directoryId: string, recordId: string) {
  return callEducatorHubRead<{ record: DailyClinicalProgressRecord; canDelete: boolean }>(`daily_progress_educator_record:${directoryId}:${recordId}${viewAsCacheSuffix()}`, 'daily_progress_educator_record', { directoryId, recordId });
}

export async function decideDailyClinicalEducatorReview(input: {
  directoryId: string;
  recordId: string;
  decision: 'approve' | 'return';
  educatorComment?: string;
  reason?: string;
  expectedRevision: number;
  verifiedStatistics?: Record<string, number>;
  ratings?: Record<string, string>;
  criterionComments?: Record<string, string>;
  preceptorQuality?: { assignmentQuality: 1 | 2; statisticsAccuracy: 1 | 2; preceptorComments: 1 | 2; feedback: string };
  latePreceptorProcessing?: { decision: 'justified' | 'unjustified'; comment?: string; classification?: 'technical_missed' | 'missed' };
}) {
  // v4 supports optional late comments and explicit missed categories; earlier server contracts remain available.
  const result = await callEducatorHub<{ ok: true; record: DailyClinicalProgressRecord }>('daily_progress_educator_decide_v4', input as any);
  educatorHubReadInFlight.clear();
  return result;
}

export async function deleteDailyClinicalProgress(input: {
  directoryId: string;
  recordId: string;
  reason: string;
  expectedRevision: number;
}) {
  const result = await callEducatorHub<{ ok: true; deleted: true }>('daily_progress_delete', input as any);
  educatorHubReadInFlight.clear();
  traineeReviewHomeCache.clear();
  return result;
}

export async function loadAssignedEducatorAccess() {
  return callEducatorHubRead<{ canAssign: boolean; reason: string }>('assigned_educator_access', 'assigned_educator_access');
}

export async function setAssignedEducator(input: { directoryId: string; employeeId: string }) {
  const result = await callEducatorHub<{
    ok: true;
    orientee: OrienteeHubRecord;
    assignedEducator: { employeeId: string; name: string; assignedAtMs: number };
  }>('assigned_educator_set', input as any);
  educatorHubReadInFlight.clear();
  return result;
}


export async function loadEducationQualityReport(input: { startDate: string; endDate: string }) {
  return callEducatorHub<import('./educationQualityTypes').EducationQualityReport>('education_quality_report', input);
}

export async function saveManualPreceptorMonitoring(input: { month: string; directoryId: string; recordId: string; manualNote: string; preceptorQuality: { assignmentQuality: 1 | 2; statisticsAccuracy: 1 | 2; preceptorComments: 1 | 2; feedback: string } }) {
  return callEducatorHub<{ ok: true; idempotent: boolean }>('preceptor_monitoring_manual_save', input);
}

export type ExternalMonitoringContext = { dateKey: string; preceptorEmployeeId: string; preceptorName: string; proof: string };
export type ExternalMonitoringInput = { month: string; directoryId: string; dateKey: string };
export async function previewExternalPreceptorMonitoring(input: ExternalMonitoringInput) {
  return callEducatorHub<ExternalMonitoringContext>('preceptor_monitoring_external_preview', input);
}
export async function saveExternalPreceptorMonitoring(input: ExternalMonitoringInput & { proof: string; monitoringKind: 'evaluation' | 'missed' | 'technical_missed'; manualNote: string; confirmedOutsideDutySync: boolean; preceptorQuality?: { assignmentQuality: 1 | 2; statisticsAccuracy: 1 | 2; preceptorComments: 1 | 2; feedback: string } }) {
  return callEducatorHub<{ ok: true; idempotent: boolean }>('preceptor_monitoring_external_save', input);
}
