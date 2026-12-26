import { openScheduleReadForCurrentMode, watchScheduleReadContractChanges } from './versionedScheduleReader';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { collection, doc, limit, onSnapshot, query, type DocumentSnapshot, where } from 'firebase/firestore';

import { db } from './firebaseConfig';
import { getDemoRosterItems, isDemoUser } from './demoData';
import { subscribeInitialSnapshotBatch } from './firestoreReadPolicy';
import { normalizeBookingLeaveImpacts } from './bookingScheduleImpact';
import {
  buildRosterDocIdsForEmployee,
  buildRosterUploadScope,
  loadCurrentRosterUploads,
} from './currentRosterUploads';
import {
  EmployeeRosterDoc,
  RosterItem,
  RosterType,
  getPeriodForDate,
  getRosterSourceLabel,
  normalizeEmployeeId,
  toIsoDate,
} from './useRoster';
import { loadPublishedSchedulingCalendar, mergePublishedScheduleCalendar } from './schedulingPublishedCalendar';
import { startPerformancePhase } from './performance/performanceLogger';
import { classifyScheduleCode } from './scheduleCodeContract';

const ROSTER_TYPES: RosterType[] = ['admin', 'cc', 'gc', 'ambulatory'];
const CACHE_PREFIX = 'dutysync:roster-calendar:v1';
const ACTIVE_EVENT_IMPACT_STATUSES = [
  'pending_operation_review',
  'approved_schedule_pending_update',
  'pending_line_manager_approval',
  'line_manager_approved',
  'schedule_updated_pending_line_manager_followup',
  'schedule_updated_pending_operation_closure',
  'schedule_updated_pending_line_manager_closure',
  'line_manager_followup_completed',
  'operation_closed',
  'line_manager_closed',
];
const UNAVAILABLE_EVENT_TYPES = new Set(['sick_leave', 'emergency_leave', 'annual_leave', 'death_leave', 'accompany_leave', 'absence', 'booking_leave']);
const SUPPORT_EVENT_TYPES = new Set(['overtime', 'time_owing']);

function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setHours(12, 0, 0, 0);
  next.setDate(next.getDate() + days);
  return next;
}

function monthStart(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), 1, 12, 0, 0, 0);
}

function monthEnd(date: Date) {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0, 12, 0, 0, 0);
}

function calendarStart(date: Date) {
  const first = monthStart(date);
  return addDays(first, -first.getDay());
}

function calendarEnd(date: Date) {
  const last = monthEnd(date);
  return addDays(last, 6 - last.getDay());
}

function cacheKey(employeeId: string, visibleMonth: Date, scope: string) {
  return `${CACHE_PREFIX}:${employeeId}:${visibleMonth.getFullYear()}-${String(visibleMonth.getMonth() + 1).padStart(2, '0')}:${scope}`;
}

function periodsForRange(start: Date, end: Date) {
  const map = new Map<string, { period: number; year: number }>();
  let cursor = new Date(start);
  cursor.setHours(12, 0, 0, 0);

  while (cursor <= end) {
    const info = getPeriodForDate(cursor);
    map.set(`${info.year}_p${info.period}`, { period: info.period, year: info.year });
    cursor = addDays(cursor, 7);
  }

  [start, end].forEach((date) => {
    const info = getPeriodForDate(date);
    map.set(`${info.year}_p${info.period}`, { period: info.period, year: info.year });
  });

  return Array.from(map.values());
}

function isRealWorkShift(item: RosterItem) {
  return ['DAY_SHIFT', 'NIGHT_SHIFT', 'SHORT_DAY', 'ADMIN_DAY', 'SUPERVISOR_DAY', 'SUPERVISOR_NIGHT'].includes(item.shiftType);
}

function rosterPriority(type?: RosterType) {
  if (type === 'admin') return 1;
  if (type === 'cc') return 2;
  if (type === 'gc') return 3;
  if (type === 'ambulatory') return 4;
  return 9;
}

