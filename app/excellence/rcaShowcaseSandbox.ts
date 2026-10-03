import AsyncStorage from '@react-native-async-storage/async-storage';

import { getExecutiveShowcaseRuntimeState, isExecutiveShowcaseFeatureEnabled } from '../showcase/executiveShowcaseRuntime';
import { executiveShowcaseRcaStateKey } from '../showcase/executiveShowcaseStorage';
import type {
  ExcellenceChallenge,
  RcaAutomaticResult,
  RcaChallengeDetail,
  RcaChallengeStart,
  RcaHub,
  RcaLeaderboardRow,
  RcaMyResult,
  RcaQuestion,
  RcaTeamLeaderboardRow,
} from './excellenceTypes';

const SCHEMA_VERSION = 1;
const SHOWCASE_EMPLOYEE_ID = 'SHOWCASE';
const SHOWCASE_EMPLOYEE_NAME = 'Showcase RT';

type ShowcaseAttempt = {
  status: string;
  attemptNo: number;
  startedAtMs: number;
  submittedAtMs: number;
  scorePercent: number;
  correctCount: number;
  totalQuestions: number;
  durationMs: number;
  qualified: boolean;
  rank: number | null;
  reviewStatus?: string;
  reviewerNote?: string;
  entryText?: string;
};

type ShowcaseState = {
  schemaVersion: 1;
  seededAtMs: number;
  season: RcaHub['season'];
  challenges: ExcellenceChallenge[];
  questions: Record<string, RcaQuestion[]>;
  attempts: Record<string, ShowcaseAttempt>;
  leaderboards: Record<string, RcaLeaderboardRow[]>;
  teamLeaderboards: Record<string, RcaTeamLeaderboardRow[]>;
};

function activeSession() {
  const state = getExecutiveShowcaseRuntimeState();
  if (!state.active || !state.sessionId || !isExecutiveShowcaseFeatureEnabled('rcaChallenges')) {
    throw new Error('RCA Challenges is not available in this Showcase session.');
  }
  return state;
}

function option(id: string, text: string) {
  return { id, text };
}

function question(
  id: string,
  type: RcaQuestion['type'],
  prompt: string,
  options: Array<{ id: string; text: string }>,
  correctOptionIds: string[],
  explanation: string,
): RcaQuestion {
  return { id, type, prompt, options, correctOptionIds, explanation, points: 1 };
}

function challenge(input: Partial<ExcellenceChallenge> & Pick<ExcellenceChallenge, 'id' | 'title' | 'format' | 'category'>, nowMs: number): ExcellenceChallenge {
  const state = input.state || 'active';
  const startsAtMs = input.startsAtMs ?? (state === 'upcoming' ? nowMs + 18 * 60 * 1000 : nowMs - 8 * 60 * 1000);
  const endsAtMs = input.endsAtMs ?? nowMs + 24 * 60 * 1000;
  return {
    id: input.id,
    title: input.title,
    description: input.description || '',
    format: input.format,
    category: input.category,
    audience: input.audience || { kind: 'all' },
    audienceLabel: input.audienceLabel || 'All RTs',
    winnerRule: input.winnerRule || 'top',
    winnerCount: input.winnerCount ?? 3,
    qualifyingScore: input.qualifyingScore ?? 80,
    scoringMode: input.scoringMode || 'accuracy_speed',
    attemptLimit: input.attemptLimit ?? 1,
    timeLimitSeconds: input.timeLimitSeconds ?? 180,
    questionCount: input.questionCount ?? 0,
    questionLimit: input.questionLimit ?? input.questionCount ?? 0,
    points: input.points ?? 100,
    status: input.status || (state === 'live' ? 'live' : 'published'),
    state,
    startsAtMs,
    endsAtMs,
    isMystery: input.isMystery === true,
    seasonKey: 'showcase-period',
    seasonLabel: 'Showcase Period',
    reward: input.reward || { kind: 'preferred_area', label: 'Preferred Area Pass' },
    stats: input.stats || { started: 6, submitted: 5, reviewed: 4 },
    winners: input.winners || [],
    winnerPublished: input.winnerPublished === true,
    entryPrompt: input.entryPrompt || '',
    rubric: input.rubric || [],
    bowlTeams: input.bowlTeams || [],
    liveScores: input.liveScores || {},
  };
}

