export type AlertToneKey = 'coral' | 'sage' | 'purple' | 'blue' | 'red' | 'navy';

export type AlertIconName =
  | 'ticket-outline'
  | 'swap-horizontal-outline'
  | 'calendar-number-outline'
  | 'stats-chart-outline'
  | 'school-outline'
  | 'time-outline'
  | 'person-add-outline'
  | 'shield-checkmark-outline'
  | 'megaphone-outline'
  | 'people-outline'
  | 'document-text-outline'
  | 'checkmark-circle-outline'
  | 'close-circle-outline'
  | 'notifications-outline';

export type AlertActionIconName =
  | 'arrow-forward-outline'
  | 'document-text-outline'
  | 'ticket-outline'
  | 'swap-horizontal-outline'
  | 'calendar-outline'
  | 'school-outline'
  | 'time-outline'
  | 'stats-chart-outline'
  | 'person-outline'
  | 'shield-checkmark-outline';

type AlertPresentationInput = {
  type?: string;
  canonicalType?: string;
  title?: string;
  message?: string;
  status?: string;
  personnelNotificationKind?: string;
};

export type AlertPresentation = {
  category: string;
  tone: AlertToneKey;
  icon: AlertIconName;
  title: string;
  message: string;
  actionLabel: string;
  actionIcon: AlertActionIconName;
  actionable: boolean;
};

function clean(value: unknown) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function normalizedType(value: unknown) {
  return clean(value).toLowerCase().replace(/[\s-]+/g, '_');
}

function humanMessage(value: unknown) {
  const message = clean(value).replace(/\s*---+\s*/g, ' → ');
  if (!message) return 'Open DutySync for the latest details.';

  const knownCopy: Record<string, string> = {
    'This Educational Activity was cancelled.': 'This educational activity has been cancelled.',
    'This Educational Activity Session was cancelled.': 'This educational activity session has been cancelled.',
  };

  return knownCopy[message] || message;
}

function basePresentation(type: string, status: string, personnelNotificationKind = ''): Pick<AlertPresentation, 'category' | 'tone' | 'icon'> {
  if (type === 'booking') return { category: 'Bookings', tone: 'sage', icon: 'ticket-outline' };
  if (type === 'swap') return { category: 'Shift Swap', tone: 'purple', icon: 'swap-horizontal-outline' };
  if (type === 'event') return { category: 'Schedule & Events', tone: 'coral', icon: 'calendar-number-outline' };
  if (type === 'load_stats_reminder') return { category: 'Load Stats', tone: 'blue', icon: 'stats-chart-outline' };
  if (type === 'manpower_needed') return { category: 'Manpower Needed', tone: 'coral', icon: 'people-outline' };
  if (['educational_activity', 'educational_session_reminder', 'attendance'].includes(type)) {
    return { category: 'Learning', tone: 'purple', icon: 'school-outline' };
  }
  if (type === 'time_balance') return { category: 'Time Balance', tone: 'sage', icon: 'time-outline' };
  if (type === 'access_request') return { category: 'Access', tone: 'blue', icon: 'person-add-outline' };
  if (type === 'management') return { category: 'Management', tone: 'blue', icon: 'shield-checkmark-outline' };
  if (type === 'daily_clinical_progress') return { category: 'Daily Statistics & Evaluation', tone: 'purple', icon: 'school-outline' };
  if (type === 'personnel') {
    if (personnelNotificationKind === 'booking_approved') return { category: 'Personnel', tone: 'sage', icon: 'ticket-outline' };
    if (['booking_rejected', 'certificate_rejected'].includes(personnelNotificationKind)) return { category: 'Personnel', tone: 'red', icon: 'close-circle-outline' };
    if (personnelNotificationKind === 'certificate_returned') return { category: 'Personnel', tone: 'coral', icon: 'document-text-outline' };
    return { category: 'Personnel', tone: 'blue', icon: 'document-text-outline' };
  }
  if (type === 'broadcast') return { category: 'Announcement', tone: 'coral', icon: 'megaphone-outline' };
  if (['trainer_updated', 'orientee_matching', 'orientee_matching_review'].includes(type)) {
    return { category: 'Training', tone: 'blue', icon: 'people-outline' };
  }
  if (type === 'approval' || status === 'approved') {
    return { category: 'Requests', tone: 'sage', icon: 'checkmark-circle-outline' };
  }
  if (type === 'rejection' || status.includes('reject') || status.includes('declin')) {
    return { category: 'Requests', tone: 'red', icon: 'close-circle-outline' };
  }
  if (['request', 'day_off_request', 'leave_request', 'annual_leave'].includes(type)) {
    return { category: 'Requests', tone: 'coral', icon: 'document-text-outline' };
  }
  return { category: 'Update', tone: 'navy', icon: 'notifications-outline' };
}

