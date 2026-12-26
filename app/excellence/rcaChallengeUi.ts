import type { ExcellenceCategory, RcaChallengeFormat, RcaScoringMode } from './excellenceTypes';

export const FORMAT_META: Record<RcaChallengeFormat, { label: string; short: string; icon: string; category: ExcellenceCategory; description: string }> = {
  quiz: { label: 'QuickFire Quiz', short: 'Quiz', icon: 'flash-outline', category: 'General', description: 'Fast, focused questions with automatic scoring.' },
  clinical_case: { label: 'Clinical Case', short: 'Case', icon: 'pulse-outline', category: 'Clinical', description: 'Step through a clinical scenario and make the right calls.' },
  team_quiz: { label: 'Unit Cup', short: 'Team', icon: 'people-outline', category: 'Team', description: 'Individual answers combine into a unit average.' },
  judged: { label: 'Showcase', short: 'Judged', icon: 'sparkles-outline', category: 'Innovation', description: 'Entries are scored against a clear review rubric.' },
  mission: { label: 'Mission', short: 'Mission', icon: 'flag-outline', category: 'Safety', description: 'Complete a real-world mission and submit your result.' },
  live_bowl: { label: 'Clinical Bowl', short: 'Live', icon: 'trophy-outline', category: 'Clinical', description: 'Live team-versus-team scoring for rounds and finals.' },
};

export const SCORING_META: Record<RcaScoringMode, { label: string; description: string }> = {
  accuracy: { label: 'Accuracy first', description: 'Highest score wins. Time does not change the order.' },
  accuracy_speed: { label: 'Accuracy + time', description: 'Score comes first; time breaks a tie.' },
  first_correct: { label: 'First to qualify', description: 'Reach the target score, then earliest finish wins.' },
};

export function formatDuration(ms: number) {
  const total = Math.max(0, Math.round(Number(ms || 0) / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function formatDateTime(ms: number) {
  if (!ms) return '—';
  return new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export function challengeStateCopy(state: string) {
  if (state === 'upcoming') return 'Coming up';
  if (state === 'active' || state === 'live') return 'Open now';
  if (state === 'completed') return 'Completed';
  if (state === 'ended' || state === 'closed') return 'Closed';
  if (state === 'draft') return 'Draft';
  return state || 'Challenge';
}
