import { doc, onSnapshot } from 'firebase/firestore';

import { db } from './firebaseConfig';
import { normalizeRosterEmployeeId } from './rosterIdentity';

export type ScheduleChangeSignal = Readonly<{
  type: string;
  swapId: string;
  affectedDates: readonly string[];
  affectedEmployeeIds: readonly string[];
  orienteeReviewCount: number;
  updatedAtIso: string;
  revision: string;
}>;

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(value.map((item) => String(item || '').trim()).filter(Boolean)));
}

function signalRevision(raw: any) {
  const millis = Number(raw?.updatedAt?.toMillis?.() || 0)
    || (Number(raw?.updatedAt?.seconds || 0) * 1000);
  const fallback = String(raw?.updatedAtIso || '').trim();
  return `${String(raw?.swapId || '').trim()}:${millis || fallback || 'unknown'}`;
}

export function normalizeScheduleChangeSignal(raw: any): ScheduleChangeSignal {
  return Object.freeze({
    type: String(raw?.type || '').trim().toLowerCase(),
    swapId: String(raw?.swapId || '').trim(),
    affectedDates: Object.freeze(stringList(raw?.affectedDates)),
    affectedEmployeeIds: Object.freeze(stringList(raw?.affectedEmployeeIds).map(normalizeRosterEmployeeId).filter(Boolean)),
    orienteeReviewCount: Math.max(0, Number(raw?.orienteeReviewCount || 0)),
    updatedAtIso: String(raw?.updatedAtIso || '').trim(),
    revision: signalRevision(raw),
  });
}

export function scheduleChangeAffectsDates(signal: ScheduleChangeSignal, dates: readonly string[]) {
  const expected = new Set(dates.map((date) => String(date || '').trim()).filter(Boolean));
  return signal.affectedDates.some((date) => expected.has(date));
}

export function scheduleChangeAffectsEmployee(
  signal: ScheduleChangeSignal,
  employeeId: unknown,
  options: Readonly<{ date?: string; includeOrienteeReviewFallback?: boolean }> = {},
) {
  const normalizedEmployeeId = normalizeRosterEmployeeId(employeeId);
  if (!normalizedEmployeeId) return false;
  if (signal.affectedEmployeeIds.includes(normalizedEmployeeId)) return true;
  if (!options.includeOrienteeReviewFallback || signal.orienteeReviewCount <= 0) return false;
  const date = String(options.date || '').trim();
  return !date || signal.affectedDates.includes(date);
}

export function subscribeToScheduleChanges(
  onChange: (signal: ScheduleChangeSignal) => void,
  onError?: (error: unknown) => void,
) {
  let lastRevision = '';
  return onSnapshot(
    doc(db, 'systemSignals', 'scheduleChanges'),
    (snapshot) => {
      if (!snapshot.exists()) return;
      const signal = normalizeScheduleChangeSignal(snapshot.data());
      if (!signal.revision || signal.revision === lastRevision) return;
      lastRevision = signal.revision;
      onChange(signal);
    },
    (error) => onError?.(error),
  );
}