function chooseDailyRow(rows: RosterItem[]): RosterItem | null {
  if (!rows.length) return null;
  const sorted = [...rows].sort((a, b) => rosterPriority(a.rosterType) - rosterPriority(b.rosterType));
  const work = sorted.find(isRealWorkShift);
  if (work) return work;
  const unslotted = sorted.find(row=>['variable','marker'].includes(classifyScheduleCode(row.shiftCode).timingPolicy||''));
  if(unslotted)return unslotted;
  const leave = sorted.find((r) => r.shiftType === 'VACATION');
  if (leave) return leave;
  const off = sorted.find((r) => r.shiftType === 'OFF' || !r.shiftCode);
  if (off) return off;
  return sorted[0];
}

function flattenRosterDoc(docData: EmployeeRosterDoc): RosterItem[] {
  const sourceDocId = String(docData.id || '').trim();
  const uploadKey = String(docData.uploadKey || docData.latestUploadKey || sourceDocId || '').trim();
  const scheduleSortTime = Number(
    docData.uploadedAt?.toMillis?.()
      || docData.importedAt?.toMillis?.()
      || docData.updatedAt?.toMillis?.()
      || Date.parse(docData.uploadedAt || docData.importedAt || docData.updatedAt || '')
      || 0,
  );
  return Object.entries(docData.shifts || {}).map(([date, shift]: any) => {
    const rosterType = shift.rosterType || docData.rosterType;
    const code = shift.code || '';
    const owner = classifyScheduleCode(code,{rosterType});
    const timing = owner.timingPolicy ? scheduleTimingForCode(code,rosterType) : null;
    return {
      id: `${docData.rosterType}_${docData.employeeIdNormalized}_${date}`,
      rosterType,
      rosterSource: getRosterSourceLabel(rosterType, code),
      employeeId: docData.employeeId,
      employeeIdNormalized: docData.employeeIdNormalized,
      employeeName: docData.employeeName,
      date,
      shiftCode: code,
      shiftType: timing ? timing.shiftType : shift.type,
      shiftLabel: owner.timingPolicy ? owner.displayLabel : shift.label || code || 'Off Duty',
      startTime: timing ? timing.startTime : shift.startTime ?? null,
      endTime: timing ? timing.endTime : shift.endTime ?? null,
      period: shift.period || docData.period,
      year: shift.year || docData.year,
      sourceFile: docData.sourceFile || '',
      isSwapped: Boolean(shift.swapId || shift.originalShift || shift.scheduleUpdatedAt),
      sourceDocId,
      uploadKey,
      scheduleSortTime,
      isOrientee: Boolean(shift.isOrientee),
      orienteeArea: shift.targetArea,
      sourceRosterType: shift.sourceRosterType || docData.rosterType,
      sourceSheetName: shift.sourceSheetName,
      sourceShift: shift.sourceShift,
      trainerNumber: shift.trainerNumber,
      trainerScope: shift.trainerScope,
      trainerRosterType: shift.trainerRosterType,
      trainerShift: shift.trainerShift,
      targetArea: shift.targetArea,
      targetShift: shift.targetShift,
      derivedTargetTrainerCode: shift.derivedTargetTrainerCode,
      targetResolutionType: shift.targetResolutionType,
      specialTargetCode: shift.specialTargetCode,
      orienteeMetadataNumber: shift.orienteeMetadataNumber,
      targetCategory: shift.targetCategory,
      targetDurationHours: shift.targetDurationHours,
    };
  });
}

export function getMonthGridDays(visibleMonth: Date) {
  const start = calendarStart(visibleMonth);
  return Array.from({ length: 42 }, (_, index) => {
    const date = addDays(start, index);
    return {
      date,
      iso: toIsoDate(date),
      inMonth: date.getMonth() === visibleMonth.getMonth(),
    };
  });
}

type CalendarEventImpact = {
  id: string;
  eventType: string;
  eventTypeLabel: string;
  startDate: string;
  endDate: string;
  affectedDates: string[];
  shift: string;
  area: string;
  originalShiftCode?: string;
  newShiftCode?: string;
  code?: string;
  hours?: number;
};

function normalizeCalendarEventImpact(id: string, raw: any): CalendarEventImpact {
  const startDate = String(raw?.startDate || '').trim();
  const endDate = String(raw?.endDate || startDate).trim();
  return {
    id,
    eventType: String(raw?.eventType || '').trim(),
    eventTypeLabel: String(raw?.eventTypeLabel || raw?.eventType || 'Event').trim(),
    startDate,
    endDate,
    affectedDates: Array.isArray(raw?.affectedDates) ? raw.affectedDates.map((item: any) => String(item || '').trim()).filter(Boolean) : [],
    shift: String(raw?.shift || '').trim().toLowerCase(),
    area: String(raw?.area || '').trim().toLowerCase(),
    originalShiftCode: String(raw?.originalShiftCode || '').trim(),
    newShiftCode: String(raw?.newShiftCode || '').trim(),
    code: String(raw?.code || '').trim(),
    hours: Number(raw?.hours) || 0,
  };
}

