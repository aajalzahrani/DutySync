import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  where,
} from 'firebase/firestore';
import { db } from './firebaseConfig';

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
  period: number;
  year: number;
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
};

export function normalizeEmployeeId(value: any): string {
  return String(value || '').replace(/[^\d]/g, '').replace(/^0+/, '').trim();
}

export function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function todayIso(): string {
  return toIsoDate(new Date());
}

export function getRosterSourceLabel(rosterType?: RosterType, code?: string): string {
  const value = String(code || '').trim().toUpperCase();
  const match = value.match(/^([DN])(\d+)$/);
  if (match && Number(match[2]) >= 40) return 'ER';
  if (rosterType === 'cc') return 'Critical Care';
  if (rosterType === 'gc') return 'General Care';
  if (rosterType === 'admin') return 'Admin-On Call';
  if (rosterType === 'ambulatory') return 'Ambulatory';
  return 'Roster';
}

export function classifyShift(code: string): ShiftType {
  const value = String(code || '').trim().toUpperCase();

  if (!value || value === 'O' || value === 'OFF') return 'OFF';
  if (['V', 'EF', 'EA', 'ND', 'FD', 'SL'].includes(value)) return 'VACATION';
  if (['DS', 'AD', 'PD'].includes(value)) return 'SUPERVISOR_DAY';
  if (['NS', 'AN', 'PN'].includes(value)) return 'SUPERVISOR_NIGHT';
  if (value === 'D' || /^D\d+$/i.test(value)) return 'DAY_SHIFT';
  if (value === 'N' || /^N\d+$/i.test(value)) return 'NIGHT_SHIFT';
  if (value.startsWith('9')) return 'ADMIN_DAY';
  if (value.startsWith('6')) return 'SHORT_DAY';

  return 'OTHER';
}

export function getShiftTime(code: string): { startTime: string | null; endTime: string | null } {
  const value = String(code || '').trim().toUpperCase();

  if (!value || value === 'O' || value === 'OFF') return { startTime: null, endTime: null };
  if (['DS', 'AD', 'PD'].includes(value)) return { startTime: '07:00', endTime: '19:00' };
  if (['NS', 'AN', 'PN'].includes(value)) return { startTime: '19:00', endTime: '07:00' };
  if (value === 'D' || /^D\d+$/i.test(value)) return { startTime: '07:00', endTime: '19:00' };
  if (value === 'N' || /^N\d+$/i.test(value)) return { startTime: '19:00', endTime: '07:00' };
  if (value.startsWith('9')) return { startTime: '07:00', endTime: '16:00' };
  if (value.startsWith('6')) return { startTime: '10:00', endTime: '16:00' };

  return { startTime: null, endTime: null };
}

export function getShiftLabel(code: string, rosterType: RosterType): string {
  const value = String(code || '').trim().toUpperCase();

  if (!value || value === 'O' || value === 'OFF') return 'Off Duty';

  const supervisorMap: Record<string, string> = {
    DS: 'Day Shift Supervisor',
    AD: 'Adult Day Supervisor',
    PD: 'Pediatric Day Supervisor',
    NS: 'Night Shift Supervisor',
    AN: 'Adult Night Supervisor',
    PN: 'Pediatric Night Supervisor',
  };
  if (supervisorMap[value]) return supervisorMap[value];

  if (['V', 'EF', 'EA', 'ND', 'FD', 'SL', 'ML', 'HL', 'DL', 'BLS', 'ACLS', 'PALS', 'NRP'].includes(value)) {
    const map: Record<string, string> = {
      V: 'Vacation',
      EF: 'Eid AlFitr',
      EA: 'Eid AlAdha',
      ND: 'National Day',
      FD: 'Founding Day',
      SL: 'Sick Leave',
      ML: 'Maternity Leave',
      HL: 'Hajj Leave',
      DL: 'Death Leave',
      BLS: 'BLS',
      ACLS: 'ACLS',
      PALS: 'PALS',
      NRP: 'NRP',
    };

    return `${value} ${map[value]}`;
  }

  const match = value.match(/^([DN])(\d+)$/);

  if (match) {
    const number = Number(match[2]);
    const shiftName = match[1] === 'D' ? 'Day' : 'Night';

    if (number >= 40) return `${value} ER ${shiftName} Coverage`;
    if (rosterType === 'cc') return `${value} Critical Care ${shiftName} Shift`;
    if (rosterType === 'gc') return `${value} General Care ${shiftName} Shift`;
    if (rosterType === 'ambulatory') return `${value} Ambulatory ${shiftName} Shift`;

    return `${value} ${shiftName} Shift`;
  }

  if (value === 'D') {
    if (rosterType === 'cc') return 'D Critical Care Day Shift';
    if (rosterType === 'gc') return 'D General Care Day Shift';
    if (rosterType === 'ambulatory') return 'D Ambulatory Day Shift';
    return 'D Day Shift';
  }

  if (value === 'N') {
    if (rosterType === 'cc') return 'N Critical Care Night Shift';
    if (rosterType === 'gc') return 'N General Care Night Shift';
    if (rosterType === 'ambulatory') return 'N Ambulatory Night Shift';
    return 'N Night Shift';
  }

  if (value.startsWith('9')) return `${value} Admin Day`;
  if (value.startsWith('6')) return `${value} Admin Day`;

  return value;
}

