const LOAD_STATS_RUN_TIMES: Record<string, string> = Object.freeze({
  '0400': '04:00:00',
  '0645': '06:45:00',
  '1600': '16:00:00',
  '1845': '18:45:00',
});

type NotificationDisplayTimeInput = Readonly<{
  type?: unknown;
  createdAt?: any;
  loadStatsDate?: unknown;
  loadStatsReminderRun?: unknown;
}>;

function finiteDate(value: unknown) {
  const date = value instanceof Date ? value : new Date(value as any);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function resolveNotificationDisplayDate(item: NotificationDisplayTimeInput) {
  const value = item?.createdAt;

  try {
    if (value?.toDate && typeof value.toDate === 'function') {
      const date = value.toDate();
      if (date instanceof Date && !Number.isNaN(date.getTime())) return date;
    }
  } catch {
    // Continue through the tolerant fallbacks below.
  }

  if (typeof value?.seconds === 'number') {
    const nanos = typeof value?.nanoseconds === 'number' ? value.nanoseconds : 0;
    const date = new Date((value.seconds * 1000) + Math.floor(nanos / 1_000_000));
    if (!Number.isNaN(date.getTime())) return date;
  }

  if (typeof value?._seconds === 'number') {
    const nanos = typeof value?._nanoseconds === 'number' ? value._nanoseconds : 0;
    const date = new Date((value._seconds * 1000) + Math.floor(nanos / 1_000_000));
    if (!Number.isNaN(date.getTime())) return date;
  }

  if (typeof value === 'string' || typeof value === 'number' || value instanceof Date) {
    const direct = finiteDate(value);
    if (direct) return direct;
  }

  if (String(item?.type || '').trim().toLowerCase() === 'load_stats_reminder') {
    const dateKey = String(item?.loadStatsDate || '').trim();
    const runKey = String(item?.loadStatsReminderRun || '').trim();
    const runTime = LOAD_STATS_RUN_TIMES[runKey];
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateKey) && runTime) {
      const fallback = finiteDate(`${dateKey}T${runTime}+03:00`);
      if (fallback) return fallback;
    }
  }

  return null;
}

export function notificationDisplayTimestampMs(item: NotificationDisplayTimeInput) {
  return resolveNotificationDisplayDate(item)?.getTime() || 0;
}