function eventDateKeys(event: CalendarEventImpact) {
  if (event.affectedDates.length) return event.affectedDates;
  if (!event.startDate) return [];
  const dates: string[] = [];
  const start = parseIsoDate(event.startDate);
  const end = parseIsoDate(event.endDate || event.startDate);
  for (let cursor = start; cursor <= end; cursor = addDays(cursor, 1)) dates.push(toIsoDate(cursor));
  return dates;
}

function parseIsoDate(value: string) {
  const [year, month, day] = String(value || '').split('-').map(Number);
  return new Date(year || 1970, (month || 1) - 1, day || 1, 12, 0, 0, 0);
}

function applyCalendarEventImpacts(rows: RosterItem[], events: CalendarEventImpact[], employeeId: string) {
  if (!events.length) return rows;
  let nextRows = [...rows];
  const consumedUnavailableEvents = new Set<string>();
  events.forEach((event) => {
    const dates = eventDateKeys(event);
    dates.forEach((date) => {
      const eventShift = normalizeEventShift(event.shift);
      if (UNAVAILABLE_EVENT_TYPES.has(event.eventType)) {
        const key = `${date}|${eventShift || 'any'}|unavailable`;
        if (consumedUnavailableEvents.has(key)) return;
        consumedUnavailableEvents.add(key);
        nextRows = nextRows.filter((row) => row.date !== date || !rowMatchesShift(row, eventShift));
        nextRows.push(makeEventCalendarRow(event, date, employeeId, 'VACATION'));
        return;
      }
      if (event.eventType === 'code_change') {
        let changed = false;
        nextRows = nextRows.map((row) => {
          if (row.date !== date || !rowMatchesShift(row, eventShift)) return row;
          changed = true;
          const code = event.newShiftCode || event.code || row.shiftCode;
          const timing = scheduleTimingForCode(code, event.area || row.rosterType);
          return {
            ...row,
            shiftCode: code,
            shiftLabel: `${code} ${event.eventTypeLabel}`.trim(),
            shiftType: timing.shiftType,
            startTime: timing.startTime,
            endTime: timing.endTime,
            rosterType: timing.rosterType,
            rosterSource: 'Event',
          };
        });
        if (!changed) nextRows.push(makeEventCalendarRow(event, date, employeeId, eventShift === 'night' ? 'NIGHT_SHIFT' : 'DAY_SHIFT'));
        return;
      }
      if (SUPPORT_EVENT_TYPES.has(event.eventType)) {
        nextRows.push(makeEventCalendarRow(event, date, employeeId, eventShift === 'night' ? 'NIGHT_SHIFT' : 'DAY_SHIFT'));
      }
    });
  });
  return nextRows.sort((a, b) => a.date.localeCompare(b.date) || rosterPriority(a.rosterType) - rosterPriority(b.rosterType));
}

function scheduleTimingForCode(code: string, rosterTypeHint = '') {
  const classified = classifyScheduleCode(code, { rosterType: rosterTypeHint });
  if(classified.timingPolicy==='variable'||classified.timingPolicy==='marker')return {shiftType:'OTHER' as RosterItem['shiftType'],startTime:null,endTime:null,rosterType:(['cc','gc','admin','ambulatory'].includes(rosterTypeHint)?rosterTypeHint:'admin') as RosterType};
  const shiftType: RosterItem['shiftType'] = classified.shift === 'night' ? 'NIGHT_SHIFT' : 'DAY_SHIFT';
  const startTime = classified.shift === 'night' ? '19:00' : classified.durationHours === 6 ? '10:00' : '07:00';
  const endTime = classified.shift === 'night' ? '07:00' : classified.durationHours === 9 ? '16:00' : classified.durationHours === 6 ? '16:00' : '19:00';
  const rosterType: RosterType = classified.area === 'gc' ? 'gc' : classified.area === 'ambulatory' ? 'ambulatory' : classified.area === 'cc' || classified.area === 'er' ? 'cc' : 'admin';
  return { shiftType, startTime, endTime, rosterType };
}