export function getPeriodForDate(dateInput: string | Date): { period: number; year: number; label: string } {
  const date = typeof dateInput === 'string' ? new Date(`${dateInput}T00:00:00`) : dateInput;

  const anchorDate = new Date(2026, 3, 5);
  const anchorPeriod = 3;
  const periodLengthDays = 42;

  const cleanDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const cleanAnchor = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), anchorDate.getDate());

  const diffDays = Math.floor((cleanDate.getTime() - cleanAnchor.getTime()) / 86400000);
  const periodOffset = Math.floor(diffDays / periodLengthDays);
  const absolutePeriod = anchorPeriod + periodOffset;

  let period = ((absolutePeriod - 1) % 9) + 1;
  if (period <= 0) period += 9;

  const periodStart = new Date(anchorDate);
  periodStart.setDate(anchorDate.getDate() + periodOffset * periodLengthDays);

  return { period, year: periodStart.getFullYear(), label: `Period ${period}  ${periodStart.getFullYear()}` };
}

function isVacationCode(code: string) {
  return ['V', 'EF', 'EA', 'ND', 'FD', 'SL'].includes(String(code || '').trim().toUpperCase());
}

function isRealWorkShift(item: RosterItem) {
  return ['DAY_SHIFT', 'NIGHT_SHIFT', 'SHORT_DAY', 'ADMIN_DAY', 'SUPERVISOR_DAY', 'SUPERVISOR_NIGHT'].includes(item.shiftType);
}

function chooseDailyRow(rows: RosterItem[]): RosterItem | null {
  if (!rows.length) return null;

  const work = rows.find(isRealWorkShift);
  if (work) return work;

  const vacation = rows.find((r) => r.shiftType === 'VACATION' || isVacationCode(r.shiftCode));
  if (vacation) return vacation;

  const off = rows.find((r) => r.shiftType === 'OFF' || !r.shiftCode);
  if (off) return off;

  return rows[0];
}

function preferredNextShiftType(now = new Date()): 'NIGHT' | 'DAY' {
  return now.getHours() >= 16 ? 'NIGHT' : 'DAY';
}

function matchesPreferredShift(item: RosterItem, preferred: 'NIGHT' | 'DAY') {
  if (!isRealWorkShift(item)) return false;
  if (preferred === 'NIGHT') return item.shiftType === 'NIGHT_SHIFT' || item.shiftType === 'SUPERVISOR_NIGHT';
  return item.shiftType === 'DAY_SHIFT' || item.shiftType === 'ADMIN_DAY' || item.shiftType === 'SHORT_DAY' || item.shiftType === 'SUPERVISOR_DAY';
}

function rosterPriority(type?: RosterType) {
  if (type === 'admin') return 1;
  if (type === 'cc') return 2;
  if (type === 'gc') return 3;
  if (type === 'ambulatory') return 4;
  return 9;
}

