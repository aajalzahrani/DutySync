export const EXECUTIVE_SHOWCASE_DURATION_MS = 30 * 60 * 1000;
export const EXECUTIVE_SHOWCASE_DURATION_MINUTES = 30;
export const EXECUTIVE_SHOWCASE_ACCESS_EXPERIENCE = 'executive_showcase';

export type ExecutiveShowcaseFeatureKey =
  | 'requests'
  | 'shiftSwap'
  | 'bookings'
  | 'events'
  | 'dashboard'
  | 'education'
  | 'schedule'
  | 'rcaChallenges'
  | 'pulse';

export type ExecutiveShowcaseConfig = {
  features: Record<ExecutiveShowcaseFeatureKey, boolean>;
};

export type ExecutiveShowcaseSessionMode = 'owner_preview' | 'assigned_user';

export type ExecutiveShowcaseSession = {
  schemaVersion: 2;
  sessionId: string;
  accountKey: string;
  mode: ExecutiveShowcaseSessionMode;
  startedAt: number;
  expiresAt: number;
  config: ExecutiveShowcaseConfig;
};

export type ExecutiveShowcaseEmployeeAssignment = {
  enabled: boolean;
  durationMinutes: number;
  features: Record<ExecutiveShowcaseFeatureKey, boolean>;
};

export const DEFAULT_EXECUTIVE_SHOWCASE_CONFIG: ExecutiveShowcaseConfig = {
  features: {
    requests: true,
    shiftSwap: true,
    bookings: true,
    events: true,
    dashboard: true,
    education: true,
    schedule: true,
    rcaChallenges: true,
    pulse: false,
  },
};

export const EXECUTIVE_SHOWCASE_FEATURE_META: Array<{
  key: Exclude<ExecutiveShowcaseFeatureKey, 'pulse'>;
  title: string;
  subtitle: string;
  icon: string;
}> = [
  { key: 'requests', title: 'Requests', subtitle: 'Vacation and Days Off workspace.', icon: 'document-text-outline' },
  { key: 'shiftSwap', title: 'Shift Swap', subtitle: 'Smart matching, inbox, and approval journey.', icon: 'swap-horizontal-outline' },
  { key: 'bookings', title: 'Bookings', subtitle: 'Vacation confirmation workflow.', icon: 'ticket-outline' },
  { key: 'events', title: 'Shift Events', subtitle: 'Operational event creation and review.', icon: 'calendar-number-outline' },
  { key: 'dashboard', title: 'Dashboard', subtitle: 'Operational coverage overview.', icon: 'grid-outline' },
  { key: 'education', title: 'Education', subtitle: 'Activities, sessions, booking, and attendance.', icon: 'school-outline' },
  { key: 'schedule', title: 'Schedule', subtitle: 'Monthly roster and duty calendar.', icon: 'calendar-outline' },
  { key: 'rcaChallenges', title: 'RCA Challenges', subtitle: 'Clinical competitions, league, rewards, and achievements.', icon: 'trophy-outline' },
];

export function normalizeExecutiveShowcaseConfig(input: any): ExecutiveShowcaseConfig {
  const features = input?.features || input || {};
  const defaults = DEFAULT_EXECUTIVE_SHOWCASE_CONFIG.features;
  return {
    features: {
      requests: typeof features.requests === 'boolean' ? features.requests : defaults.requests,
      shiftSwap: typeof features.shiftSwap === 'boolean' ? features.shiftSwap : defaults.shiftSwap,
      bookings: typeof features.bookings === 'boolean' ? features.bookings : defaults.bookings,
      events: typeof features.events === 'boolean' ? features.events : defaults.events,
      dashboard: typeof features.dashboard === 'boolean' ? features.dashboard : defaults.dashboard,
      education: typeof features.education === 'boolean' ? features.education : defaults.education,
      schedule: typeof features.schedule === 'boolean' ? features.schedule : defaults.schedule,
      rcaChallenges: typeof features.rcaChallenges === 'boolean' ? features.rcaChallenges : defaults.rcaChallenges,
      pulse: false,
    },
  };
}

export function executiveShowcaseAssignmentFromConfig(
  enabled: boolean,
  config: ExecutiveShowcaseConfig,
): ExecutiveShowcaseEmployeeAssignment {
  const normalized = normalizeExecutiveShowcaseConfig(config);
  return {
    enabled,
    durationMinutes: EXECUTIVE_SHOWCASE_DURATION_MINUTES,
    features: normalized.features,
  };
}

export function isValidExecutiveShowcaseSession(value: any): value is ExecutiveShowcaseSession {
  return Boolean(
    value
    && value.schemaVersion === 2
    && typeof value.sessionId === 'string'
    && value.sessionId.length > 0
    && typeof value.accountKey === 'string'
    && value.accountKey.length > 0
    && (value.mode === 'owner_preview' || value.mode === 'assigned_user')
    && Number.isFinite(value.startedAt)
    && Number.isFinite(value.expiresAt)
    && value.expiresAt > value.startedAt,
  );
}

export function createExecutiveShowcaseSession(input: {
  accountKey: string;
  mode: ExecutiveShowcaseSessionMode;
  config: ExecutiveShowcaseConfig;
  now?: number;
}): ExecutiveShowcaseSession {
  const startedAt = Number.isFinite(input.now) ? Number(input.now) : Date.now();
  return {
    schemaVersion: 2,
    sessionId: `showcase-${input.mode}-${startedAt}-${Math.random().toString(36).slice(2, 10)}`,
    accountKey: String(input.accountKey || '').trim(),
    mode: input.mode,
    startedAt,
    expiresAt: startedAt + EXECUTIVE_SHOWCASE_DURATION_MS,
    config: normalizeExecutiveShowcaseConfig(input.config),
  };
}
