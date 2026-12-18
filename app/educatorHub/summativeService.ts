import { httpsCallable } from '../viewAs/guardedFunctions';
import { cloudFunctions } from '../firebaseConfig';
import type {
  MyEvaluationItem,
  MyEvaluationSummary,
  SubmitSummativeInput,
  SummativeCenterData,
  SummativeCenterItem,
  SummativeDashboardData,
  SummativeDecision,
  SummativeEducatorDetailsResult,
  SummativePreceptorOption,
} from './summativeTypes';

const API_NAME = 'educatorSummativeApi';
const MY_SUMMARY_CACHE_MS = 60 * 1000;
const PRECEPTOR_CACHE_MS = 5 * 60 * 1000;
let mySummaryCache: { key: string; cachedAt: number; value: MyEvaluationSummary } | null = null;
let mySummaryInFlight: { key: string; promise: Promise<MyEvaluationSummary> } | null = null;
const preceptorCache = new Map<string, { cachedAt: number; items: SummativePreceptorOption[] }>();
const preceptorInFlight = new Map<string, Promise<SummativePreceptorOption[]>>();
const summativeReadInFlight = new Map<string, Promise<unknown>>();

async function callSummative<T>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
  const fn = httpsCallable(cloudFunctions, API_NAME);
  const result: any = await fn({ action, ...payload });
  return result?.data as T;
}

async function callSummativeRead<T>(key: string, action: string, payload: Record<string, unknown> = {}): Promise<T> {
  const existing = summativeReadInFlight.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const promise = callSummative<T>(action, payload);
  summativeReadInFlight.set(key, promise);
  try {
    return await promise;
  } finally {
    if (summativeReadInFlight.get(key) === promise) summativeReadInFlight.delete(key);
  }
}

export function invalidateMyEvaluationSummaryCache() { mySummaryCache = null; }

export async function loadMyEvaluationSummary(cacheIdentity: string, force = false) {
  const key = String(cacheIdentity || '').trim().toLowerCase();
  const now = Date.now();
  if (!force && key && mySummaryCache?.key === key && now - mySummaryCache.cachedAt < MY_SUMMARY_CACHE_MS) return mySummaryCache.value;
  if (key && mySummaryInFlight?.key === key) return mySummaryInFlight.promise;
  const promise = callSummative<{ summary: MyEvaluationSummary }>('my_summary').then((result) => result.summary);
  if (key) mySummaryInFlight = { key, promise };
  try {
    const value = await promise;
    if (key) mySummaryCache = { key, cachedAt: Date.now(), value };
    return value;
  } finally {
    if (key && mySummaryInFlight?.promise === promise) mySummaryInFlight = null;
  }
}

export async function loadMyEvaluations() { return callSummativeRead<{ items: MyEvaluationItem[] }>('my_list', 'my_list'); }
export async function loadMyEvaluationDetails(evaluationId: string) { return callSummativeRead<{ item: MyEvaluationItem }>(`my_details:${evaluationId}`, 'my_details', { evaluationId }); }

export async function respondToMyEvaluation(evaluationId: string, decision: SummativeDecision, reflection: string) {
  const result = await callSummative<{ ok: true; status: string }>('respond', { evaluationId, decision, reflection });
  invalidateMyEvaluationSummaryCache();
  return result;
}

export async function planSummativeDate(directoryId: string, plannedDateKey: string) {
  return callSummative<{ scheduleId: string; plannedDateKey: string; minDateKey: string; maxDateKey: string }>('plan_date', { directoryId, plannedDateKey });
}

export async function loadSummativeDutyContext(directoryId: string, dateKey: string) {
  return callSummativeRead<{ context: import('./educatorHubTypes').EducatorDutyContext }>(`duty_context:${directoryId}:${dateKey}`, 'duty_context', { directoryId, dateKey });
}

export async function searchSummativePreceptors(query: string) {
  const key = String(query || '').trim().toLowerCase();
  if (key.length < 2) return [];
  const cached = preceptorCache.get(key);
  if (cached && Date.now() - cached.cachedAt < PRECEPTOR_CACHE_MS) return cached.items;
  const inFlight = preceptorInFlight.get(key);
  if (inFlight) return inFlight;
  const promise = callSummative<{ items: SummativePreceptorOption[] }>('preceptor_search', { query: key }).then((result) => result.items || []);
  preceptorInFlight.set(key, promise);
  try {
    const items = await promise;
    preceptorCache.set(key, { cachedAt: Date.now(), items });
    return items;
  } finally {
    if (preceptorInFlight.get(key) === promise) preceptorInFlight.delete(key);
  }
}

export async function loadSummativeCenter() { return callSummativeRead<SummativeCenterData>('center', 'center'); }
export async function loadSummativeEducatorHistory(directoryId: string) { return callSummative<{ items: SummativeCenterItem[] }>('educator_history', { directoryId }); }
export async function loadSummativeDashboard() { return callSummativeRead<SummativeDashboardData>('dashboard', 'dashboard'); }
export async function loadSummativeEducatorDetails(evaluationId: string) { return callSummativeRead<SummativeEducatorDetailsResult>(`details:${evaluationId}`, 'details', { evaluationId }); }
export async function submitSummativeEvaluation(input: SubmitSummativeInput) { return callSummative<{ ok: true; evaluationId: string; duplicate: boolean }>('submit', input as any); }
export async function reviseSummativeEvaluation(evaluationId: string, input: Pick<SubmitSummativeInput, 'responses' | 'criterionComments' | 'educatorNoteAssignment' | 'preceptorRecommendations' | 'precepteeRecommendations'> & { reviewResponse?: string }) { return callSummative<{ ok: true; status: string }>('revise', { evaluationId, ...input }); }
export async function maintainSummativeEvaluation(evaluationId: string, response: string) { return callSummative<{ ok: true; status: string }>('maintain', { evaluationId, response }); }
export async function finalizeSummativeEvaluation(evaluationId: string, response = '') { return callSummative<{ ok: true; status: string }>('finalize', { evaluationId, response }); }
export async function rejectSummativeEvaluation(evaluationId: string, reason: string) { return callSummative<{ ok: true; status: string }>('reject', { evaluationId, reason }); }
export async function deleteSummativeEvaluation(evaluationId: string, reason: string) { return callSummative<{ ok: true; status: string }>('delete', { evaluationId, reason }); }
