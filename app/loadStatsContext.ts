import {
  buildLoadStatsDocumentId,
  createLoadStatsSelection,
  isExactLoadStatsSelection,
} from './loadStats/loadStatsIdentity';
import { selectExactLoadStats } from './loadStats/loadStatsSelectors';

export type LoadStatsContext = {
  date: string;
  shift: 'DAY' | 'NIGHT';
  group: string;
};

export function loadStatsContextId(date: string, shift: string, group: string) {
  return buildLoadStatsDocumentId({ dateKey: date, shift, group });
}

export function isExactLoadStatsContext(value: any, expected: LoadStatsContext) {
  return isExactLoadStatsSelection(value, {
    dateKey: expected.date,
    shift: expected.shift,
    group: expected.group,
  });
}

export function getExactLoadStats<T = any>(
  valuesByContext: Record<string, T> | null | undefined,
  expected: LoadStatsContext,
): T | null {
  const selection = createLoadStatsSelection({ dateKey: expected.date, shift: expected.shift, group: expected.group });
  return selectExactLoadStats(valuesByContext, selection);
}
