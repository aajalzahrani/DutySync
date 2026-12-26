import { httpsCallable } from '../viewAs/guardedFunctions';
import { viewAsCacheSuffix } from '../viewAs/viewAsRuntime';
import { getExecutiveShowcaseRuntimeState, isExecutiveShowcaseRuntimeActive } from '../showcase/executiveShowcaseRuntime';
import { cloudFunctions } from '../firebaseConfig';
import {
  loadShowcaseRcaChallenge,
  loadShowcaseRcaHub,
  startShowcaseRcaChallenge,
  submitShowcaseRcaAnswers,
  submitShowcaseRcaEntry,
} from './rcaShowcaseSandbox';
import type {
  ExcellenceChallenge,
  RcaAutomaticResult,
  RcaChallengeDetail,
  RcaChallengeDraft,
  RcaChallengeStart,
  RcaHub,
  RcaLeaderboardRow,
  RcaManagementDetail,
  RcaQuestion,
  RcaTeamLeaderboardRow,
} from './excellenceTypes';

const HUB_TTL_MS = 30 * 1000;
let hubCache: { scope: string; expiresAt: number; value: RcaHub } | null = null;
let hubInFlight: { scope: string; promise: Promise<RcaHub> } | null = null;

function rcaCacheScope() {
  if (isExecutiveShowcaseRuntimeActive()) {
    const showcase = getExecutiveShowcaseRuntimeState();
    return `showcase:${showcase.sessionId || 'active'}`;
  }
  return viewAsCacheSuffix() || 'production';
}

function friendlyError(error: any, fallback = 'RCA Challenges is taking a quick break. Please try again.') {
  const message = String(error?.message || '').replace(/^Firebase:\s*/i, '').replace(/\s*\([^)]*\)\.?$/, '').trim();
  const clean = message
    .replace(/^internal\s*/i, '')
    .replace(/^permission-denied\s*/i, '')
    .replace(/^failed-precondition\s*/i, '')
    .trim();
  const wrapped: any = new Error(clean || fallback);
  wrapped.code = String(error?.code || 'rca/unknown');
  return wrapped;
}

async function callRca<T = any>(payload: Record<string, any>): Promise<T> {
  const callable = httpsCallable(cloudFunctions, 'rcaChallengesApi');
  try {
    const response: any = await callable(payload);
    if (!response?.data || typeof response.data !== 'object') throw new Error('Challenge response was unavailable.');
    return response.data as T;
  } catch (error) {
    throw friendlyError(error);
  }
}

export function invalidateRcaChallengesCache() {
  hubCache = null;
  hubInFlight = null;
}

export async function loadRcaHub(force = false): Promise<RcaHub> {
  const scope = rcaCacheScope();
  if (!force && hubCache && hubCache.scope === scope && hubCache.expiresAt > Date.now()) return hubCache.value;
  if (!force && hubInFlight && hubInFlight.scope === scope) return hubInFlight.promise;
  const promise = (isExecutiveShowcaseRuntimeActive()
    ? loadShowcaseRcaHub()
    : callRca<{ ok: true } & RcaHub>({ action: 'hub' }).then((response) => ({
      season: response.season,
      challenges: Array.isArray(response.challenges) ? response.challenges : [],
      leaderboard: Array.isArray(response.leaderboard) ? response.leaderboard : [],
    })))
    .then((value) => {
      hubCache = { scope, expiresAt: Date.now() + HUB_TTL_MS, value };
      return value;
    })
    .finally(() => { if (hubInFlight?.scope === scope) hubInFlight = null; });
  hubInFlight = { scope, promise };
  return promise;
}

export async function loadRcaChallenge(challengeId: string): Promise<RcaChallengeDetail> {
  if (isExecutiveShowcaseRuntimeActive()) return loadShowcaseRcaChallenge(challengeId);
  const response = await callRca<any>({ action: 'challenge', challengeId });
  return {
    challenge: response.challenge,
    myResult: response.myResult || null,
    leaderboard: Array.isArray(response.leaderboard) ? response.leaderboard : [],
    teamLeaderboard: Array.isArray(response.teamLeaderboard) ? response.teamLeaderboard : [],
  };
}

export async function startRcaChallenge(challengeId: string): Promise<RcaChallengeStart> {
  if (isExecutiveShowcaseRuntimeActive()) return startShowcaseRcaChallenge(challengeId);
  const response = await callRca<any>({ action: 'start', challengeId });
  return {
    challenge: response.challenge,
    attempt: response.attempt,
    questions: Array.isArray(response.questions) ? response.questions : [],
    mode: response.mode,
  };
}