function createSeedState(nowMs = Date.now()): ShowcaseState {
  const questions: Record<string, RcaQuestion[]> = {
    showcase_abg_sprint: [
      question('abg_1', 'single', 'A patient has pH 7.29, PaCO₂ 58 mmHg, HCO₃⁻ 27 mEq/L. What is the primary disorder?', [
        option('a', 'Respiratory acidosis'), option('b', 'Metabolic acidosis'), option('c', 'Respiratory alkalosis'), option('d', 'Metabolic alkalosis'),
      ], ['a'], 'The low pH with an elevated PaCO₂ points to primary respiratory acidosis.'),
      question('abg_2', 'multiple', 'Which findings support acute ventilatory failure?', [
        option('a', 'Rising PaCO₂'), option('b', 'Falling pH'), option('c', 'Improving alertness'), option('d', 'Increasing work of breathing'),
      ], ['a', 'b', 'd'], 'Hypercapnia, acidemia, and increasing work of breathing are key warning findings.'),
      question('abg_3', 'boolean', 'A normal SpO₂ alone rules out ventilatory failure.', [option('true', 'True'), option('false', 'False')], ['false'], 'Oxygenation and ventilation are different; SpO₂ does not rule out hypercapnia.'),
    ],
    showcase_ventilator_detective: [
      question('vent_1', 'single', 'Peak pressure rises while plateau pressure is unchanged. What should you suspect first?', [
        option('a', 'Increased airway resistance'), option('b', 'Reduced lung compliance'), option('c', 'Circuit disconnect'), option('d', 'Auto-triggering only'),
      ], ['a'], 'A rise in peak pressure with stable plateau pressure points toward airway resistance.'),
      question('vent_2', 'single', 'Which bedside action best helps distinguish resistance from compliance problems?', [
        option('a', 'Measure plateau pressure'), option('b', 'Increase FiO₂'), option('c', 'Silence alarms'), option('d', 'Reduce monitoring frequency'),
      ], ['a'], 'Plateau pressure helps separate resistive pressure from elastic pressure.'),
    ],
    showcase_unit_cup: [
      question('team_1', 'single', 'Before transporting a ventilated patient, what is the strongest first safety step?', [
        option('a', 'Confirm oxygen supply and emergency ventilation backup'), option('b', 'Increase respiratory rate'), option('c', 'Turn off alarms'), option('d', 'Disconnect humidification without review'),
      ], ['a'], 'Transport readiness starts with a verified oxygen source and emergency ventilation backup.'),
      question('team_2', 'boolean', 'A transport checklist should include airway security and battery status.', [option('true', 'True'), option('false', 'False')], ['true'], 'Airway security and equipment power are core transport safety checks.'),
    ],
  };

  const challenges: ExcellenceChallenge[] = [
    challenge({
      id: 'showcase_abg_sprint', title: 'ABG QuickFire', description: 'A fast accuracy-first ABG round.', format: 'quiz', category: 'Clinical',
      questionCount: 3, questionLimit: 3, timeLimitSeconds: 150, points: 120, qualifyingScore: 80,
      reward: { kind: 'preferred_area', label: 'Preferred Area Pass' },
    }, nowMs),
    challenge({
      id: 'showcase_ventilator_detective', title: 'Ventilator Detective', description: 'Trace the pressure pattern and identify the safest next step.', format: 'clinical_case', category: 'Clinical',
      questionCount: 2, questionLimit: 2, timeLimitSeconds: 180, points: 140,
      reward: { kind: 'no_float', label: 'No-Float Pass' },
    }, nowMs),
    challenge({
      id: 'showcase_unit_cup', title: 'Unit Cup · Safety Round', description: 'A team-based safety challenge normalized around accuracy.', format: 'team_quiz', category: 'Team',
      questionCount: 2, questionLimit: 2, timeLimitSeconds: 180, points: 160,
      reward: { kind: 'preferred_shift', label: 'Preferred Shift Token' },
    }, nowMs),
    challenge({
      id: 'showcase_innovation', title: 'Innovation Sprint', description: 'Pitch one practical improvement for RT workflow or safety.', format: 'judged', category: 'Innovation',
      questionCount: 0, questionLimit: 0, timeLimitSeconds: 0, points: 180,
      entryPrompt: 'Describe the problem, your proposed improvement, and how you would measure success.',
      rubric: [
        { id: 'impact', label: 'Clinical or operational impact', weight: 40 },
        { id: 'feasibility', label: 'Feasibility', weight: 30 },
        { id: 'clarity', label: 'Clarity', weight: 30 },
      ],
      reward: { kind: 'custom', label: 'Project Lead Recognition' },
    }, nowMs),
    challenge({
      id: 'showcase_bowl', title: 'RCA Clinical Bowl', description: 'Live team scoreboard for a rapid clinical competition.', format: 'live_bowl', category: 'Team',
      state: 'live', status: 'live', points: 200, timeLimitSeconds: 0,
      bowlTeams: ['Blue Team', 'Gold Team', 'Teal Team'], liveScores: { 'Blue Team': 90, 'Gold Team': 80, 'Teal Team': 70 },
      reward: { kind: 'custom', label: 'Team Champion Recognition' },
    }, nowMs),
    challenge({
      id: 'showcase_mystery', title: 'Mystery Challenge', description: '', format: 'mission', category: 'Readiness',
      state: 'upcoming', isMystery: true, points: 100, timeLimitSeconds: 0,
      entryPrompt: 'Complete the mystery readiness mission.', reward: { kind: 'recognition_time', label: 'Recognition Time', hours: 2 },
    }, nowMs),
  ];

  return {
    schemaVersion: SCHEMA_VERSION,
    seededAtMs: nowMs,
    season: {
      key: 'showcase-period', label: 'Showcase Period', points: 420, wins: 2, totalRewards: 2,
      achievementIds: ['clinical_champion', 'team_champion'],
      lastReward: { challengeTitle: 'Safety Snapshot', reward: { label: 'Preferred Shift Token' } },
    },
    challenges,
    questions,
    attempts: {},
    leaderboards: {
      showcase_abg_sprint: [
        { rank: 1, employeeId: 'S001', name: 'Sara A.', scorePercent: 100, durationMs: 68000, submittedAtMs: nowMs - 120000, qualified: true },
        { rank: 2, employeeId: 'S002', name: 'Mohammed R.', scorePercent: 100, durationMs: 79000, submittedAtMs: nowMs - 90000, qualified: true },
        { rank: 3, employeeId: 'S003', name: 'Noura K.', scorePercent: 92, durationMs: 72000, submittedAtMs: nowMs - 70000, qualified: true },
      ],
      showcase_ventilator_detective: [
        { rank: 1, employeeId: 'S004', name: 'Fahad M.', scorePercent: 100, durationMs: 84000, submittedAtMs: nowMs - 100000, qualified: true },
        { rank: 2, employeeId: 'S005', name: 'Lama S.', scorePercent: 90, durationMs: 91000, submittedAtMs: nowMs - 80000, qualified: true },
      ],
      showcase_unit_cup: [],
      showcase_innovation: [],
      showcase_bowl: [],
      showcase_mystery: [],
    },
    teamLeaderboards: {
      showcase_unit_cup: [
        { rank: 1, unit: 'critical_care', label: 'Critical Care', submissions: 8, averageScore: 94, bestScore: 100 },
        { rank: 2, unit: 'er', label: 'ER', submissions: 7, averageScore: 91, bestScore: 100 },
        { rank: 3, unit: 'ambulatory', label: 'Ambulatory', submissions: 6, averageScore: 88, bestScore: 100 },
      ],
    },
  };
}

