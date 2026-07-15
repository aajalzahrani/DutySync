import {
  isOrienteeShiftCode,
  normalizeOrienteeAreaKey,
  normalizeOrienteeCode,
} from '../orienteeUtils';
import { isEducation9DCode } from '../scheduleCodeContract';
import { addIsoDateDays } from '../shiftTiming';

export type EducationCalendarContext = Readonly<{
  todayDateKey: string;
  tomorrowDateKey: string;
}>;

export type EducationStaffLike = {
  employeeId?: string;
  employeeIdNormalized?: string;
  employeeName?: string;
  shiftCode?: string;
  date?: string;
  isExcluded?: boolean;
};

export type EducationOrienteeLike = {
  employeeId?: string;
  employeeIdNormalized?: string;
  employeeName?: string;
  orienteeCode?: string;
  shiftCode?: string;
  date?: string;
  sourceRosterType?: string;
  rosterType?: string;
};

export type EducationCoverageDayLike<
  TStaff extends EducationStaffLike = EducationStaffLike,
  TOrientee extends EducationOrienteeLike = EducationOrienteeLike,
> = {
  date?: string;
  coverageStaff?: TStaff[];
  orienteeStaff?: TOrientee[];
};

export type EducationCoverageSelection<
  TDay extends EducationCoverageDayLike<TStaff, TOrientee>,
  TStaff extends EducationStaffLike = EducationStaffLike,
  TOrientee extends EducationOrienteeLike = EducationOrienteeLike,
> = Readonly<{
  dateKey: string;
  coverageDay: TDay | null;
  educationStaff: readonly TStaff[];
  orientees: readonly TOrientee[];
}>;

function normalizeIdentityPart(value: unknown) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function employeeIdentity(value: EducationStaffLike | EducationOrienteeLike, fallback: string) {
  const employeeId = normalizeIdentityPart(value.employeeIdNormalized || value.employeeId);
  if (employeeId) return `id:${employeeId}`;
  const name = normalizeIdentityPart(value.employeeName);
  return name ? `name:${name}:${fallback}` : '';
}

function compareByNameAndId(a: EducationStaffLike | EducationOrienteeLike, b: EducationStaffLike | EducationOrienteeLike) {
  const nameResult = String(a.employeeName || '').localeCompare(String(b.employeeName || ''), 'en');
  if (nameResult) return nameResult;
  return String(a.employeeIdNormalized || a.employeeId || '')
    .localeCompare(String(b.employeeIdNormalized || b.employeeId || ''), 'en', { numeric: true });
}

export function buildEducationCalendarContext(educationCalendarDateKey: string): EducationCalendarContext {
  const todayDateKey = String(educationCalendarDateKey || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(todayDateKey) || addIsoDateDays(todayDateKey, 0) !== todayDateKey) {
    throw new Error(`Invalid Education calendar date: ${todayDateKey}`);
  }
  return Object.freeze({
    todayDateKey,
    tomorrowDateKey: addIsoDateDays(todayDateKey, 1),
  });
}

export function selectUniqueEducationStaff<TStaff extends EducationStaffLike>(
  staff: readonly TStaff[] | null | undefined,
  dateKey?: string,
): readonly TStaff[] {
  const seen = new Set<string>();
  const selected: TStaff[] = [];
  (Array.isArray(staff) ? staff : []).forEach((member) => {
    if (member?.isExcluded || !isEducation9DCode(member?.shiftCode)) return;
    const memberDate = String(member?.date || '').trim();
    if (dateKey && memberDate && memberDate !== dateKey) return;
    const identity = employeeIdentity(member, 'education');
    if (!identity || seen.has(identity)) return;
    seen.add(identity);
    selected.push(member);
  });
  return Object.freeze(selected.sort(compareByNameAndId));
}

export function selectEducationOrienteesForCoverageDay<TOrientee extends EducationOrienteeLike>(
  coverageDay: EducationCoverageDayLike<EducationStaffLike, TOrientee> | null | undefined,
  dateKey: string,
): readonly TOrientee[] {
  if (String(coverageDay?.date || '').trim() !== dateKey) return Object.freeze([] as TOrientee[]);
  const seen = new Set<string>();
  const selected: TOrientee[] = [];
  (Array.isArray(coverageDay?.orienteeStaff) ? coverageDay.orienteeStaff : []).forEach((entry) => {
    const entryDate = String(entry?.date || '').trim();
    if (entryDate && entryDate !== dateKey) return;
    const code = normalizeOrienteeCode(entry?.orienteeCode || entry?.shiftCode);
    if (!isOrienteeShiftCode(code)) return;
    const sourceRoster = normalizeOrienteeAreaKey(entry?.sourceRosterType || entry?.rosterType) || 'unknown';
    const identity = employeeIdentity(entry, sourceRoster);
    if (!identity || seen.has(identity)) return;
    seen.add(identity);
    selected.push(entry);
  });
  return Object.freeze(selected.sort(compareByNameAndId));
}

export function selectEducationCoverageForDate<
  TStaff extends EducationStaffLike,
  TOrientee extends EducationOrienteeLike,
  TDay extends EducationCoverageDayLike<TStaff, TOrientee>,
>(coverageDays: readonly TDay[] | null | undefined, dateKey: string): EducationCoverageSelection<TDay, TStaff, TOrientee> {
  const days = (Array.isArray(coverageDays) ? coverageDays : []) as readonly TDay[];
  const coverageDay: TDay | null = days
    .find((day) => String(day?.date || '').trim() === dateKey) || null;
  return Object.freeze({
    dateKey,
    coverageDay,
    educationStaff: selectUniqueEducationStaff<TStaff>(coverageDay?.coverageStaff, dateKey),
    orientees: selectEducationOrienteesForCoverageDay<TOrientee>(coverageDay, dateKey),
  });
}