function flattenEmployeeRoster(docData: EmployeeRosterDoc): RosterItem[] {
  const shifts = docData.shifts || {};

  return Object.entries(shifts).map(([date, shift]) => {
    const code = shift.code || '';
    const rosterType = shift.rosterType || docData.rosterType;
    return {
      id: `${docData.rosterType}_${docData.employeeIdNormalized}_${date}`,
      rosterType,
      rosterSource: getRosterSourceLabel(rosterType, code),
      employeeId: docData.employeeId,
      employeeIdNormalized: docData.employeeIdNormalized,
      employeeName: docData.employeeName,
      date,
      shiftCode: code,
      shiftType: shift.type || classifyShift(code),
      shiftLabel: shift.label || getShiftLabel(code, rosterType),
      startTime: shift.startTime ?? null,
      endTime: shift.endTime ?? null,
      period: shift.period || docData.period,
      year: shift.year || docData.year,
      sourceFile: docData.sourceFile || '',
    };
  });
}

export function useRoster(employeeId?: string) {
  const [items, setItems] = useState<RosterItem[]>([]);
  const [loading, setLoading] = useState(true);

  const normalizedId = useMemo(() => normalizeEmployeeId(employeeId), [employeeId]);

  useEffect(() => {
    let mounted = true;

    async function loadRoster() {
      try {
        setLoading(true);

        if (!normalizedId) {
          if (mounted) setItems([]);
          return;
        }

        const today = todayIso();
        const periodInfo = getPeriodForDate(today);
        const rosterTypes: RosterType[] = ['admin', 'cc', 'gc', 'ambulatory'];

        // First read the exact current-period roster documents. This avoids query order/limit issues
        // and guarantees 007838 and 7838 resolve to the same normalized employee roster.
        const directIds = rosterTypes.map((type) => `${type}_${normalizedId}_${periodInfo.year}_p${periodInfo.period}`);
        const directSnaps = await Promise.all(directIds.map((id) => getDoc(doc(db, 'employeeRosters', id))));

        let docs = directSnaps
          .filter((snap) => snap.exists())
          .map((snap) => ({ id: snap.id, ...(snap.data() as EmployeeRosterDoc) }));

        // Fallback for older uploads or adjacent-period records. Keep the limit generous but still bounded.
        if (!docs.length) {
          const q = query(collection(db, 'employeeRosters'), where('employeeIdNormalized', '==', normalizedId), limit(80));
          const snap = await getDocs(q);
          docs = snap.docs.map((d) => ({ id: d.id, ...(d.data() as EmployeeRosterDoc) }));
        }

        const rows = docs
          .flatMap(flattenEmployeeRoster)
          .filter((r) => r.date >= today)
          .sort((a, b) => {
            const dateCompare = a.date.localeCompare(b.date);
            if (dateCompare !== 0) return dateCompare;
            return rosterPriority(a.rosterType) - rosterPriority(b.rosterType);
          });

        if (mounted) setItems(rows);
      } catch (error) {
        console.log('useRoster error:', error);
        if (mounted) setItems([]);
      } finally {
        if (mounted) setLoading(false);
      }
    }

    loadRoster();
    return () => { mounted = false; };
  }, [normalizedId]);

  const summary = useMemo(() => {
    const today = todayIso();
    const byDate: Record<string, RosterItem[]> = {};
    items.forEach((item) => {
      if (!byDate[item.date]) byDate[item.date] = [];
      byDate[item.date].push(item);
    });

    const todayShift = chooseDailyRow(byDate[today] || []);
    const preferred = preferredNextShiftType();
    const dates = Object.keys(byDate).filter((d) => d >= today).sort();

    let nextShift: RosterItem | null = null;
    let nextOff: RosterItem | null = null;
    let nextVacation: RosterItem | null = null;

    for (const d of dates) {
      const daily = chooseDailyRow(byDate[d] || []);
      if (!daily) continue;
      if (!nextShift && matchesPreferredShift(daily, preferred) && !(d === today && daily.id === todayShift?.id)) nextShift = daily;
      if (!nextOff && daily.shiftType === 'OFF') nextOff = daily;
      if (!nextVacation && daily.shiftType === 'VACATION') nextVacation = daily;
      if (nextShift && nextOff && nextVacation) break;
    }

    if (!nextShift) {
      for (const d of dates) {
        const daily = chooseDailyRow(byDate[d] || []);
        if (daily && isRealWorkShift(daily) && !(d === today && daily.id === todayShift?.id)) { nextShift = daily; break; }
      }
    }

    return { todayShift, nextShift, nextOff, nextVacation };
  }, [items]);

  return { loading, items, ...summary };
}