function isState(value: any): value is ShowcaseState {
  return Boolean(value && value.schemaVersion === SCHEMA_VERSION && Array.isArray(value.challenges) && value.questions && value.attempts);
}

async function loadState(): Promise<{ key: string; state: ShowcaseState }> {
  const session = activeSession();
  const key = executiveShowcaseRcaStateKey(session.sessionId);
  const raw = await AsyncStorage.getItem(key).catch(() => null);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (isState(parsed)) return { key, state: parsed };
    } catch {
      // Fall through to a fresh isolated seed.
    }
  }
  const state = createSeedState();
  await AsyncStorage.setItem(key, JSON.stringify(state));
  return { key, state };
}

async function saveState(key: string, state: ShowcaseState) {
  await AsyncStorage.setItem(key, JSON.stringify(state));
}

function findChallenge(state: ShowcaseState, challengeId: string) {
  const challenge = state.challenges.find((item) => item.id === challengeId);
  if (!challenge) throw new Error('This showcase challenge is no longer available.');
  return challenge;
}

function myResult(attempt?: ShowcaseAttempt): RcaMyResult | null {
  if (!attempt) return null;
  return {
    status: attempt.status,
    attemptNo: attempt.attemptNo,
    scorePercent: attempt.scorePercent,
    correctCount: attempt.correctCount,
    totalQuestions: attempt.totalQuestions,
    durationMs: attempt.durationMs,
    qualified: attempt.qualified,
    submittedAtMs: attempt.submittedAtMs,
    rank: attempt.rank,
    reviewStatus: attempt.reviewStatus,
    reviewerNote: attempt.reviewerNote,
  };
}

