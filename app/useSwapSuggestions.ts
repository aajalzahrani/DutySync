import { subscribeScheduleSignals } from './versionedScheduleReader';
import { openScheduleReadForCurrentMode } from './versionedScheduleReader';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { doc, getDoc, onSnapshot } from 'firebase/firestore';

import { db } from './firebaseConfig';
import { RosterType, normalizeEmployeeId } from './useRoster';
import { getDemoEmployees, isDemoUser } from './demoData';
import { classifyScheduleCode } from './scheduleCodeContract';
import { LinkedSwapLegInput, validateSmartSwapCandidates } from './swapDecisionService';
import { getCachedFeatureGates } from './ownerFeatureGates';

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
};

export type SmartSuggestionLinkedPrimaryLeg = LinkedSwapLegInput;

type SwapDailyContext = {
  employeeIdNormalized: string;
  isWorking: boolean;
  shift: 'day' | 'night' | null;
  shiftCode: string;
  hasSupervisorShift: boolean;
};

type EmployeeContextMap = Map<string, Map<string, SwapDailyContext>>;

const ROSTER_TYPES: RosterType[] = ['cc', 'gc', 'ambulatory', 'admin'];
const CACHE_PREFIX = 'dutysync:swap-suggestions:v9';
const SMART_SWAP_EXCLUDED_SHIFT_CODES = new Set(['DS', 'NS', 'AD', 'PD', 'AN', 'PN', 'GNS', 'GDS']);
const SUPERVISOR_SHIFT_CODES = SMART_SWAP_EXCLUDED_SHIFT_CODES;

function normalizedShiftOptions(value: any): ('day' | 'night')[] {
  const text = String(value || '').toLowerCase();
  if (text.includes('any') || text.includes('all') || text.includes('both')) return ['day', 'night'];
  return text.includes('night') ? ['night'] : ['day'];
}

function linkedFingerprint(leg?: SmartSuggestionLinkedPrimaryLeg) {
  if (!leg) return 'single';
  return [
    normalizeEmployeeId(leg.toUserId),
    String(leg.yourShiftDate || ''),
    String(leg.colleagueShiftDate || ''),
  ].join(':');
}

function cacheKey(date: string, shiftKey: string, requesterDate: string, employeeId: string, linkedLeg?: SmartSuggestionLinkedPrimaryLeg) {
  return `${CACHE_PREFIX}:${employeeId || 'unknown'}:${requesterDate || 'no-requester-date'}:${date}:${shiftKey}:${linkedFingerprint(linkedLeg)}`;
}

function normalizeCandidate(raw: any): SwapCandidate {
  return {
    employeeId: String(raw?.employeeId || raw?.employeeIdNormalized || ''),
    employeeIdNormalized: String(raw?.employeeIdNormalized || raw?.employeeId || ''),
    employeeName: String(raw?.employeeName || raw?.fullName || raw?.employeeId || ''),
    fullName: String(raw?.fullName || raw?.employeeName || raw?.employeeId || ''),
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
  };
}

function normalizeShiftCode(value: any) {
  return String(value || '').replace(/\s+/g, '').trim().toUpperCase();
}

function isSupervisorShiftCode(value: any) {
  return SUPERVISOR_SHIFT_CODES.has(normalizeShiftCode(value));
}

function isDaSmartSwapCode(value: any) {
  return normalizeShiftCode(value).startsWith('DA');
}

function smartSwapPairCodeEligible(requesterCode: any, candidateCode: any) {
  const requester = normalizeShiftCode(requesterCode);
  const candidate = normalizeShiftCode(candidateCode);
  if (!requester || !candidate) return false;
  if (SMART_SWAP_EXCLUDED_SHIFT_CODES.has(requester) || SMART_SWAP_EXCLUDED_SHIFT_CODES.has(candidate)) return false;
  return isDaSmartSwapCode(requester) === isDaSmartSwapCode(candidate);
}

function normalizeContextEmployee(raw: any): SwapDailyContext {
  return {
    employeeIdNormalized: normalizeEmployeeId(raw?.employeeIdNormalized || raw?.employeeId || ''),
    isWorking: Boolean(raw?.isWorking),
    shift: raw?.shift === 'night' || raw?.shift === 'day' ? raw.shift : null,
    shiftCode: normalizeShiftCode(raw?.shiftCode),
    hasSupervisorShift: Boolean(raw?.hasSupervisorShift),
  };
}

