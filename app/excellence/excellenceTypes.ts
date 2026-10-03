export type ExcellenceCategory = 'Clinical' | 'Readiness' | 'Safety' | 'Education' | 'Innovation' | 'Team' | 'General';
export type ExcellenceAudience = 'All RTs' | 'Critical Care' | 'General Care' | 'ER' | 'Ambulatory';
export type ExcellenceRewardKey = 'recognition_time' | 'preferred_area' | 'no_float' | 'preferred_shift' | 'custom';
export type ExcellenceChallengeStatus = 'draft' | 'published' | 'live' | 'closed' | 'completed' | 'archived';

export type RcaChallengeFormat = 'quiz' | 'clinical_case' | 'team_quiz' | 'judged' | 'mission' | 'live_bowl';
export type RcaQuestionType = 'single' | 'multiple' | 'boolean';
export type RcaScoringMode = 'accuracy' | 'accuracy_speed' | 'first_correct';
export type RcaWinnerRule = 'top' | 'qualified';

export type RcaAudience =
  | { kind: 'all' }
  | { kind: 'unit'; unit: 'critical_care' | 'general_care' | 'er' | 'ambulatory' }
  | { kind: 'specific'; employeeIds: string[] };

export type RcaReward = {
  kind: string;
  label: string;
  hours?: number;
};

export type RcaQuestionOption = {
  id: string;
  text: string;
};

export type RcaQuestion = {
  id: string;
  type: RcaQuestionType;
  prompt: string;
  options: RcaQuestionOption[];
  correctOptionIds?: string[];
  correctBoolean?: boolean;
  explanation?: string;
  points: number;
};

export type RcaRubricCriterion = {
  id: string;
  label: string;
  weight: number;
};

export type ExcellenceChallenge = {
  id: string;
  title: string;
  description: string;
  format: RcaChallengeFormat;
  category: ExcellenceCategory;
  audience: RcaAudience;
  audienceLabel: string;
  winnerRule: RcaWinnerRule;
  winnerCount: number;
  qualifyingScore: number;
  scoringMode: RcaScoringMode;
  attemptLimit: number;
  timeLimitSeconds: number;
  questionCount: number;
  questionLimit: number;
  points: number;
  status: ExcellenceChallengeStatus;
  state: 'draft' | 'upcoming' | 'active' | 'live' | 'ended' | 'closed' | 'completed' | 'archived' | string;
  startsAtMs: number;
  endsAtMs: number;
  isMystery: boolean;
  seasonKey: string;
  seasonLabel: string;
  reward: RcaReward;
  stats: { started: number; submitted: number; reviewed: number };
  winners: Array<Record<string, any>>;
  winnerPublished: boolean;
  entryPrompt: string;
  rubric: RcaRubricCriterion[];
  bowlTeams: string[];
  liveScores: Record<string, number>;
};

export type RcaLeaderboardRow = {
  rank: number;
  employeeId?: string;
  name?: string;
  points?: number;
  wins?: number;
  scorePercent?: number;
  durationMs?: number;
  submittedAtMs?: number;
  qualified?: boolean;
  unit?: string;
  unitLabel?: string;
  team?: string;
  score?: number;
};

export type RcaTeamLeaderboardRow = {
  rank: number;
  unit: string;
  label: string;
  submissions: number;
  averageScore: number;
  bestScore: number;
};

export type RcaMyResult = {
  status: string;
  attemptNo: number;
  scorePercent: number;
  correctCount: number;
  totalQuestions: number;
  durationMs: number;
  qualified: boolean;
  submittedAtMs: number;
  rank: number | null;
  reviewStatus?: string;
  reviewerNote?: string;
};

export type RcaSeasonSummary = {
  key: string;
  label: string;
  points: number;
  wins: number;
  totalRewards: number;
  achievementIds: string[];
  lastReward?: any;
};

export type RcaHub = {
  season: RcaSeasonSummary;
  challenges: ExcellenceChallenge[];
  leaderboard: RcaLeaderboardRow[];
};

export type RcaChallengeDetail = {
  challenge: ExcellenceChallenge;
  myResult: RcaMyResult | null;
  leaderboard: RcaLeaderboardRow[];
  teamLeaderboard: RcaTeamLeaderboardRow[];
};

export type RcaChallengeStart = {
  challenge: ExcellenceChallenge;
  attempt?: { attemptNo: number; startedAtMs: number; timeLimitSeconds: number };
  questions?: Array<Omit<RcaQuestion, 'correctOptionIds' | 'explanation'>>;
  mode?: RcaChallengeFormat;
};

export type RcaAutomaticResult = {
  scorePercent: number;
  correctCount: number;
  totalQuestions: number;
  qualified: boolean;
  durationMs: number;
  rank: number | null;
  review: Array<{ questionId: string; correct: boolean; explanation?: string }>;
};

export type RcaManagementResult = {
  id: string;
  rank: number;
  employeeId: string;
  name: string;
  unit: string;
  status: string;
  reviewStatus: string;
  entryText: string;
  scorePercent: number;
  durationMs: number;
  submittedAtMs: number;
  qualified: boolean;
  reviewerNote: string;
  rubricScores: Record<string, number>;
};

export type RcaManagementDetail = {
  challenge: ExcellenceChallenge;
  builder: { questions: RcaQuestion[] };
  results: RcaManagementResult[];
  pendingReview: number;
  questionAnalytics: Array<{ questionId: string; responses: number; correct: number; percentCorrect: number }>;
  leaderboard: RcaLeaderboardRow[];
  teamLeaderboard: RcaTeamLeaderboardRow[];
};

export type RcaChallengeDraft = {
  id?: string;
  title: string;
  description: string;
  format: RcaChallengeFormat;
  category: ExcellenceCategory;
  audience: RcaAudience;
  winnerRule: RcaWinnerRule;
  winnerCount: number;
  qualifyingScore: number;
  scoringMode: RcaScoringMode;
  attemptLimit: number;
  timeLimitSeconds: number;
  questionLimit: number;
  points: number;
  startAtMs: number;
  endAtMs: number;
  isMystery: boolean;
  seasonKey: string;
  seasonLabel: string;
  reward: RcaReward;
  entryPrompt: string;
  rubric: RcaRubricCriterion[];
  bowlTeams: string[];
  questions: RcaQuestion[];
};

export type ExcellenceAchievement = {
  id: string;
  title: string;
  subtitle: string;
  icon: string;
  tone: 'coral' | 'blue' | 'sage' | 'lavender' | 'amber';
  unlocked: boolean;
};