function publicQuestions(rows: RcaQuestion[]) {
  return rows.map(({ correctOptionIds: _correctOptionIds, explanation: _explanation, ...rest }) => rest);
}

function sameSet(left: string[] = [], right: string[] = []) {
  const a = [...left].sort();
  const b = [...right].sort();
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function rankedLeaderboard(existing: RcaLeaderboardRow[], row: RcaLeaderboardRow, mode: ExcellenceChallenge['scoringMode']) {
  const filtered = existing.filter((item) => item.employeeId !== row.employeeId);
  const rows = [...filtered, row];
  rows.sort((a, b) => {
    if (mode === 'first_correct') return Number(a.submittedAtMs || 0) - Number(b.submittedAtMs || 0);
    const score = Number(b.scorePercent || 0) - Number(a.scorePercent || 0);
    if (score) return score;
    if (mode === 'accuracy') return Number(a.submittedAtMs || 0) - Number(b.submittedAtMs || 0);
    return Number(a.durationMs || 0) - Number(b.durationMs || 0);
  });
  return rows.slice(0, 20).map((item, index) => ({ ...item, rank: index + 1 }));
}

export async function loadShowcaseRcaHub(): Promise<RcaHub> {
  const { state } = await loadState();
  const league: RcaLeaderboardRow[] = [
    { rank: 1, employeeId: 'S010', name: 'Abeer H.', points: 720, wins: 4 },
    { rank: 2, employeeId: 'S011', name: 'Omar N.', points: 680, wins: 3 },
    { rank: 3, employeeId: SHOWCASE_EMPLOYEE_ID, name: SHOWCASE_EMPLOYEE_NAME, points: state.season.points, wins: state.season.wins },
    { rank: 4, employeeId: 'S012', name: 'Reem A.', points: 390, wins: 1 },
  ].sort((a, b) => Number(b.points || 0) - Number(a.points || 0)).map((row, index) => ({ ...row, rank: index + 1 }));
  return { season: state.season, challenges: state.challenges, leaderboard: league };
}

export async function loadShowcaseRcaChallenge(challengeId: string): Promise<RcaChallengeDetail> {
  const { state } = await loadState();
  const challenge = findChallenge(state, challengeId);
  return {
    challenge,
    myResult: myResult(state.attempts[challenge.id]),
    leaderboard: state.leaderboards[challenge.id] || [],
    teamLeaderboard: state.teamLeaderboards[challenge.id] || [],
  };
}

export async function startShowcaseRcaChallenge(challengeId: string): Promise<RcaChallengeStart> {
  const loaded = await loadState();
  const challenge = findChallenge(loaded.state, challengeId);
  if (!['active', 'live'].includes(challenge.state)) throw new Error('This challenge is not open right now.');
  if (!['quiz', 'clinical_case', 'team_quiz'].includes(challenge.format)) return { challenge, mode: challenge.format };
  const questions = loaded.state.questions[challenge.id] || [];
  const previous = loaded.state.attempts[challenge.id];
  if (previous && previous.status === 'started') {
    return {
      challenge,
      attempt: { attemptNo: previous.attemptNo, startedAtMs: previous.startedAtMs, timeLimitSeconds: challenge.timeLimitSeconds },
      questions: publicQuestions(questions),
      mode: challenge.format,
    };
  }
  const attemptNo = Number(previous?.attemptNo || 0) + 1;
  if (attemptNo > challenge.attemptLimit) throw new Error('You have completed the available showcase attempts.');
  const startedAtMs = Date.now();
  loaded.state.attempts[challenge.id] = {
    status: 'started', attemptNo, startedAtMs, submittedAtMs: 0, scorePercent: 0, correctCount: 0,
    totalQuestions: questions.length, durationMs: 0, qualified: false, rank: null,
  };
  challenge.stats = { ...challenge.stats, started: Number(challenge.stats.started || 0) + (previous ? 0 : 1) };
  await saveState(loaded.key, loaded.state);
  return { challenge, attempt: { attemptNo, startedAtMs, timeLimitSeconds: challenge.timeLimitSeconds }, questions: publicQuestions(questions), mode: challenge.format };
}

export async function submitShowcaseRcaAnswers(challengeId: string, answers: Record<string, string[]>): Promise<{
  result: RcaAutomaticResult;
  leaderboard: RcaLeaderboardRow[];
  teamLeaderboard: RcaTeamLeaderboardRow[];
}> {
  const loaded = await loadState();
  const challenge = findChallenge(loaded.state, challengeId);
  const attempt = loaded.state.attempts[challenge.id];
  if (!attempt || attempt.status !== 'started') throw new Error('Start the showcase challenge before submitting.');
  const questions = loaded.state.questions[challenge.id] || [];
  if (!questions.length) throw new Error('Showcase questions are unavailable.');
  const review = questions.map((item) => ({
    questionId: item.id,
    correct: sameSet(answers[item.id] || [], item.correctOptionIds || []),
    explanation: item.explanation,
  }));
  const correctCount = review.filter((item) => item.correct).length;
  const scorePercent = Number(((correctCount / Math.max(1, questions.length)) * 100).toFixed(1));
  const submittedAtMs = Date.now();
  const durationMs = Math.max(0, submittedAtMs - attempt.startedAtMs);
  const qualified = scorePercent >= challenge.qualifyingScore;
  const row: RcaLeaderboardRow = {
    rank: 0, employeeId: SHOWCASE_EMPLOYEE_ID, name: SHOWCASE_EMPLOYEE_NAME, scorePercent, durationMs, submittedAtMs, qualified,
  };
  const leaderboard = rankedLeaderboard(loaded.state.leaderboards[challenge.id] || [], row, challenge.scoringMode);
  const own = leaderboard.find((item) => item.employeeId === SHOWCASE_EMPLOYEE_ID);
  const wasSubmitted = ['submitted', 'scored'].includes(attempt.status);
  loaded.state.attempts[challenge.id] = {
    ...attempt,
    status: 'submitted', submittedAtMs, scorePercent, correctCount, totalQuestions: questions.length, durationMs, qualified, rank: own?.rank || null,
  };
  challenge.stats = { ...challenge.stats, submitted: Number(challenge.stats.submitted || 0) + (wasSubmitted ? 0 : 1) };
  loaded.state.leaderboards[challenge.id] = leaderboard;
  if (qualified && !wasSubmitted) {
    loaded.state.season = {
      ...loaded.state.season,
      points: Number(loaded.state.season.points || 0) + challenge.points,
      totalRewards: Number(loaded.state.season.totalRewards || 0) + 1,
      lastReward: { challengeId: challenge.id, challengeTitle: challenge.title, reward: challenge.reward, awardedAtMs: submittedAtMs },
    };
  }
  await saveState(loaded.key, loaded.state);
  return {
    result: { scorePercent, correctCount, totalQuestions: questions.length, qualified, durationMs, rank: own?.rank || null, review },
    leaderboard,
    teamLeaderboard: loaded.state.teamLeaderboards[challenge.id] || [],
  };
}

export async function submitShowcaseRcaEntry(challengeId: string, entryText: string) {
  const loaded = await loadState();
  const challenge = findChallenge(loaded.state, challengeId);
  if (!['judged', 'mission'].includes(challenge.format)) throw new Error('This showcase challenge does not accept an entry.');
  if (!['active', 'live'].includes(challenge.state)) throw new Error('This challenge is not open right now.');
  const clean = String(entryText || '').trim();
  if (!clean) throw new Error('Write your showcase entry before submitting.');
  const previous = loaded.state.attempts[challenge.id];
  if (previous?.status) throw new Error('This showcase entry has already been submitted.');
  const nowMs = Date.now();
  loaded.state.attempts[challenge.id] = {
    status: 'pending_review', attemptNo: 1, startedAtMs: nowMs, submittedAtMs: nowMs,
    scorePercent: 0, correctCount: 0, totalQuestions: 0, durationMs: 0, qualified: false, rank: null,
    reviewStatus: 'pending', reviewerNote: '', entryText: clean,
  };
  challenge.stats = {
    ...challenge.stats,
    started: Number(challenge.stats.started || 0) + 1,
    submitted: Number(challenge.stats.submitted || 0) + 1,
  };
  await saveState(loaded.key, loaded.state);
  return { status: 'pending_review', submittedAtMs: nowMs };
}