function setEmployeeContext(context: EmployeeContextMap, date: string, raw: any) {
  const row = normalizeContextEmployee(raw);
  if (!row.employeeIdNormalized || !date) return;
  if (!context.has(row.employeeIdNormalized)) context.set(row.employeeIdNormalized, new Map());
  const employeeMap = context.get(row.employeeIdNormalized)!;
  const existing = employeeMap.get(date);
  employeeMap.set(date, {
    employeeIdNormalized: row.employeeIdNormalized,
    isWorking: Boolean(existing?.isWorking || row.isWorking),
    shift: row.isWorking ? row.shift : existing?.shift || null,
    shiftCode: row.isWorking ? row.shiftCode : existing?.shiftCode || '',
    hasSupervisorShift: Boolean(existing?.hasSupervisorShift || row.hasSupervisorShift),
  });
}

function isWorkingOn(employeeMap: Map<string, SwapDailyContext> | undefined, date: string) {
  return Boolean(employeeMap?.get(date)?.isWorking);
}

function employeeHasSupervisorShift(employeeMap: Map<string, SwapDailyContext> | undefined, candidate?: SwapCandidate) {
  if (candidate?.hasSupervisorShift) return true;
  if (!employeeMap) return false;
  return Array.from(employeeMap.values()).some((row) => row.hasSupervisorShift || isSupervisorShiftCode(row.shiftCode));
}

function isSmartBrowseEligibleCandidate(candidate: SwapCandidate) {
  const analysis = classifyScheduleCode(candidate.shiftCode || candidate.shiftLabel || '', {
    rosterType: candidate.rosterType || candidate.sourceRosterType || '',
    sourceRosterType: candidate.sourceRosterType || candidate.rosterType || '',
  });
  const indexedShift = candidate.shift === 'night' ? 'night' : 'day';
  return Boolean(
    analysis.recognized
    && analysis.isWorking
    && !analysis.isOrientee
    && !analysis.isNineDuty
    && !SMART_SWAP_EXCLUDED_SHIFT_CODES.has(normalizeShiftCode(candidate.shiftCode || candidate.shiftLabel || ''))
    && analysis.durationHours === 12
    && (analysis.shift === 'day' || analysis.shift === 'night')
    && analysis.shift === indexedShift
  );
}

function localContextEligibleCandidate(
  candidate: SwapCandidate,
  currentEmployeeId: string,
  requesterDate: string,
  candidateDate: string,
  context: EmployeeContextMap,
) {
  const candidateId = normalizeEmployeeId(candidate.employeeIdNormalized || candidate.employeeId);
  if (!candidateId || candidateId === currentEmployeeId || !requesterDate || !candidateDate) return false;
  if (!isSmartBrowseEligibleCandidate(candidate)) return false;

  const requesterMap = context.get(currentEmployeeId);
  const candidateMap = context.get(candidateId);
  const requesterOwnDay = requesterMap?.get(requesterDate);
  const candidateOwnDay = candidateMap?.get(candidateDate);
  if (!requesterOwnDay?.isWorking || !candidateOwnDay?.isWorking) return false;
  if (!requesterOwnDay.shift || !candidateOwnDay.shift || requesterOwnDay.shift !== candidateOwnDay.shift) return false;
  if (candidate.shift && candidateOwnDay.shift !== candidate.shift) return false;
  if (!smartSwapPairCodeEligible(requesterOwnDay.shiftCode, candidateOwnDay.shiftCode || candidate.shiftCode)) return false;
  if (isWorkingOn(requesterMap, candidateDate)) return false;
  if (isWorkingOn(candidateMap, requesterDate)) return false;
  if (isSupervisorShiftCode(requesterOwnDay.shiftCode) && !employeeHasSupervisorShift(candidateMap, candidate)) return false;
  if (isSupervisorShiftCode(candidateOwnDay.shiftCode || candidate.shiftCode) && !employeeHasSupervisorShift(requesterMap)) return false;
  return true;
}

