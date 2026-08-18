import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { doc, getDoc, onSnapshot } from 'firebase/firestore';

import { db } from './firebaseConfig';
import { RosterType, normalizeEmployeeId } from './useRoster';
import { getDemoEmployees, isDemoUser } from './demoData';

export type SwapCandidate = {
  employeeId: string;
  employeeIdNormalized?: string;
  employeeName: string;
  fullName?: string;
  rosterType?: RosterType;
  sourceRosterType?: RosterType;
  area?: string;
  shiftCode?: string;
  shiftLabel?: string;
  date?: string;
  shift?: 'day' | 'night';
  prevWork?: boolean;
  nextWork?: boolean;
  workRunLength?: number;
  workRunPosition?: number;
  isMiddleOfWorkRun?: boolean;
  hasSupervisorShift?: boolean;
  receiverDateIsWorking?: boolean;
  createsSingleWorkDay?: boolean;
};

const ROSTER_TYPES: RosterType[] = ['cc', 'gc', 'ambulatory', 'admin'];
const CACHE_PREFIX = 'dutysync:swap-suggestions:v5';
const VALIDATION_RADIUS_DAYS = 6;
const SUPERVISOR_SHIFT_CODES = new Set(['NS', 'PN', 'AN', 'GNS', 'DS', 'AD', 'PD', 'GDS']);

type SwapDailyContext = {
  employeeIdNormalized: string;
  isWorking: boolean;
  shift?: 'day' | 'night' | null;
  shiftCode?: string;
  hasSupervisorShift?: boolean;
};

type EmployeeContextMap = Map<string, Map<string, SwapDailyContext>>;

function normalizedShiftOptions(value: any): ('day' | 'night')[] {
  const text = String(value || '').toLowerCase();
  if (text.includes('any') || text.includes('all') || text.includes('both')) return ['day', 'night'];
  return text.includes('night') ? ['night'] : ['day'];
}

function cacheKey(date: string, shiftKey: string, receiverDate: string, employeeId: string) {
  return `${CACHE_PREFIX}:${employeeId || 'unknown'}:${date}:${shiftKey}:${receiverDate || 'no-receiver-date'}`;
}

function normalizeCandidate(raw: any): SwapCandidate {
  return {
    employeeId: String(raw?.employeeId || ''),
    employeeIdNormalized: String(raw?.employeeIdNormalized || ''),
    employeeName: String(raw?.employeeName || raw?.fullName || ''),
    fullName: String(raw?.fullName || raw?.employeeName || ''),
    rosterType: raw?.rosterType,
    sourceRosterType: raw?.sourceRosterType,
    area: String(raw?.area || raw?.rosterType || ''),
    shiftCode: String(raw?.shiftCode || ''),
    shiftLabel: String(raw?.shiftLabel || ''),
    date: String(raw?.date || ''),
    shift: raw?.shift === 'night' ? 'night' : 'day',
    prevWork: Boolean(raw?.prevWork),
    nextWork: Boolean(raw?.nextWork),
    workRunLength: Number(raw?.workRunLength || 0),
    workRunPosition: Number(raw?.workRunPosition || 0),
    isMiddleOfWorkRun: Boolean(raw?.isMiddleOfWorkRun),
    hasSupervisorShift: Boolean(raw?.hasSupervisorShift),
    receiverDateIsWorking: Boolean(raw?.receiverDateIsWorking),
    createsSingleWorkDay: Boolean(raw?.createsSingleWorkDay),
  };
}

function normalizeShiftCode(value: any) {
  return String(value || '').replace(/\s+/g, '').trim().toUpperCase();
}

function isSupervisorShiftCode(value: any) {
  return SUPERVISOR_SHIFT_CODES.has(normalizeShiftCode(value));
}

function startsWithLetterCode(value: any) {
  return /^[A-Z]/.test(normalizeShiftCode(value));
}

