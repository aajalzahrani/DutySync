const EDUCATIONAL_TIME_ZONE = 'Asia/Riyadh';

export function educationalDateMillis(value: any): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value?.toMillis === 'function') return Number(value.toMillis()) || 0;
  const seconds = Number(value?._seconds ?? value?.seconds);
  if (Number.isFinite(seconds)) return seconds * 1000;
  const parsed = Date.parse(String(value || ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatEducationalValue(
  value: any,
  options: Intl.DateTimeFormatOptions,
): string {
  const milliseconds = educationalDateMillis(value);
  if (!milliseconds) return 'Not available';
  return new Intl.DateTimeFormat('en-US', {
    timeZone: EDUCATIONAL_TIME_ZONE,
    ...options,
  }).format(new Date(milliseconds));
}

export function formatEducationalDateTime(value: any): string {
  return formatEducationalValue(value, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatEducationalDate(value: any): string {
  return formatEducationalValue(value, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatEducationalTime(value: any): string {
  return formatEducationalValue(value, {
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatEducationalTimeRange(startsAt: any, endsAt: any): string {
  const start = formatEducationalTime(startsAt);
  const end = formatEducationalTime(endsAt);
  if (start === 'Not available' || end === 'Not available') return 'Not available';
  return `${start} - ${end}`;
}
