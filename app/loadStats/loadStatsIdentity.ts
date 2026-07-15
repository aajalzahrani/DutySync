import type { LoadStatsSelection, LoadStatsShift } from './loadStatsTypes';

export type LoadStatsSelectionInput = Readonly<{
  dateKey: unknown;
  shift: unknown;
  group: unknown;
}>;

export type LoadStatsRequestToken = Readonly<{
  id: number;
  key: string;
  selection: LoadStatsSelection;
}>;

function isLeapYear(year: number) {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

function isValidDateKey(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const monthDays = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return month >= 1 && month <= 12 && day >= 1 && day <= monthDays[month - 1];
}

function normalizeShift(value: unknown): LoadStatsShift {
  const shift = String(value || '').trim().toUpperCase();
  if (shift === 'DAY' || shift === 'NIGHT' || shift === 'CLINIC') return shift;
  throw new Error(`Invalid Load Stats shift: ${shift || '(empty)'}`);
}

export function createLoadStatsSelection(input: LoadStatsSelectionInput): LoadStatsSelection {
  const dateKey = String(input.dateKey || '').trim();
  const group = String(input.group || '').trim().toLowerCase();
  if (!isValidDateKey(dateKey)) throw new Error(`Invalid Load Stats date: ${dateKey || '(empty)'}`);
  if (!group) throw new Error('Load Stats group is required.');
  return Object.freeze({ dateKey, shift: normalizeShift(input.shift), group });
}

export function buildLoadStatsDocumentId(selectionInput: LoadStatsSelectionInput | LoadStatsSelection) {
  const selection = createLoadStatsSelection(selectionInput);
  return `${selection.dateKey}_${selection.shift}_${selection.group.toUpperCase()}`;
}

export function isExactLoadStatsSelection(value: unknown, expectedInput: LoadStatsSelectionInput | LoadStatsSelection) {
  if (!value || typeof value !== 'object') return false;
  const expected = createLoadStatsSelection(expectedInput);
  const candidate = value as Record<string, unknown>;
  return String(candidate.date || '').trim() === expected.dateKey
    && String(candidate.shift || '').trim().toUpperCase() === expected.shift
    && String(candidate.group || '').trim().toLowerCase() === expected.group;
}

export function isSameLoadStatsSelection(
  leftInput: LoadStatsSelectionInput | LoadStatsSelection,
  rightInput: LoadStatsSelectionInput | LoadStatsSelection,
) {
  const left = createLoadStatsSelection(leftInput);
  const right = createLoadStatsSelection(rightInput);
  return left.dateKey === right.dateKey && left.shift === right.shift && left.group === right.group;
}

export function createLoadStatsRequestTracker() {
  let current: LoadStatsRequestToken | null = null;
  let sequence = 0;
  return {
    start(selectionInput: LoadStatsSelectionInput | LoadStatsSelection) {
      const selection = createLoadStatsSelection(selectionInput);
      current = Object.freeze({
        id: ++sequence,
        key: buildLoadStatsDocumentId(selection),
        selection,
      });
      return current;
    },
    isCurrent(candidate: LoadStatsRequestToken) {
      return current?.id === candidate.id
        && current.key === candidate.key
        && isSameLoadStatsSelection(current.selection, candidate.selection);
    },
    clear() {
      current = null;
    },
  };
}
