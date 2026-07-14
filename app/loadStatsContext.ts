export type LoadStatsContext = {
  date: string;
  shift: 'DAY' | 'NIGHT';
  group: string;
};

export function loadStatsContextId(date: string, shift: string, group: string) {
  return `${String(date || '').trim()}_${String(shift || '').trim().toUpperCase()}_${String(group || '').trim().toUpperCase()}`;
}

export function isExactLoadStatsContext(value: any, expected: LoadStatsContext) {
  return String(value?.date || '').trim() === expected.date
    && String(value?.shift || '').trim().toUpperCase() === expected.shift
    && String(value?.group || '').trim().toLowerCase() === expected.group.toLowerCase();
}

export function getExactLoadStats<T = any>(
  valuesByContext: Record<string, T> | null | undefined,
  expected: LoadStatsContext,
): T | null {
  const value = valuesByContext?.[loadStatsContextId(expected.date, expected.shift, expected.group)] || null;
  return value && isExactLoadStatsContext(value, expected) ? value : null;
}