function locallyRelevantCandidates(
  rows: SwapCandidate[],
  currentEmployeeId: string,
  requesterDate: string,
  candidateDate: string,
  context: EmployeeContextMap,
) {
  const seen = new Set<string>();
  return rows.filter((candidate) => {
    const normalized = normalizeEmployeeId(candidate.employeeIdNormalized || candidate.employeeId);
    if (!normalized || seen.has(normalized)) return false;
    if (!localContextEligibleCandidate(candidate, currentEmployeeId, requesterDate, candidateDate, context)) return false;
    seen.add(normalized);
    return true;
  }).slice(0, 50);
}

function staticFallbackCandidates(rows: SwapCandidate[], currentEmployeeId: string) {
  const seen = new Set<string>();
  return rows.filter((candidate) => {
    const normalized = normalizeEmployeeId(candidate.employeeIdNormalized || candidate.employeeId);
    if (!normalized || normalized === currentEmployeeId || seen.has(normalized)) return false;
    if (!isSmartBrowseEligibleCandidate(candidate)) return false;
    seen.add(normalized);
    return true;
  }).slice(0, 50);
}

/**
 * Smart Match discovery is fail-closed. Existing swapAvailabilityIndex data is
 * used only to find and cheaply pre-filter possible matches. Before any name is
 * rendered, the exact Single or Linked exchange is checked server-side through
 * the same authoritative eligibility engine used by the swap workflow.
 */