function makeEventCalendarRow(event: CalendarEventImpact, date: string, employeeId: string, shiftType: RosterItem['shiftType']): RosterItem {
  const code = event.newShiftCode || event.code || event.eventTypeLabel;
  const timing = scheduleTimingForCode(code, event.area);
  const usesScheduleTiming = event.eventType === 'code_change' || SUPPORT_EVENT_TYPES.has(event.eventType);
  return {
    id: `event_${event.id}_${date}`,
    employeeId,
    employeeIdNormalized: employeeId,
    employeeName: '',
    date,
    shiftCode: code,
    shiftLabel: event.eventTypeLabel,
    shiftType: usesScheduleTiming ? timing.shiftType : shiftType,
    startTime: usesScheduleTiming ? timing.startTime : event.shift === 'night' ? '19:00' : '07:00',
    endTime: usesScheduleTiming ? timing.endTime : event.shift === 'night' ? '07:00' : '19:00',
    rosterType: usesScheduleTiming ? timing.rosterType : event.area === 'gc' ? 'gc' : event.area === 'ambulatory' ? 'ambulatory' : event.area === 'cc' || event.area === 'er' ? 'cc' : 'admin',
    rosterSource: 'Event',
  };
}

function filterCalendarEventsForRange(events: CalendarEventImpact[], startIso: string, endIso: string) {
  return events.filter((event) => eventDateKeys(event).some((date) => date >= startIso && date <= endIso));
}

function normalizeEventShift(value: string) {
  const shift = String(value || '').trim().toLowerCase();
  if (shift === 'night' || shift === 'n') return 'night';
  if (shift === 'day' || shift === 'd') return 'day';
  return '';
}

function rowMatchesShift(row: RosterItem, shift: string) {
  if (!shift) return true;
  const type = String(row.shiftType || '').toUpperCase();
  const classified = classifyScheduleCode(row.shiftCode, { rosterType: row.rosterType });
  if (classified.shift) return classified.shift === shift;
  if (shift === 'night') return type.includes('NIGHT');
  return type.includes('DAY');
}

type RosterCalendarLoadLifecycleOptions = {
  isCurrent: () => boolean;
  setLoading: (loading: boolean) => void;
  onError: (error: unknown) => void;
  onFinally: () => void;
};

export function createRosterCalendarLoadLifecycle({
  isCurrent,
  setLoading,
  onError,
  onFinally,
}: RosterCalendarLoadLifecycleOptions) {
  if (isCurrent()) setLoading(true);
  return {
    handleError(error: unknown) {
      onError(error);
    },
    finish() {
      try {
        onFinally();
      } finally {
        if (isCurrent()) setLoading(false);
      }
    },
  };
}

