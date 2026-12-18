import { openScheduleReadForCurrentMode, watchScheduleReadContractChanges } from './versionedScheduleReader';
import { useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  type DocumentSnapshot,
  where,
} from 'firebase/firestore';
import { db } from './firebaseConfig';
import { buildDashboardTimeContext } from './dashboard/dashboardContext';
import { getDemoRosterItems, isDemoUser } from './demoData';
import { subscribeInitialSnapshotBatch } from './firestoreReadPolicy';
import { matchesShiftSlotType } from './shiftTiming';
import { normalizeBookingLeaveImpacts } from './bookingScheduleImpact';
import { normalizeRosterEmployeeId } from './rosterIdentity';
import {
  classifyScheduleCode,
  getDisplayLabelForCode,
  normalizeScheduleCode,
} from './scheduleCodeContract';
import {
  buildRosterDocIdsForEmployee,
  buildRosterUploadScope,
  loadCurrentRosterUploads,
} from './currentRosterUploads';
import { startPerformancePhase } from './performance/performanceLogger';

export type RosterType = 'admin' | 'cc' | 'gc' | 'ambulatory';

export type ShiftType =
  | 'OFF'
  | 'DAY_SHIFT'
  | 'NIGHT_SHIFT'
  | 'ADMIN_DAY'
  | 'SHORT_DAY'
  | 'SUPERVISOR_DAY'
  | 'SUPERVISOR_NIGHT'
  | 'VACATION'
  | 'OTHER';

export type RosterShift = {
  code: string;
  type: ShiftType;
  label: string;
  startTime?: string | null;
  endTime?: string | null;
  rosterType: RosterType;
  sourceRosterType?: RosterType;
  sourceSheetName?: string;
  sourceShift?: string;
  isOrientee?: boolean;
  trainerNumber?: string;
  trainerScope?: string;
  trainerRosterType?: string;
  trainerShift?: string;
  targetArea?: string;
  targetShift?: string;
  derivedTargetTrainerCode?: string;
  targetResolutionType?: string;
  specialTargetCode?: string;
  orienteeMetadataNumber?: string;
  targetCategory?: string;
  targetDurationHours?: number | null;
  period: number;
  year: number;
  swapId?: string;
  originalShift?: any;
  scheduleUpdatedAt?: string;
  scheduleUpdatedBy?: string;
};

export type EmployeeRosterDoc = {
  id?: string;
  rosterType: RosterType;
  employeeId: string;
  employeeIdNormalized: string;
  employeeName: string;
  period: number;
  year: number;
  startDate: string;
  endDate: string;
  shifts: Record<string, RosterShift>;
  sourceFile?: string;
  uploadKey?: string;
  latestUploadKey?: string;
  importedAt?: any;
  uploadedAt?: any;
  updatedAt?: any;
  createdAt?: any;
};

export type RosterItem = {
  id?: string;
  rosterType: RosterType;
  rosterSource?: string;
  employeeId: string;
  employeeIdNormalized?: string;
  employeeName?: string;
  date: string;
  weekday?: string;
  hijriDay?: string;
  shiftCode: string;
  shiftType: ShiftType;
  shiftLabel: string;
  startTime?: string | null;
  endTime?: string | null;
  period?: number;
  year?: number;
  sourceFile?: string;
  isSwapped?: boolean;
  sourceDocId?: string;
  uploadKey?: string;
  scheduleSortTime?: number;
  isOrientee?: boolean;
  orienteeArea?: string;
  sourceRosterType?: RosterType;
  sourceSheetName?: string;
  sourceShift?: string;
  trainerNumber?: string;
  trainerScope?: string;
  trainerRosterType?: string;
  trainerShift?: string;
  targetArea?: string;
  targetShift?: string;
  derivedTargetTrainerCode?: string;
  targetResolutionType?: string;
  specialTargetCode?: string;
  orienteeMetadataNumber?: string;
  targetCategory?: string;
  targetDurationHours?: number | null;
};