function normalizeContextEmployee(raw: any) {
  return {
    employeeIdNormalized: String(raw?.employeeIdNormalized || raw?.employeeId || ''),
    isWorking: Boolean(raw?.isWorking),
    shift: raw?.shift === 'night' || raw?.shift === 'day' ? raw.shift : null,
    shiftCode: normalizeShiftCode(raw?.shiftCode),
    prevWork: Boolean(raw?.prevWork),
    nextWork: Boolean(raw?.nextWork),
    hasSupervisorShift: Boolean(raw?.hasSupervisorShift),
  };
}

function parseIsoDate(date: string) {
  return new Date(`${date}T00:00:00`);
}

function addDaysIso(date: string, days: number) {
  const value = parseIsoDate(date);
  value.setDate(value.getDate() + days);
  const y = value.getFullYear();
  const m = String(value.getMonth() + 1).padStart(2, '0');
  const d = String(value.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function validationDates(dates: string[]) {
  const set = new Set<string>();
  dates.filter(Boolean).forEach((date) => {
    for (let offset = -VALIDATION_RADIUS_DAYS; offset <= VALIDATION_RADIUS_DAYS; offset += 1) {
      set.add(addDaysIso(date, offset));
    }
  });
  return Array.from(set).sort();
}

function setEmployeeContext(context: EmployeeContextMap, date: string, raw: any) {
  const normalized = normalizeEmployeeId(raw.employeeIdNormalized);
  if (!normalized) return;

  if (!context.has(normalized)) context.set(normalized, new Map());
  const employeeMap = context.get(normalized)!;
  const existing = employeeMap.get(date);

  employeeMap.set(date, {
    employeeIdNormalized: normalized,
    isWorking: Boolean(existing?.isWorking || raw.isWorking),
    shift: raw.isWorking ? raw.shift : existing?.shift || null,
    shiftCode: raw.isWorking ? normalizeShiftCode(raw.shiftCode) : existing?.shiftCode || '',
    hasSupervisorShift: Boolean(existing?.hasSupervisorShift || raw.hasSupervisorShift),
  });
}

function isWorkingOn(employeeMap: Map<string, SwapDailyContext> | undefined, date: string, fallback = false) {
  if (!employeeMap || !date) return fallback;
  const row = employeeMap.get(date);
  return row ? row.isWorking : fallback;
}

function employeeHasSupervisorShift(employeeMap: Map<string, SwapDailyContext> | undefined, candidate?: SwapCandidate) {
  if (candidate?.hasSupervisorShift) return true;
  if (!employeeMap) return false;
  return Array.from(employeeMap.values()).some((row) => row.hasSupervisorShift || isSupervisorShiftCode(row.shiftCode));
}

function simulatedFlag(employeeMap: Map<string, SwapDailyContext> | undefined, date: string, onDate: string, offDate: string) {
  if (date === onDate) return true;
  if (date === offDate) return false;
  return isWorkingOn(employeeMap, date, false);
}

function runLengthAt(flags: { date: string; isWorking: boolean }[], date: string) {
  const index = flags.findIndex((row) => row.date === date);
  if (index < 0) return { isWorking: false, length: 0 };

  const target = flags[index].isWorking;
  let start = index;
  let end = index;
  while (start > 0 && flags[start - 1].isWorking === target) start -= 1;
  while (end < flags.length - 1 && flags[end + 1].isWorking === target) end += 1;

  return { isWorking: target, length: end - start + 1 };
}

function validRun(run: { isWorking: boolean; length: number }) {
  if (!run.length) return false;
  if (run.isWorking) return run.length >= 2 && run.length <= 4;
  return run.length >= 2 && run.length <= 5;
}

function employeePassesSwapRules(
  employeeMap: Map<string, SwapDailyContext> | undefined,
  dates: string[],
  onDate: string,
  offDate: string
) {
  if (!employeeMap || !onDate || !offDate) return false;

  const flags = dates
    .filter((date) => employeeMap.has(date) || date === onDate || date === offDate)
    .map((date) => ({ date, isWorking: simulatedFlag(employeeMap, date, onDate, offDate) }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const touchedDates = Array.from(new Set([
    onDate,
    offDate,
    addDaysIso(onDate, -1),
    addDaysIso(onDate, 1),
    addDaysIso(offDate, -1),
    addDaysIso(offDate, 1),
  ]));

  return touchedDates.every((date) => {
    if (!flags.some((row) => row.date === date)) return true;
    return validRun(runLengthAt(flags, date));
  });
}

function isValidSwapCandidate(
  candidate: SwapCandidate,
  requesterId: string,
  requesterDate: string,
  candidateDate: string,
  dates: string[],
  context: EmployeeContextMap
) {
  if (!requesterDate || !candidateDate) return false;

  const candidateId = normalizeEmployeeId(candidate.employeeIdNormalized || candidate.employeeId);
  if (!candidateId || candidateId === requesterId) return false;

  const requesterMap = context.get(requesterId);
  const candidateMap = context.get(candidateId);
  const requesterDay = requesterMap?.get(requesterDate);
  const candidateDay = candidateMap?.get(candidateDate);
  const requesterCode = requesterDay?.shiftCode || '';
  const candidateCode = candidate.shiftCode || candidateDay?.shiftCode || '';
  const requesterShift = requesterDay?.shift || null;
  const candidateShift = candidate.shift || candidateDay?.shift || null;

  if (!isWorkingOn(requesterMap, requesterDate)) return false;
  if (!requesterShift || !candidateShift || requesterShift !== candidateShift) return false;
  if (!startsWithLetterCode(requesterCode)) return false;
  if (!startsWithLetterCode(candidateCode)) return false;
  if (isWorkingOn(requesterMap, candidateDate)) return false;
  if (!isWorkingOn(candidateMap, candidateDate, true)) return false;
  if (isWorkingOn(candidateMap, requesterDate)) return false;
  if (isSupervisorShiftCode(requesterDay?.shiftCode) && !employeeHasSupervisorShift(candidateMap, candidate)) return false;
  if (isSupervisorShiftCode(candidate.shiftCode || candidateDay?.shiftCode) && !employeeHasSupervisorShift(requesterMap)) return false;

  return (
    employeePassesSwapRules(requesterMap, dates, candidateDate, requesterDate) &&
    employeePassesSwapRules(candidateMap, dates, requesterDate, candidateDate)
  );
}

export function useSwapSuggestions(date: string, shiftType: string, employeeId: string, receiverDate = '') {
  const demo = isDemoUser(employeeId);
  const shiftOptions = useMemo(() => normalizedShiftOptions(shiftType), [shiftType]);
  const shiftKey = useMemo(() => shiftOptions.join('_'), [shiftOptions]);
  const currentEmployeeId = useMemo(() => normalizeEmployeeId(employeeId), [employeeId]);
  const [candidates, setCandidates] = useState<SwapCandidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [fromCache, setFromCache] = useState(false);
  const loadRequestRef = useRef(0);
  const lastScheduleChangeSignalRef = useRef('');
  const scheduleChangeSignalInitializedRef = useRef(false);

  const loadSuggestions = useCallback(async () => {
    const requestId = ++loadRequestRef.current;
    setCandidates([]);
    setFromCache(false);

    if (!date) {
      setLoading(false);
      return;
    }
    if (demo) {
      setCandidates(getDemoEmployees()
        .filter((employee) => employee.employeeId !== employeeId)
        .map((employee) => ({
          employeeId: employee.employeeId,
          employeeIdNormalized: employee.employeeId,
          employeeName: employee.fullName,
          fullName: employee.fullName,
          shift: shiftOptions[0] || 'day',
          shiftCode: shiftOptions[0] === 'night' ? 'N14' : 'D14',
          date,
        })));
      setFromCache(false);
      setLoading(false);
      return;
    }

    const key = cacheKey(date, shiftKey, receiverDate, currentEmployeeId);
    let cachedRows: SwapCandidate[] = [];

    try {
      setLoading(true);
      const cached = await AsyncStorage.getItem(key);
      if (cached) {
        cachedRows = JSON.parse(cached).map(normalizeCandidate);
        if (loadRequestRef.current === requestId) {
          setCandidates(cachedRows);
          setFromCache(true);
        }
      }

      const ids = ROSTER_TYPES.flatMap((type) => shiftOptions.map((option) => `${date}_${type}_${option}`));
      const dates = validationDates([date, receiverDate]);
      const contextIds = receiverDate
        ? dates.flatMap((day) => ROSTER_TYPES.map((type) => `${day}_${type}_context`))
        : [];
      const [snaps, contextSnaps] = await Promise.all([
        Promise.all(ids.map((id) => getDoc(doc(db, 'swapAvailabilityIndex', id)))),
        Promise.all(contextIds.map((id) => getDoc(doc(db, 'swapAvailabilityIndex', id)))),
      ]);

      const contextByEmployee: EmployeeContextMap = new Map();
      contextSnaps
        .filter((snap) => snap.exists())
        .forEach((snap) => {
          const data: any = snap.data() || {};
          const contextDate = String(data.date || '');
          const employees = Array.isArray(data.employees) ? data.employees : [];
          employees.map(normalizeContextEmployee).forEach((employee: any) => {
            setEmployeeContext(contextByEmployee, contextDate, employee);
          });
        });

      const fresh = snaps
        .filter((snap) => snap.exists())
        .flatMap((snap) => {
          const data: any = snap.data() || {};
          return Array.isArray(data.candidates) ? data.candidates.map(normalizeCandidate) : [];
        })
        .sort((a, b) => String(a.employeeName || '').localeCompare(String(b.employeeName || ''), 'en'));

      const filtered = filterCandidates(fresh, currentEmployeeId, receiverDate, date, dates, contextByEmployee);
      await AsyncStorage.setItem(key, JSON.stringify(filtered));
      if (loadRequestRef.current === requestId) {
        setCandidates(filtered);
        setFromCache(false);
      }
    } catch (error) {
      console.log('Swap suggestions error:', error);
      if (loadRequestRef.current === requestId && !cachedRows.length) setCandidates([]);
    } finally {
      if (loadRequestRef.current === requestId) setLoading(false);
    }
  }, [currentEmployeeId, date, demo, employeeId, receiverDate, shiftKey, shiftOptions]);

  useEffect(() => {
    loadSuggestions();
  }, [loadSuggestions]);

  useEffect(() => {
    if (demo) return undefined;
    return onSnapshot(
      doc(db, 'systemSignals', 'scheduleChanges'),
      snapshot => {
        const isInitialSnapshot = !scheduleChangeSignalInitializedRef.current;
        scheduleChangeSignalInitializedRef.current = true;
        if (!snapshot.exists()) return;
        const data: any = snapshot.data() || {};
        const timestamp = data.updatedAt?.toMillis?.()
          || Number(data.updatedAt?.seconds || 0) * 1000
          || String(data.updatedAtIso || '');
        const signalKey = `${String(data.swapId || '')}:${String(timestamp || '')}`;
        if (!signalKey || signalKey === ':') return;
        if (isInitialSnapshot) {
          lastScheduleChangeSignalRef.current = signalKey;
          return;
        }
        if (lastScheduleChangeSignalRef.current === signalKey) return;
        lastScheduleChangeSignalRef.current = signalKey;
        void loadSuggestions();
      },
      error => console.log('Swap suggestions schedule change listener error:', error),
    );
  }, [demo, loadSuggestions]);

  return { candidates, loading, fromCache, refresh: loadSuggestions };
}

function filterCandidates(
  rows: SwapCandidate[],
  currentEmployeeId: string,
  requesterDate: string,
  candidateDate: string,
  dates: string[],
  context: EmployeeContextMap
) {
  const seen = new Set<string>();
  return rows.filter((candidate) => {
    const normalized = normalizeEmployeeId(candidate.employeeIdNormalized || candidate.employeeId);
    if (!normalized || normalized === currentEmployeeId || seen.has(normalized)) return false;
    if (!isValidSwapCandidate(candidate, currentEmployeeId, requesterDate, candidateDate, dates, context)) return false;
    seen.add(normalized);
    return true;
  }).slice(0, 50);
}