export function useRosterCalendar(employeeId: string, visibleMonth: Date) {
  const normalizedId = useMemo(() => normalizeEmployeeId(employeeId), [employeeId]);
  const schedulingEmployeeId = useMemo(() => String(employeeId || '').trim(), [employeeId]);
  const [items, setItems] = useState<RosterItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [fromCache, setFromCache] = useState(false);
  const [scheduleReadEpoch, setScheduleReadEpoch] = useState(0);
  const unsubscribersRef = useRef<Array<() => void>>([]);
  const loadSequenceRef = useRef(0);
  const calendarRefreshRef = useRef<{ key: string; startedAt: number; promise: Promise<void> | null } | null>(null);

  const range = useMemo(() => {
    const start = calendarStart(visibleMonth);
    const end = calendarEnd(visibleMonth);
    return { start, end, startIso: toIsoDate(start), endIso: toIsoDate(end) };
  }, [visibleMonth]);

  const loadCalendar = useCallback(async () => {
    const performance = startPerformancePhase('roster-calendar', 'load');
    let performanceSettled = false;
    const loadSequence = ++loadSequenceRef.current;
    unsubscribersRef.current.forEach((unsub) => unsub?.());
    unsubscribersRef.current = [];

    if (!normalizedId) {
      setItems([]);
      setLoading(false);
      performance.success({ source: 'no-identity' });
      performanceSettled = true;
      return;
    }

    if (isDemoUser(normalizedId)) {
      setItems(getDemoRosterItems().filter((item) => item.date >= range.startIso && item.date <= range.endIso));
      setFromCache(false);
      setLoading(false);
      performance.success({ source: 'demo' });
      performanceSettled = true;
      return;
    }

    let mountedItems: RosterItem[] = [];
    let unsubscribers: Array<() => void> = [];
    let latestEvents: CalendarEventImpact[] = [];
    let latestBookingImpacts: CalendarEventImpact[] = [];

    const lifecycle = createRosterCalendarLoadLifecycle({
      isCurrent: () => loadSequence === loadSequenceRef.current,
      setLoading,
      onError: (error) => {
        performance.failure(error);
        performanceSettled = true;
        console.log('useRosterCalendar error:', error);
        if (loadSequence === loadSequenceRef.current && !mountedItems.length) setItems([]);
      },
      onFinally: () => {
        if (!performanceSettled) performance.success();
      },
    });

    try {
      const reads = await openScheduleReadForCurrentMode(db);
      const [publishedSchedule, currentUploads] = await Promise.all([
        loadPublishedSchedulingCalendar({ employeeId: schedulingEmployeeId, startDate: range.startIso, endDate: range.endIso }).catch((error) => {
          console.log('Published scheduling calendar load error:', error);
          return { items: [], coveredDates: new Set<string>(), activeVersionIds: [], conflicts: [] };
        }),
        loadCurrentRosterUploads(new Date(range.startIso), false, reads),
      ]);
      if (loadSequence !== loadSequenceRef.current) return;
      const uploadScope = buildRosterUploadScope(currentUploads);
      const key = cacheKey(normalizedId, visibleMonth, `${uploadScope}:${publishedSchedule.activeVersionIds.sort().join(',') || 'legacy'}`);
      const cached = reads.pin ? null : await AsyncStorage.getItem(key);
      if (loadSequence !== loadSequenceRef.current) return;
      if (cached) {
        mountedItems = JSON.parse(cached);
        setItems(mountedItems);
        setFromCache(true);
        setLoading(false);
      }

      const periods = periodsForRange(range.start, range.end);
      const ids = Array.from(new Set([
        ...periods.flatMap((period) =>
          ROSTER_TYPES.map((type) => `${type}_${normalizedId}_${period.year}_p${period.period}`),
        ),
        ...buildRosterDocIdsForEmployee(normalizedId, currentUploads),
      ]));

      const refs = ids.map((id) => reads.documentReference('employeeRosters', id));
      const latestDocs = new Map<string, EmployeeRosterDoc>();

      const recompute = async () => {
        const fresh: Array<EmployeeRosterDoc & { id: string }> = [];
        latestDocs.forEach((data, id) => {
          if (data) fresh.push({ id, ...data });
        });

        const rows = fresh
          .flatMap((snap) => flattenRosterDoc(snap))
          .filter((item) => item.date >= range.startIso && item.date <= range.endIso)
          .sort((a, b) => {
            const dateCompare = a.date.localeCompare(b.date);
            if (dateCompare !== 0) return dateCompare;
            return rosterPriority(a.rosterType) - rosterPriority(b.rosterType);
          });

        const effectiveBaseRows = mergePublishedScheduleCalendar(rows, publishedSchedule);
        const eventImpacts = filterCalendarEventsForRange(latestEvents, range.startIso, range.endIso);
        const bookingImpacts = filterCalendarEventsForRange(latestBookingImpacts, range.startIso, range.endIso);
        const effectiveRows = applyCalendarEventImpacts(effectiveBaseRows, [...eventImpacts, ...bookingImpacts], schedulingEmployeeId || normalizedId);
        if (!reads.pin) await AsyncStorage.setItem(key, JSON.stringify(effectiveRows));
        setItems(effectiveRows);
        setFromCache(false);
        setLoading(false);
      };

      const directBatch = subscribeInitialSnapshotBatch<(typeof refs)[number], DocumentSnapshot>({
        sources: refs,
        subscribe: (ref, next, error) => reads.subscribeDocument(ref, next, error),
        applySnapshot: (ref, snap) => {
          if (snap.exists()) latestDocs.set(ref.id, snap.data() as EmployeeRosterDoc);
          else latestDocs.delete(ref.id);
        },
        onInitialComplete: () => recompute().catch((error) => console.log('useRosterCalendar initial recompute error:', error)),
        onChange: () => {
          recompute().catch((error) => console.log('useRosterCalendar recompute error:', error));
        },
        onError: (_ref, error) => console.log('useRosterCalendar document listener error:', error),
      });
      unsubscribersRef.current = [directBatch.unsubscribe, watchScheduleReadContractChanges(db, reads.pin, () => {
        if (loadSequence === loadSequenceRef.current) setScheduleReadEpoch(epoch => epoch + 1);
      })];
      await directBatch.initial;
      if (loadSequence !== loadSequenceRef.current) {
        directBatch.unsubscribe();
        return;
      }

      unsubscribersRef.current.push(onSnapshot(
        query(
          collection(db, 'shiftEvents'),
          where('employeeIdNormalized', '==', normalizedId),
          where('status', 'in', ACTIVE_EVENT_IMPACT_STATUSES),
          limit(80),
        ),
        (snap) => {
          latestEvents = snap.docs.map((docSnap) => normalizeCalendarEventImpact(docSnap.id, docSnap.data()));
          recompute().catch((error) => console.log('useRosterCalendar event recompute error:', error));
        },
        (error) => console.log('useRosterCalendar event listener error:', error),
      ));
      unsubscribersRef.current.push(onSnapshot(
        query(
          collection(db, 'bookings'),
          where('employeeId', '==', String(employeeId || normalizedId).trim()),
          limit(80),
        ),
        (snap) => {
          latestBookingImpacts = snap.docs.flatMap((docSnap) => normalizeBookingLeaveImpacts(docSnap.id, docSnap.data())) as CalendarEventImpact[];
          recompute().catch((error) => console.log('useRosterCalendar booking recompute error:', error));
        },
        (error) => console.log('useRosterCalendar booking listener error:', error),
      ));
      performance.success({ directDocuments: refs.length });
      performanceSettled = true;
    } catch (error) {
      lifecycle.handleError(error);
    } finally {
      lifecycle.finish();
    }
  }, [normalizedId, range.end, range.endIso, range.start, range.startIso, schedulingEmployeeId, visibleMonth]);

  const calendarContextKey = `${normalizedId}|${schedulingEmployeeId}|${range.startIso}|${range.endIso}|${scheduleReadEpoch}`;
  const requestCalendarLoad = useCallback((force = false) => {
    const now = Date.now();
    const current = calendarRefreshRef.current;
    if (current?.key === calendarContextKey && current.promise) return current.promise;
    if (!force && current?.key === calendarContextKey && now - current.startedAt < 15 * 1000) {
      return Promise.resolve();
    }

    const promise = loadCalendar();
    calendarRefreshRef.current = { key: calendarContextKey, startedAt: now, promise };
    const clearPending = () => {
      if (calendarRefreshRef.current?.promise === promise) {
        calendarRefreshRef.current = { key: calendarContextKey, startedAt: now, promise: null };
      }
    };
    void promise.then(clearPending, clearPending);
    return promise;
  }, [calendarContextKey, loadCalendar]);

  const refresh = useCallback(() => requestCalendarLoad(true), [requestCalendarLoad]);
  const refreshOnFocus = useCallback(() => requestCalendarLoad(false), [requestCalendarLoad]);

  useEffect(() => {
    let active = true;
    requestCalendarLoad(false).catch((error) => {
      if (active) console.log('Calendar load error:', error);
    });
    return () => {
      active = false;
      loadSequenceRef.current += 1;
      unsubscribersRef.current.forEach((unsub) => unsub?.());
      unsubscribersRef.current = [];
    };
  }, [requestCalendarLoad]);

  const byDate = useMemo(() => {
    const grouped: Record<string, RosterItem[]> = {};
    items.forEach((item) => {
      if (!grouped[item.date]) grouped[item.date] = [];
      grouped[item.date].push(item);
    });
    return grouped;
  }, [items]);

  const daily = useMemo(() => {
    const result: Record<string, RosterItem | null> = {};
    Object.keys(byDate).forEach((date) => {
      result[date] = chooseDailyRow(byDate[date]);
    });
    return result;
  }, [byDate]);

  return { items, byDate, daily, loading, fromCache, refresh, refreshOnFocus };
}