export function alertActionForRoute(route: unknown, typeValue: unknown) {
  const routeName = clean(route);
  const type = normalizedType(typeValue);

  if (routeName === 'AccessRequests') return { label: 'Review Access', icon: 'shield-checkmark-outline' as const };
  if (routeName === 'Bookings') return { label: 'View Booking', icon: 'ticket-outline' as const };
  if (routeName === 'SwapApprovals') return { label: 'Review Swap', icon: 'swap-horizontal-outline' as const };
  if (routeName === 'SwapInbox') return { label: 'View Swap', icon: 'swap-horizontal-outline' as const };
  if (routeName === 'Events') return { label: 'View Event', icon: 'calendar-outline' as const };
  if (routeName === 'EducationalActivityDetails') {
    return {
      label: type === 'attendance' ? 'Review Activity' : 'View Activity',
      icon: 'school-outline' as const,
    };
  }
  if (routeName === 'TimeBalance') return { label: 'Open Time Balance', icon: 'time-outline' as const };
  if (routeName === 'LoadStats') return { label: 'Open Load Stats', icon: 'stats-chart-outline' as const };
  if (routeName === 'EmployeeManagement') return { label: 'Open Employee', icon: 'person-outline' as const };
  if (routeName === 'PreceptorChangeRequest') return { label: 'View Preceptor Request', icon: 'school-outline' as const };
  if (routeName === 'DailyClinicalProgress') return { label: 'Open Progress', icon: 'school-outline' as const };
  if (routeName === 'MyEvaluationDetails') return { label: 'Review Progress', icon: 'school-outline' as const };
  if (routeName === 'EducatorHub') return { label: 'Open Statistics & Evaluation', icon: 'school-outline' as const };
  if (routeName === 'PersonnelFile') return { label: 'Open Personnel File', icon: 'document-text-outline' as const };
  if (routeName === 'StaffPersonnelFileLookupScreen') return { label: 'Open Control Center', icon: 'shield-checkmark-outline' as const };
  if (routeName === 'MainTabs') return { label: 'View Request', icon: 'arrow-forward-outline' as const };

  // Alerts is intentionally non-actionable. This is especially important for
  // broadcasts and informational training updates: never invent a destination.
  return { label: '', icon: 'arrow-forward-outline' as const };
}

export function buildAlertPresentation(
  item: AlertPresentationInput,
  resolvedRoute: unknown,
): AlertPresentation {
  const type = normalizedType(item.canonicalType || item.type);
  const status = clean(item.status).toLowerCase();
  const personnelNotificationKind = normalizedType(item.personnelNotificationKind);
  const message = humanMessage(item.message);
  const base = basePresentation(type, status, personnelNotificationKind);
  const cancellation = /\b(cancelled|canceled)\b/i.test(`${item.title || ''} ${message}`);
  const visual = cancellation
    ? { ...base, tone: 'red' as const, icon: 'close-circle-outline' as const }
    : base;
  const action = alertActionForRoute(resolvedRoute, type);

  return {
    ...visual,
    title: clean(item.title) || 'DutySync update',
    message,
    actionLabel: action.label,
    actionIcon: action.icon,
    actionable: Boolean(action.label),
  };
}

export function summarizeAlertCategories(items: AlertPresentationInput[]) {
  const counts = new Map<string, number>();
  items.forEach((item) => {
    const type = normalizedType(item.canonicalType || item.type);
    const status = clean(item.status).toLowerCase();
    const personnelNotificationKind = normalizedType(item.personnelNotificationKind);
    const category = basePresentation(type, status, personnelNotificationKind).category;
    counts.set(category, (counts.get(category) || 0) + 1);
  });

  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([category, count]) => `${count} ${category}`)
    .join(' · ');
}