export async function submitRcaAnswers(challengeId: string, answers: Record<string, string[]>): Promise<{
  result: RcaAutomaticResult;
  leaderboard: RcaLeaderboardRow[];
  teamLeaderboard: RcaTeamLeaderboardRow[];
}> {
  if (isExecutiveShowcaseRuntimeActive()) {
    const response = await submitShowcaseRcaAnswers(challengeId, answers);
    invalidateRcaChallengesCache();
    return response;
  }
  const response = await callRca<any>({ action: 'submit', challengeId, answers });
  invalidateRcaChallengesCache();
  return {
    result: response.result,
    leaderboard: Array.isArray(response.leaderboard) ? response.leaderboard : [],
    teamLeaderboard: Array.isArray(response.teamLeaderboard) ? response.teamLeaderboard : [],
  };
}

export async function submitRcaEntry(challengeId: string, entryText: string) {
  if (isExecutiveShowcaseRuntimeActive()) {
    const result = await submitShowcaseRcaEntry(challengeId, entryText);
    invalidateRcaChallengesCache();
    return result;
  }
  const response = await callRca<any>({ action: 'submit_entry', challengeId, entryText });
  invalidateRcaChallengesCache();
  return response.result;
}

export async function loadRcaManagementList(force = false): Promise<ExcellenceChallenge[]> {
  if (force) invalidateRcaChallengesCache();
  const response = await callRca<any>({ action: 'management_list' });
  return Array.isArray(response.challenges) ? response.challenges : [];
}

export async function loadRcaManagementDetail(challengeId: string): Promise<RcaManagementDetail> {
  const response = await callRca<any>({ action: 'management_detail', challengeId });
  return {
    challenge: response.challenge,
    builder: response.builder || { questions: [] },
    results: Array.isArray(response.results) ? response.results : [],
    pendingReview: Number(response.pendingReview || 0),
    questionAnalytics: Array.isArray(response.questionAnalytics) ? response.questionAnalytics : [],
    leaderboard: Array.isArray(response.leaderboard) ? response.leaderboard : [],
    teamLeaderboard: Array.isArray(response.teamLeaderboard) ? response.teamLeaderboard : [],
  };
}

export async function saveRcaChallengeDraft(draft: RcaChallengeDraft, challengeId?: string): Promise<ExcellenceChallenge> {
  const response = await callRca<any>({ action: 'save_challenge', challengeId: challengeId || '', challenge: draft });
  invalidateRcaChallengesCache();
  return response.challenge;
}

export async function publishRcaChallenge(challengeId: string): Promise<ExcellenceChallenge> {
  const response = await callRca<any>({ action: 'publish', challengeId });
  invalidateRcaChallengesCache();
  return response.challenge;
}

export async function closeRcaChallenge(challengeId: string): Promise<ExcellenceChallenge> {
  const response = await callRca<any>({ action: 'close', challengeId });
  invalidateRcaChallengesCache();
  return response.challenge;
}

export async function finalizeRcaChallenge(challengeId: string) {
  const response = await callRca<any>({ action: 'finalize', challengeId });
  invalidateRcaChallengesCache();
  return { challenge: response.challenge as ExcellenceChallenge, winners: Array.isArray(response.winners) ? response.winners : [] };
}

export async function archiveRcaChallenge(challengeId: string) {
  await callRca({ action: 'archive', challengeId });
  invalidateRcaChallengesCache();
}

export async function scoreRcaEntry(input: {
  challengeId: string;
  employeeId: string;
  scorePercent?: number;
  rubricScores?: Record<string, number>;
  reviewerNote?: string;
}) {
  const response = await callRca<any>({ action: 'score_entry', ...input });
  invalidateRcaChallengesCache();
  return response.result;
}

export async function adjustRcaBowlScore(challengeId: string, team: string, delta: number): Promise<ExcellenceChallenge> {
  const response = await callRca<any>({ action: 'bowl_score', challengeId, team, delta });
  invalidateRcaChallengesCache();
  return response.challenge;
}

export function newQuestion(index: number): RcaQuestion {
  return {
    id: `q_${Date.now().toString(36)}_${index}`,
    type: 'single',
    prompt: '',
    options: [
      { id: 'a', text: '' },
      { id: 'b', text: '' },
      { id: 'c', text: '' },
      { id: 'd', text: '' },
    ],
    correctOptionIds: [],
    explanation: '',
    points: 1,
  };
}
