import { doc, getDoc, serverTimestamp } from 'firebase/firestore';
import { db } from './firebaseConfig';
import { getCurrentPeriod, getPeriodForDate } from './usePeriodCalculation';
import { setDoc } from './viewAs/guardedFirestore';

export type RequestPolicy = {
  dayOffOpen: boolean;
  vacationOpen: boolean;
  dayOffDeadline: string | null;
  vacationDeadline: string | null;
  maxDayOffDays: number;
  appliesToPeriod: number;
  appliesToYear: number;
  updatedAt?: any;
  updatedById?: string;
  updatedByName?: string;
  updatedByRole?: string;
};

export const DEFAULT_MAX_DAY_OFF_DAYS = 4;

export function toIsoDate(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function endOfDayIso(date: Date) {
  return `${toIsoDate(date)}T23:59:59+03:00`;
}

export function getNextPeriodInfo() {
  const current = getCurrentPeriod();
  const nextStart = new Date(current.endDate);
  nextStart.setDate(nextStart.getDate() + 1);
  return getPeriodForDate(nextStart);
}

export function isPastDeadline(deadline?: string | null) {
  if (!deadline) return false;
  const value = new Date(deadline).getTime();
  if (Number.isNaN(value)) return false;
  return Date.now() > value;
}

export function formatPolicyDate(value?: string | null) {
  if (!value) return 'Not set';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export async function getRequestPolicy(): Promise<RequestPolicy> {
  const next = getNextPeriodInfo();
  const snap = await getDoc(doc(db, 'systemSettings', 'requestPolicy'));
  const raw = snap.exists() ? snap.data() : {};

  return {
    dayOffOpen: raw.dayOffOpen === true,
    vacationOpen: raw.vacationOpen === true,
    dayOffDeadline: raw.dayOffDeadline || null,
    vacationDeadline: raw.vacationDeadline || null,
    maxDayOffDays: Number(raw.maxDayOffDays || DEFAULT_MAX_DAY_OFF_DAYS),
    appliesToPeriod: Number(raw.appliesToPeriod || next.period),
    appliesToYear: Number(raw.appliesToYear || next.year),
    updatedAt: raw.updatedAt || null,
    updatedById: raw.updatedById || '',
    updatedByName: raw.updatedByName || '',
    updatedByRole: raw.updatedByRole || '',
  };
}

export async function saveRequestPolicy(policy: Partial<RequestPolicy>, user: any) {
  const next = getNextPeriodInfo();
  await setDoc(
    doc(db, 'systemSettings', 'requestPolicy'),
    {
      appliesToPeriod: policy.appliesToPeriod || next.period,
      appliesToYear: policy.appliesToYear || next.year,
      ...policy,
      updatedAt: serverTimestamp(),
      updatedById: String(user?.id || ''),
      updatedByName: String(user?.fullName || ''),
      updatedByRole: String(user?.role || ''),
    },
    { merge: true }
  );
}