export function useSwapSuggestions(
  date: string,
  shiftType: string,
  employeeId: string,
  requesterDate = '',
  linkedPrimaryLeg?: SmartSuggestionLinkedPrimaryLeg,
) {
  const demo = isDemoUser(employeeId);
  const shiftOptions = useMemo(() => normalizedShiftOptions(shiftType), [shiftType]);
  const shiftKey = useMemo(() => shiftOptions.join('_'), [shiftOptions]);
  const currentEmployeeId = useMemo(() => normalizeEmployeeId(employeeId), [employeeId]);
  const linkedLegKey = useMemo(() => linkedFingerprint(linkedPrimaryLeg), [linkedPrimaryLeg]);
  const [candidates, setCandidates] = useState<SwapCandidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [fromCache, setFromCache] = useState(false);
  const [stale, setStale] = useState(false);
  const [loadError, setLoadError] = useState<boolean | string[]>(false);
  const loadRequestRef = useRef(0);
  const lastScheduleChangeSignalRef = useRef('');
  const scheduleChangeSignalInitializedRef = useRef(false);

  const validateAuthoritatively = useCallback(async (rows: SwapCandidate[]) => {
    if (!rows.length) return [];
    const requestShape = linkedPrimaryLeg ? 'linked' : 'single';
    const validationRows = rows.map((candidate) => {
      const key = normalizeEmployeeId(candidate.employeeIdNormalized || candidate.employeeId);
      if (linkedPrimaryLeg) {
        return {
          key,
          linkedLegs: [
            linkedPrimaryLeg,
            { toUserId: candidate.employeeId, yourShiftDate: requesterDate, colleagueShiftDate: date },
          ],
        };
      }
      return {
        key,
        toUserId: candidate.employeeId,
        yourShiftDate: requesterDate,
        colleagueShiftDate: date,
      };
    });
    const eligibleKeys = await validateSmartSwapCandidates({ requestShape, candidates: validationRows });
    const allowed = new Set(eligibleKeys.map((key) => normalizeEmployeeId(key)));
    return rows.filter((candidate) => allowed.has(normalizeEmployeeId(candidate.employeeIdNormalized || candidate.employeeId)));
  }, [date, linkedLegKey, linkedPrimaryLeg, requesterDate]);

  const loadSuggestions = useCallback(async () => {
    if (!getCachedFeatureGates().smartSwapEnabled) {
      setCandidates([]);
      setLoading(false);
      setLoadError(false);
      return;
    }
    const requestId = ++loadRequestRef.current;
    setLoadError(false);
    setFromCache(false);

    if (!date || (!demo && !requesterDate)) {
      setCandidates([]);
      setLoading(false);
      setStale(false);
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
      setLoading(false);
      setStale(false);
      return;
    }

    let cachedRows: SwapCandidate[] = [];

    try {
      setLoading(true);
      setCandidates([]);
      const reads = await openScheduleReadForCurrentMode(db);
      if (loadRequestRef.current !== requestId) return;
      const key = cacheKey(date, shiftKey, requesterDate, currentEmployeeId, linkedPrimaryLeg);
      const cached = reads.pin ? null : await AsyncStorage.getItem(key);
      if (cached) cachedRows = staticFallbackCandidates(JSON.parse(cached).map(normalizeCandidate), currentEmployeeId);

      if (loadRequestRef.current !== requestId) return;
      const candidateIds = ROSTER_TYPES.flatMap((type) => shiftOptions.map((option) => `${date}_${type}_${option}`));
      const contextIds = Array.from(new Set([requesterDate, date]
        .filter(Boolean)
        .flatMap((day) => ROSTER_TYPES.map((type) => `${day}_${type}_context`))));
      const [candidateSnaps, contextSnaps] = await Promise.all([
        Promise.all(candidateIds.map((id) => reads.readDocument('swapAvailabilityIndex', id))),
        Promise.all(contextIds.map((id) => reads.readDocument('swapAvailabilityIndex', id))),
      ]);

      const contextByEmployee: EmployeeContextMap = new Map();
      contextSnaps
        .filter((snap) => snap.exists())
        .forEach((snap) => {
          const data: any = snap.data() || {};
          const contextDate = String(data.date || '');
          const employees = Array.isArray(data.employees) ? data.employees : [];
          employees.forEach((employee: any) => setEmployeeContext(contextByEmployee, contextDate, employee));
        });

      const fresh = candidateSnaps
        .filter((snap) => snap.exists())
        .flatMap((snap) => {
          const data: any = snap.data() || {};
          return Array.isArray(data.candidates) ? data.candidates.map(normalizeCandidate) : [];
        })
        .sort((a, b) => String(a.employeeName || '').localeCompare(String(b.employeeName || ''), 'en'));

      if (loadRequestRef.current !== requestId) return;
      const prefiltered = locallyRelevantCandidates(fresh, currentEmployeeId, requesterDate, date, contextByEmployee);
      const verified = await validateAuthoritatively(prefiltered);
      if (loadRequestRef.current !== requestId) return;
      if (!reads.pin) await AsyncStorage.setItem(key, JSON.stringify(verified));
      if (loadRequestRef.current === requestId) {
        setCandidates(verified);
        setFromCache(false);
        setStale(false);
      }
    } catch (error) {
      console.log('Swap suggestions error:', error);
      if (loadRequestRef.current !== requestId) return;
      const restriction = (error as { requesterRestriction?: string[] })?.requesterRestriction;
      if (Array.isArray(restriction) && restriction.length) {
        setLoadError(restriction);
        setCandidates([]);
        setStale(false);
        return;
      }
      setLoadError(true);
      if (cachedRows.length) {
        try {
          const verifiedCached = await validateAuthoritatively(cachedRows);
          if (loadRequestRef.current === requestId) {
            setCandidates(verifiedCached);
            setFromCache(verifiedCached.length > 0);
            setStale(false);
          }
        } catch (cacheError) {
          console.log('Swap suggestions cached validation error:', cacheError);
          if (loadRequestRef.current === requestId) {
            setCandidates([]);
            const restriction = (cacheError as { requesterRestriction?: string[] })?.requesterRestriction;
            if (Array.isArray(restriction) && restriction.length) setLoadError(restriction);
          }
        }
      } else {
        setCandidates([]);
      }
    } finally {
      if (loadRequestRef.current === requestId) setLoading(false);
    }
  }, [currentEmployeeId, date, demo, employeeId, linkedLegKey, linkedPrimaryLeg, requesterDate, shiftKey, shiftOptions, validateAuthoritatively]);

  useEffect(() => {
    void loadSuggestions();
  }, [loadSuggestions]);

  useEffect(() => {
    if (demo) return undefined;
    return subscribeScheduleSignals(
      db,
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
        // Fail closed after any schedule mutation: previously verified names are
        // removed until this exact exchange is checked again by the server.
        loadRequestRef.current += 1;
        setLoading(false);
        setCandidates([]);
        setFromCache(false);
        setStale(true);
      },
      error => console.log('Swap suggestions schedule change listener error:', error),
    );
  }, [demo]);

  return { candidates, loading, fromCache, stale, loadError, refresh: loadSuggestions };
}