type RosterEventImpact = {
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

export function normalizeEmployeeId(value: any): string {
  return normalizeRosterEmployeeId(value);
}

export function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getRosterOperationalShiftSlots(now = new Date()) {
  const context = buildDashboardTimeContext(now);
  return {
    calendarDate: context.riyadhCalendarDateKey,
    current: {
      date: context.currentSlot.dateKey,
      shift: context.currentSlot.shift === 'night' ? 'NIGHT' as const : 'DAY' as const,
    },
    next: {
      date: context.nextSlot.dateKey,
      shift: context.nextSlot.shift === 'night' ? 'NIGHT' as const : 'DAY' as const,
    },
  };
}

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

function normalizedRosterCode(code: string) {
  return normalizeScheduleCode(code);
}


export function getRosterSourceLabel(rosterType?: RosterType, code?: string): string {
  const result = classifyScheduleCode(code, { rosterType });
  if (result.area === 'er') return 'ER';
  if (result.area === 'cctt_bronch') return 'CCTT + Bronch';
  if (result.area === 'respiratory_assistance') return 'Respiratory Assistance';
  if (result.category === 'pft' || result.category === 'pr' || result.category === 'bronchoscopy' || result.category === 'racd') {
    return result.displayLabel.replace(new RegExp(`^${result.normalizedCode}\\s+`, 'i'), '');
  }
  if (result.area === 'ambulatory') return 'Ambulatory';
  if (result.area === 'gc') return 'General Care';
  if (result.area === 'cc') return 'Critical Care';
  if (rosterType === 'cc') return 'Critical Care';
  if (rosterType === 'gc') return 'General Care';
  if (rosterType === 'admin') return 'Admin-On Call';
  if (rosterType === 'ambulatory') return 'Ambulatory';
  return 'Schedule';
}

type ShiftResolutionContext = {
  sourceRosterType?: string;
  sourceSheetName?: string;
  sourceShift?: string;
  targetShift?: string;
  trainerShift?: string;
};

export function classifyShift(code: string, rosterType?: RosterType, context: ShiftResolutionContext = {}): ShiftType {
  const sourceShift = context.sourceShift || context.targetShift || context.trainerShift;
  const result = classifyScheduleCode(code, {
    rosterType,
    sourceRosterType: context.sourceRosterType || rosterType,
    sourceSheetName: context.sourceSheetName,
    sourceShift,
  });
  if (!result.normalizedCode || result.classification === 'off' || result.isOutOfService) return 'OFF';
  if (result.isOrientee) {
    if (result.shift === 'day') return 'DAY_SHIFT';
    if (result.shift === 'night') return 'NIGHT_SHIFT';
    return 'OTHER';
  }
  if (result.isLeave || result.classification === 'overtime') return 'VACATION';
  if (result.category === 'supervisor_day') return 'SUPERVISOR_DAY';
  if (result.category === 'supervisor_night') return 'SUPERVISOR_NIGHT';
  if (result.classification === 'short_day') return 'SHORT_DAY';
  if (result.classification === 'nine_duty' || result.classification === 'operation_room_rotation') return 'ADMIN_DAY';
  if (result.shift === 'day') return 'DAY_SHIFT';
  if (result.shift === 'night') return 'NIGHT_SHIFT';
  return 'OTHER';
}

export function getShiftTime(code: string, rosterType?: RosterType, context: ShiftResolutionContext = {}): { startTime: string | null; endTime: string | null } {
  const sourceShift = context.sourceShift || context.targetShift || context.trainerShift;
  const result = classifyScheduleCode(code, {
    rosterType,
    sourceRosterType: context.sourceRosterType || rosterType,
    sourceSheetName: context.sourceSheetName,
    sourceShift,
  });
  if (!result.isWorking || !result.shift || !result.durationHours) return { startTime: null, endTime: null };
  if (result.shift === 'night') return { startTime: '19:00', endTime: '07:00' };
  if (result.durationHours === 6) return { startTime: '10:00', endTime: '16:00' };
  return { startTime: '07:00', endTime: result.durationHours === 9 ? '16:00' : '19:00' };
}

export function getShiftLabel(code: string, rosterType: RosterType): string {
  return getDisplayLabelForCode(code, { rosterType });
}

export function getPeriodForDate(dateInput: string | Date): { period: number; year: number; label: string } {
  const date = typeof dateInput === 'string' ? new Date(`${dateInput}T00:00:00`) : dateInput;
  const periodLengthDays = 42;
  const msPerPeriod = periodLengthDays * 86400000;
  const anchorP1Start = new Date(2026, 0, 11);

  const cleanDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const index = Math.floor((cleanDate.getTime() - anchorP1Start.getTime()) / msPerPeriod);
  const periodStart = new Date(anchorP1Start.getTime() + index * msPerPeriod);
  const year = periodStart.getFullYear();

  const jan1 = new Date(year, 0, 1);
  const jan1Index = Math.floor((jan1.getTime() - anchorP1Start.getTime()) / msPerPeriod);
  const jan1PeriodStart = new Date(anchorP1Start.getTime() + jan1Index * msPerPeriod);
  const firstIndexOfYear = jan1PeriodStart.getFullYear() === year ? jan1Index : jan1Index + 1;
  const period = index - firstIndexOfYear + 1;

  return { period, year, label: `Period ${period} ${year}` };
}

function isVacationCode(code: string) {
  const result = classifyScheduleCode(code);
  return result.isLeave || result.classification === 'overtime';
}

function isRealWorkShift(item: RosterItem) {
  return ['DAY_SHIFT', 'NIGHT_SHIFT', 'SHORT_DAY', 'ADMIN_DAY', 'SUPERVISOR_DAY', 'SUPERVISOR_NIGHT'].includes(item.shiftType);
}

function chooseDailyRow(rows: RosterItem[]): RosterItem | null {
  if (!rows.length) return null;

  const ordered = [...rows].sort(compareRosterRows);
  const freshest = ordered[0];
  const freshestRows = ordered.filter((row) =>
    (row.scheduleSortTime || 0) === (freshest.scheduleSortTime || 0)
    && String(row.sourceDocId || row.uploadKey || '') === String(freshest.sourceDocId || freshest.uploadKey || ''),
  );

  return chooseFromSameSchedule(freshestRows) || chooseFromSameSchedule(ordered);
}

function chooseShiftSlotRow(rows: RosterItem[], slotShift: 'DAY' | 'NIGHT') {
  const ordered = [...rows].sort(compareRosterRows);
  const matchingWork = ordered.find((item) => isRealWorkShift(item) && matchesShiftSlotType(item.shiftType, slotShift));
  if (matchingWork) return matchingWork;
  return chooseDailyRow(ordered);
}

function rosterPriority(type?: RosterType) {
  if (type === 'admin') return 1;
  if (type === 'cc') return 2;
  if (type === 'gc') return 3;
  if (type === 'ambulatory') return 4;
  return 9;
}

function readDateMillis(value: any) {
  if (!value) return 0;
  if (typeof value?.toMillis === 'function') return Number(value.toMillis()) || 0;
  if (typeof value?.seconds === 'number') return value.seconds * 1000;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

function getRosterDocSortTime(docData: EmployeeRosterDoc) {
  return Math.max(
    readDateMillis(docData.importedAt),
    readDateMillis(docData.uploadedAt),
    readDateMillis(docData.updatedAt),
    readDateMillis(docData.createdAt),
    0,
  );
}

function normalizeScheduleDateKey(value: string) {
  const raw = String(value || '').trim();
  const iso = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;

  const slash = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (slash) {
    const first = Number(slash[1]);
    const second = Number(slash[2]);
    const year = Number(slash[3].length === 2 ? `20${slash[3]}` : slash[3]);
    const day = first > 12 ? first : second;
    const month = first > 12 ? second : first;
    if (year && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  const parsed = Date.parse(raw);
  if (Number.isFinite(parsed)) return toIsoDate(new Date(parsed));
  return raw;
}

function compareRosterRows(a: RosterItem, b: RosterItem) {
  const dateCompare = a.date.localeCompare(b.date);
  if (dateCompare !== 0) return dateCompare;

  const freshnessCompare = (b.scheduleSortTime || 0) - (a.scheduleSortTime || 0);
  if (freshnessCompare !== 0) return freshnessCompare;

  const periodCompare = (b.year || 0) - (a.year || 0) || (b.period || 0) - (a.period || 0);
  if (periodCompare !== 0) return periodCompare;

  return rosterPriority(a.rosterType) - rosterPriority(b.rosterType);
}

function chooseFromSameSchedule(rows: RosterItem[]): RosterItem | null {
  const work = rows.find(isRealWorkShift);
  if (work) return work;
  const unslotted = rows.find(row=>["variable","marker"].includes(classifyScheduleCode(row.shiftCode).timingPolicy || ""));
  if (unslotted) return unslotted;

  const vacation = rows.find((r) => r.shiftType === 'VACATION' || isVacationCode(r.shiftCode));
  if (vacation) return vacation;

  const off = rows.find((r) => r.shiftType === 'OFF' || !r.shiftCode);
  if (off) return off;

  return rows[0] || null;
}

function flattenEmployeeRoster(docData: EmployeeRosterDoc): RosterItem[] {
  const shifts = docData.shifts || {};
  const scheduleSortTime = getRosterDocSortTime(docData);
  const sourceDocId = String(docData.id || '').trim();
  const uploadKey = String(docData.uploadKey || docData.latestUploadKey || sourceDocId || '').trim();

  return Object.entries(shifts).flatMap(([date, shift]) => {
    const normalizedDate = normalizeScheduleDateKey(date);
    if (!normalizedDate) return [];
    const code = shift.code || '';
    const rosterType = shift.rosterType || docData.rosterType;
    const orienteeContext: ShiftResolutionContext = {
      sourceRosterType: shift.sourceRosterType || docData.rosterType,
      sourceSheetName: shift.sourceSheetName,
      sourceShift: shift.sourceShift,
      targetShift: shift.targetShift,
      trainerShift: shift.trainerShift,
    };
    const classification = classifyScheduleCode(code, {
      rosterType,
      sourceRosterType: orienteeContext.sourceRosterType,
      sourceSheetName: orienteeContext.sourceSheetName,
      sourceShift: orienteeContext.sourceShift || orienteeContext.targetShift || orienteeContext.trainerShift,
    });
    const resolvedType = classifyShift(code, rosterType, orienteeContext);
    const resolvedTime = getShiftTime(code, rosterType, orienteeContext);
    return [{
      id: `${sourceDocId || docData.rosterType}_${docData.employeeIdNormalized}_${normalizedDate}`,
      rosterType,
      rosterSource: getRosterSourceLabel(rosterType, code),
      employeeId: docData.employeeId,
      employeeIdNormalized: docData.employeeIdNormalized,
      employeeName: docData.employeeName,
      date: normalizedDate,
      shiftCode: code,
      shiftType: classification.isOrientee || classification.timingPolicy ? resolvedType : shift.type || resolvedType,
      shiftLabel: classification.timingPolicy ? classification.displayLabel : shift.label || getShiftLabel(code, rosterType),
      startTime: classification.timingPolicy ? resolvedTime.startTime : shift.startTime ?? resolvedTime.startTime,
      endTime: classification.timingPolicy ? resolvedTime.endTime : shift.endTime ?? resolvedTime.endTime,
      period: shift.period || docData.period,
      year: shift.year || docData.year,
      sourceFile: docData.sourceFile || '',
      isSwapped: Boolean(shift.swapId || shift.originalShift || shift.scheduleUpdatedAt),
      sourceDocId,
      uploadKey,
      scheduleSortTime,
      isOrientee: classification.isOrientee || shift.isOrientee,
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
    }];
  });
}

function normalizeRosterEventImpact(id: string, raw: any): RosterEventImpact {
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

function parseIsoDateLocal(value: string) {
  const [year, month, day] = String(value || '').split('-').map(Number);
  return new Date(year || 1970, (month || 1) - 1, day || 1, 12, 0, 0, 0);
}

function addDaysLocal(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function eventDateKeys(event: RosterEventImpact) {
  if (event.affectedDates.length) return event.affectedDates;
  if (!event.startDate) return [];
  const dates: string[] = [];
  const start = parseIsoDateLocal(event.startDate);
  const end = parseIsoDateLocal(event.endDate || event.startDate);
  for (let cursor = start; cursor <= end; cursor = addDaysLocal(cursor, 1)) dates.push(toIsoDate(cursor));
  return dates;
}

function normalizeEventShift(value: string) {
  const shift = String(value || '').trim().toLowerCase();
  if (shift === 'night' || shift === 'n') return 'night';
  if (shift === 'day' || shift === 'd') return 'day';
  return '';
}

function rosterRowMatchesShift(row: RosterItem, shift: string) {
  if (!shift) return true;
  const type = String(row.shiftType || '').toUpperCase();
  const code = normalizedRosterCode(row.shiftCode || '');
  if (shift === 'night') return type.includes('NIGHT') || code.startsWith('N');
  return type.includes('DAY') || code.startsWith('D') || code.startsWith('9') || code.startsWith('6');
}

function filterEventsForDates(events: RosterEventImpact[], dateSet: Set<string>) {
  return events.filter((event) => eventDateKeys(event).some((date) => dateSet.has(date)));
}

function makeEventRosterItem(event: RosterEventImpact, date: string, employeeId: string, shiftType: ShiftType): RosterItem {
  const code = event.newShiftCode || event.code || event.eventTypeLabel;
  const times = getShiftTime(code);
  const periodInfo = getPeriodForDate(date);
  return {
    id: `event_${event.id}_${date}`,
    rosterType: event.area === 'gc' ? 'gc' : event.area === 'ambulatory' ? 'ambulatory' : event.area === 'cc' || event.area === 'er' ? 'cc' : 'admin',
    rosterSource: 'Event',
    employeeId,
    employeeIdNormalized: employeeId,
    employeeName: '',
    date,
    shiftCode: code,
    shiftType,
    shiftLabel: event.eventTypeLabel,
    startTime: shiftType === 'VACATION' ? null : times.startTime,
    endTime: shiftType === 'VACATION' ? null : times.endTime,
    period: periodInfo.period,
    year: periodInfo.year,
    sourceFile: '',
  };
}

function applyRosterEventImpacts(rows: RosterItem[], events: RosterEventImpact[], employeeId: string) {
  if (!events.length) return rows;
  let nextRows = [...rows];
  const consumedUnavailableEvents = new Set<string>();

  events.forEach((event) => {
    eventDateKeys(event).forEach((date) => {
      const eventShift = normalizeEventShift(event.shift);
      if (UNAVAILABLE_EVENT_TYPES.has(event.eventType)) {
        const key = `${date}|${eventShift || 'any'}|unavailable`;
        if (consumedUnavailableEvents.has(key)) return;
        consumedUnavailableEvents.add(key);
        nextRows = nextRows.filter((row) => row.date !== date || !rosterRowMatchesShift(row, eventShift));
        nextRows.push(makeEventRosterItem(event, date, employeeId, 'VACATION'));
        return;
      }

      if (event.eventType === 'code_change') {
        let changed = false;
        nextRows = nextRows.map((row) => {
          if (row.date !== date || !rosterRowMatchesShift(row, eventShift)) return row;
          changed = true;
          const code = event.newShiftCode || event.code || row.shiftCode;
          const times = getShiftTime(code);
          return {
            ...row,
            shiftCode: code,
            shiftType: classifyShift(code),
            shiftLabel: `${code} ${event.eventTypeLabel}`.trim(),
            startTime: times.startTime,
            endTime: times.endTime,
            rosterSource: 'Event',
          };
        });
        if (!changed) nextRows.push(makeEventRosterItem(event, date, employeeId, eventShift === 'night' ? 'NIGHT_SHIFT' : 'DAY_SHIFT'));
        return;
      }

      if (SUPPORT_EVENT_TYPES.has(event.eventType)) {
        nextRows.push(makeEventRosterItem(event, date, employeeId, eventShift === 'night' ? 'NIGHT_SHIFT' : 'DAY_SHIFT'));
      }
    });
  });

  return nextRows.sort((a, b) => {
    return compareRosterRows(a, b);
  });
}

function rosterDocHasRowsOnOrAfter(docData: EmployeeRosterDoc, startDate: string) {
  return Object.keys(docData.shifts || {}).some((date) => {
    const normalizedDate = normalizeScheduleDateKey(date);
    return normalizedDate >= startDate;
  });
}

export function buildEmployeeScheduleTimeline(rows: RosterItem[], startDate?: string) {
  const scheduleRows = rows.filter((row) => row.date && (!startDate || row.date >= startDate));
  const nonScheduleRows = scheduleRows.filter((row) => String(row.id || '').startsWith('event_'));
  const baseRows = scheduleRows.filter((row) => !String(row.id || '').startsWith('event_'));
  const newestByDate = new Map<string, RosterItem[]>();

  baseRows.forEach((row) => {
    const existing = newestByDate.get(row.date) || [];
    if (!existing.length) {
      newestByDate.set(row.date, [row]);
      return;
    }

    const comparison = compareRosterRows(row, existing[0]);
    if (comparison < 0) {
      newestByDate.set(row.date, [row]);
      return;
    }

    if (
      (row.scheduleSortTime || 0) === (existing[0].scheduleSortTime || 0)
      && String(row.sourceDocId || row.uploadKey || '') === String(existing[0].sourceDocId || existing[0].uploadKey || '')
    ) {
      existing.push(row);
    }
  });

  return [
    ...Array.from(newestByDate.values()).flat(),
    ...nonScheduleRows,
  ].sort(compareRosterRows);
}

export function getTodayDuty(timeline: RosterItem[], now = new Date()) {
  const slots = getRosterOperationalShiftSlots(now);
  return chooseShiftSlotRow(timeline.filter((item) => item.date === slots.current.date), slots.current.shift);
}

export function getNextDuty(timeline: RosterItem[], todayShift: RosterItem | null, now = new Date()) {
  const slots = getRosterOperationalShiftSlots(now);
  const directNextShift = chooseShiftSlotRow(timeline.filter((item) => item.date === slots.next.date), slots.next.shift);
  if (directNextShift && isRealWorkShift(directNextShift) && directNextShift.id !== todayShift?.id) return directNextShift;

  const today = toIsoDate(now);
  const dates = Array.from(new Set(timeline.map((item) => item.date).filter((date) => date >= today))).sort();
  for (const date of dates) {
    const daily = chooseDailyRow(timeline.filter((item) => item.date === date));
    if (daily && isRealWorkShift(daily) && !(date === slots.current.date && daily.id === todayShift?.id)) return daily;
  }

  return null;
}

export function getNearestLeaveOrOff(timeline: RosterItem[], targetType: 'OFF' | 'VACATION', now = new Date()) {
  const today = toIsoDate(now);
  const dates = Array.from(new Set(timeline.map((item) => item.date).filter((date) => date >= today))).sort();

  for (const date of dates) {
    const daily = chooseDailyRow(timeline.filter((item) => item.date === date));
    if (!daily) continue;
    if (targetType === 'OFF' && daily.shiftType === 'OFF') return daily;
    if (targetType === 'VACATION' && (daily.shiftType === 'VACATION' || isVacationCode(daily.shiftCode))) return daily;
  }

  return null;
}

type HomeRosterInitialDocument<T> = {
  id: string;
  data: T;
};

type HomeRosterDirectUpdate<T> = {
  id: string;
  data: T | null;
};

export function mergeHomeRosterInitialDocuments<T>(
  target: Map<string, T>,
  fallbackDocuments: readonly HomeRosterInitialDocument<T>[],
  directUpdates: readonly HomeRosterDirectUpdate<T>[],
  shouldInclude: (document: HomeRosterInitialDocument<T>) => boolean,
) {
  target.clear();
  fallbackDocuments.forEach((document) => {
    if (!shouldInclude(document)) return;
    if (!target.has(document.id)) target.set(document.id, document.data);
  });
  directUpdates.forEach((update) => {
    if (update.data !== null) target.set(update.id, update.data);
    else target.delete(update.id);
  });
}

type HomeRosterInitialSourcesOptions<T> = {
  fallbackPromise: Promise<T>;
  directInitial: Promise<void>;
  isActive: () => boolean;
  onReady: (fallback: T) => void | Promise<void>;
  onFailure: () => void;
};

export async function awaitHomeRosterInitialSources<T>({
  fallbackPromise,
  directInitial,
  isActive,
  onReady,
  onFailure,
}: HomeRosterInitialSourcesOptions<T>) {
  try {
    const [fallback] = await Promise.all([fallbackPromise, directInitial]);
    if (!isActive()) return { completed: false as const, fallback: null };
    await onReady(fallback);
    return { completed: true as const, fallback };
  } catch (error) {
    onFailure();
    throw error;
  }
}

export function useRoster(
  employeeId?: string,
  options: Readonly<{ includePreviousOperationalDay?: boolean }> = {},
) {
  const [items, setItems] = useState<RosterItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [scheduleReadEpoch, setScheduleReadEpoch] = useState(0);

  const normalizedId = useMemo(() => normalizeEmployeeId(employeeId), [employeeId]);
  const includePreviousOperationalDay = options.includePreviousOperationalDay === true;

  useEffect(() => {
    let mounted = true;
    let unsubscribers: Array<() => void> = [];
    let latestEvents: RosterEventImpact[] = [];
    let latestBookingImpacts: RosterEventImpact[] = [];
    let hasCachedItems = false;

    async function loadRoster() {
      const performance = startPerformancePhase('home-roster', 'load');
      let performanceSettled = false;
      try {
        setLoading(true);

        if (!normalizedId) {
          if (mounted) setItems([]);
          performance.success({ source: 'no-identity' });
          performanceSettled = true;
          return;
        }

        if (isDemoUser(normalizedId)) {
          if (mounted) setItems(getDemoRosterItems());
          performance.success({ source: 'demo' });
          performanceSettled = true;
          return;
        }

        const now = new Date();
        const operationalSlots = getRosterOperationalShiftSlots(now);
        const today = operationalSlots.calendarDate;
        const rosterHistoryStartDate = includePreviousOperationalDay
          ? toIsoDate(addDaysLocal(parseIsoDateLocal(operationalSlots.current.date), -1))
          : operationalSlots.current.date;
        const upcomingPeriodLookahead = toIsoDate(addDaysLocal(now, 21));
        const periodCandidates = [today, rosterHistoryStartDate, operationalSlots.current.date, operationalSlots.next.date, upcomingPeriodLookahead]
          .map((value) => getPeriodForDate(value))
          .reduce<Array<{ period: number; year: number }>>((list, item) => {
            if (!list.some((entry) => entry.period === item.period && entry.year === item.year)) {
              list.push({ period: item.period, year: item.year });
            }
            return list;
          }, []);
        const rosterTypes: RosterType[] = ['admin', 'cc', 'gc', 'ambulatory'];
        const reads = await openScheduleReadForCurrentMode(db);
        const currentUploads = await loadCurrentRosterUploads(now, false, reads);
        if (!mounted) return;
        const cacheScope = buildRosterUploadScope(currentUploads);
        const cacheKey = `dutysync:roster:v4:${normalizedId}:${cacheScope}:${includePreviousOperationalDay ? 'history1' : 'current'}`;
        const cached = reads.pin ? null : await AsyncStorage.getItem(cacheKey);
        if (!mounted) return;
        if (cached && mounted) {
          hasCachedItems = true;
          setItems(JSON.parse(cached));
          setLoading(false);
        }

        const directIds = Array.from(new Set([
          ...buildRosterDocIdsForEmployee(normalizedId, currentUploads),
          ...periodCandidates.flatMap(({ period, year }) =>
            rosterTypes.map((type) => `${type}_${normalizedId}_${year}_p${period}`),
          ),
        ]));
        const docRefs = directIds.map((id) => reads.documentReference('employeeRosters', id));
        const latestDocs = new Map<string, EmployeeRosterDoc>();
        const eventDateScope = new Set([rosterHistoryStartDate, operationalSlots.current.date, operationalSlots.next.date]);

        const recompute = async () => {
          if (!mounted) return;
          const docs: Array<EmployeeRosterDoc & { id: string }> = [];
          latestDocs.forEach((data, id) => {
            if (data) docs.push({ id, ...data });
          });

          const baseRows = docs
            .flatMap(flattenEmployeeRoster)
            .filter((r) => r.date >= rosterHistoryStartDate)
            .sort(compareRosterRows);
          const rowDateScope = new Set(baseRows.map((row) => row.date));
          const scheduleImpacts = [
            ...filterEventsForDates(latestEvents, rowDateScope.size ? rowDateScope : eventDateScope),
            ...filterEventsForDates(latestBookingImpacts, rowDateScope.size ? rowDateScope : eventDateScope),
          ];
          const rows = applyRosterEventImpacts(baseRows, scheduleImpacts, normalizedId);

          setItems(rows);
          if (!reads.pin) await AsyncStorage.setItem(cacheKey, JSON.stringify(rows));
          setLoading(false);
        };

        const directIdSet = new Set(directIds);
        const fallbackPromise = reads.readQuery('employeeRosters', where('employeeIdNormalized', '==', normalizedId), limit(60));
        const initialDirectUpdates: Array<HomeRosterDirectUpdate<EmployeeRosterDoc>> = [];
        let initialMergeComplete = false;

        const directBatch = subscribeInitialSnapshotBatch<(typeof docRefs)[number], DocumentSnapshot>({
          sources: docRefs,
          subscribe: (ref, next, error) => reads.subscribeDocument(ref, next, error),
          applySnapshot: (ref, snap) => {
            const data = snap.exists() ? snap.data() as EmployeeRosterDoc : null;
            if (!initialMergeComplete) initialDirectUpdates.push({ id: ref.id, data });
            if (data) latestDocs.set(ref.id, data);
            else latestDocs.delete(ref.id);
          },
          onInitialComplete: () => undefined,
          onChange: () => {
            if (!initialMergeComplete) return;
            recompute().catch((error) => console.log('useRoster recompute error:', error));
          },
          onError: (_ref, error) => console.log('useRoster document listener error:', error),
        });
        unsubscribers = [directBatch.unsubscribe, watchScheduleReadContractChanges(db, reads.pin, () => {
          if (mounted) setScheduleReadEpoch(epoch => epoch + 1);
        })];
        const initialSources = await awaitHomeRosterInitialSources({
          fallbackPromise,
          directInitial: directBatch.initial,
          isActive: () => mounted,
          onFailure: directBatch.unsubscribe,
          onReady: async (fallbackSnap) => {
            mergeHomeRosterInitialDocuments(
              latestDocs,
              fallbackSnap.docs.map((d) => ({ id: d.id, data: d.data() as EmployeeRosterDoc })),
              initialDirectUpdates,
              ({ id, data }) => directIdSet.has(id)
                || rosterDocHasRowsOnOrAfter(data, rosterHistoryStartDate)
                || normalizeScheduleDateKey(data.endDate || '') >= rosterHistoryStartDate,
            );
            initialMergeComplete = true;
            await recompute().catch((error) => console.log('useRoster initial recompute error:', error));
          },
        });
        if (!initialSources.completed) return;
        const fallbackSnap = initialSources.fallback;

        unsubscribers.push(onSnapshot(
          query(
            collection(db, 'shiftEvents'),
            where('employeeIdNormalized', '==', normalizedId),
            where('status', 'in', ACTIVE_EVENT_IMPACT_STATUSES),
            limit(40),
          ),
          (snap) => {
            latestEvents = snap.docs.map((docSnap) => normalizeRosterEventImpact(docSnap.id, docSnap.data()));
            recompute().catch((error) => console.log('useRoster event recompute error:', error));
          },
          (error) => console.log('useRoster event listener error:', error),
        ));
        unsubscribers.push(onSnapshot(
          query(
            collection(db, 'bookings'),
            where('employeeId', '==', String(employeeId || normalizedId).trim()),
            limit(80),
          ),
          (snap) => {
            latestBookingImpacts = snap.docs.flatMap((docSnap) => normalizeBookingLeaveImpacts(docSnap.id, docSnap.data())) as RosterEventImpact[];
            recompute().catch((error) => console.log('useRoster booking recompute error:', error));
          },
          (error) => console.log('useRoster booking listener error:', error),
        ));
        performance.success({ directDocuments: docRefs.length, fallbackRows: fallbackSnap.size });
        performanceSettled = true;
      } catch (error) {
        performance.failure(error);
        performanceSettled = true;
        console.log('useRoster error:', error);
        if (mounted && !hasCachedItems) setItems([]);
      } finally {
        if (!performanceSettled) performance.success();
        if (mounted) setLoading(false);
      }
    }

    loadRoster();
    return () => {
      mounted = false;
      unsubscribers.forEach((unsub) => unsub?.());
      unsubscribers = [];
    };
  }, [includePreviousOperationalDay, normalizedId, scheduleReadEpoch]);

  const summary = useMemo(() => {
    const now = new Date();
    const slots = getRosterOperationalShiftSlots(now);
    const timeline = buildEmployeeScheduleTimeline(items, slots.current.date);
    const todayShift = getTodayDuty(timeline, now);
    const nextShift = getNextDuty(timeline, todayShift, now);
    const nextOff = getNearestLeaveOrOff(timeline, 'OFF', now);
    const nextVacation = getNearestLeaveOrOff(timeline, 'VACATION', now);

    return { todayShift, nextShift, nextOff, nextVacation };
  }, [items]);

  return { loading, items, ...summary };
}
