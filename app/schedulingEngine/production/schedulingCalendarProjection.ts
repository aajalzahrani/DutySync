export type SchedulingCalendarPointer = {
  periodId: string;
  activeVersionId?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  status?: string | null;
  inactive?: boolean;
  updatedAt?: any;
};

export type SchedulingCalendarVersionMetadata = {
  versionId?: string | null;
  status?: string | null;
  publishedAt?: any;
};

export type SchedulingCalendarItem = {
  id?: string;
  employeeId: string;
  employeeIdNormalized?: string;
  employeeName?: string;
  date: string;
  shiftCode: string;
  shiftType: 'OFF' | 'DAY_SHIFT' | 'NIGHT_SHIFT';
  shiftLabel: string;
  startTime?: string | null;
  endTime?: string | null;
  rosterType: 'cc' | 'gc';
  rosterSource?: string;
  sourceDocId?: string;
  homeArea?: 'CC' | 'GC';
  assignedArea?: 'CC' | 'GC';
  isCrossCoverage?: boolean;
};

export type PublishedCalendarProjection = {
  items: SchedulingCalendarItem[];
  coveredDates: Set<string>;
  activeVersionIds: string[];
  conflicts: string[];
};

export function schedulingEmployeeProjectionId(employeeId: string): string {
  return encodeURIComponent(String(employeeId || '').trim()).replace(/\./g, '%2E');
}

function dates(startDate: string, endDate: string): string[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) return [];
  const result: string[] = [];
  for (let time = Date.parse(`${startDate}T12:00:00Z`); time <= Date.parse(`${endDate}T12:00:00Z`); time += 86_400_000) result.push(new Date(time).toISOString().slice(0, 10));
  return result;
}

export function schedulingPointerDates(pointer: SchedulingCalendarPointer): { startDate: string; endDate: string } | null {
  if (pointer.startDate && pointer.endDate) return { startDate: pointer.startDate, endDate: pointer.endDate };
  const match = String(pointer.periodId || '').match(/period_(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})/);
  return match ? { startDate: match[1], endDate: match[2] } : null;
}

function timestamp(value: any): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (value && typeof value.seconds === 'number') return value.seconds * 1_000 + Number(value.nanoseconds || 0) / 1_000_000;
  if (value && typeof value.toMillis === 'function') return Number(value.toMillis()) || 0;
  return 0;
}

/**
 * Canonical active-pointer guard shared by publication reads, Home Calendar,
 * previous-context selection, and rollback validation.
 *
 * Older active pointers may not have an explicit `status`, so missing status is
 * tolerated. Explicitly inactive/superseded/rolled-back pointers are never
 * eligible. When version metadata is supplied, the immutable version must be
 * published and must match the pointer exactly.
 */
export function isSchedulingPointerActive(
  pointer: SchedulingCalendarPointer | null | undefined,
  version?: SchedulingCalendarVersionMetadata | null,
): boolean {
  if (!pointer?.activeVersionId || pointer.inactive === true) return false;
  const pointerStatus = String(pointer.status || '').trim().toLowerCase();
  if (['superseded', 'inactive', 'rolledback', 'rolled_back'].includes(pointerStatus)) return false;
  if (!version) return true;
  if (String(version.versionId || '') !== String(pointer.activeVersionId)) return false;
  return String(version.status || '').trim().toLowerCase() === 'published';
}

export function compareSchedulingPointerCandidates(
  left: { pointer: SchedulingCalendarPointer; version: SchedulingCalendarVersionMetadata },
  right: { pointer: SchedulingCalendarPointer; version: SchedulingCalendarVersionMetadata },
): number {
  const leftActive = isSchedulingPointerActive(left.pointer, left.version) ? 1 : 0;
  const rightActive = isSchedulingPointerActive(right.pointer, right.version) ? 1 : 0;
  return rightActive - leftActive
    || timestamp(right.version.publishedAt) - timestamp(left.version.publishedAt)
    || timestamp(right.pointer.updatedAt) - timestamp(left.pointer.updatedAt)
    || String(right.version.versionId || '').localeCompare(String(left.version.versionId || ''));
}

function numericAlias(value: string): string {
  return /^\d+$/.test(value) ? value.replace(/^0+(?=\d)/, '') : '';
}

function resolveEmployeeId(requestedEmployeeId: string, version: any): string | null {
  const requested = String(requestedEmployeeId || '').trim();
  const workforceIds = Array.isArray(version?.inputSnapshot?.workforce?.included)
    ? version.inputSnapshot.workforce.included.map((item: any) => String(item?.employeeId || '').trim()).filter(Boolean)
    : [...new Set((Array.isArray(version?.assignments) ? version.assignments : []).map((item: any) => String(item?.employeeId || '').trim()).filter(Boolean))];
  if (workforceIds.includes(requested)) return requested;
  const alias = numericAlias(requested);
  const candidates = alias ? workforceIds.filter((employeeId: string) => numericAlias(employeeId) === alias) : [];
  return candidates.length === 1 ? candidates[0] : null;
}

function rosterType(value: any): 'cc' | 'gc' {
  return value === 'GC' || String(value || '').startsWith('GC') ? 'gc' : 'cc';
}

export function buildPublishedScheduleCalendarProjection(input: { requestedEmployeeId: string; pointer: SchedulingCalendarPointer; version: any; visibleStartDate: string; visibleEndDate: string }): PublishedCalendarProjection {
  const period = schedulingPointerDates(input.pointer);
  const employeeId = resolveEmployeeId(input.requestedEmployeeId, input.version);
  if (!period || !employeeId || !isSchedulingPointerActive(input.pointer, input.version)) return { items: [], coveredDates: new Set(), activeVersionIds: [], conflicts: [] };
  const workforceEmployee = input.version?.inputSnapshot?.workforce?.included?.find((item: any) => String(item?.employeeId || '').trim() === employeeId);
  const employeeRosterType = rosterType(workforceEmployee?.workforceGroup);
  const covered = dates(period.startDate, period.endDate).filter((date) => date >= input.visibleStartDate && date <= input.visibleEndDate);
  const assignments = (Array.isArray(input.version.assignments) ? input.version.assignments : []).filter((item: any) => String(item?.employeeId || '').trim() === employeeId && item?.status !== 'removed');
  const byDate = new Map<string, any[]>();
  assignments.forEach((assignment: any) => byDate.set(String(assignment.date), [...(byDate.get(String(assignment.date)) || []), assignment]));
  const conflicts: string[] = [];
  const items = covered.map((date): SchedulingCalendarItem => {
    const rows = byDate.get(date) || [];
    if (rows.length > 1) conflicts.push(date);
    const assignment = rows[0];
    if (!assignment) return { id: `scheduling_${input.version.versionId}_${employeeId}_${date}_off`, employeeId, employeeIdNormalized: employeeId, employeeName: '', date, shiftCode: 'O', shiftType: 'OFF', shiftLabel: 'Off Duty', rosterType: employeeRosterType, rosterSource: 'Published Schedule', sourceDocId: input.version.versionId };
    const shift = assignment.shift === 'Night' ? 'Night' : 'Day';
    const homeArea = rosterType(assignment.homeArea || workforceEmployee?.workforceGroup) === 'gc' ? 'GC' : 'CC';
    const assignedArea = rosterType(assignment.assignedArea || assignment.workforceGroup || assignment.homeGroup) === 'gc' ? 'GC' : 'CC';
    return { id: `scheduling_${input.version.versionId}_${assignment.assignmentId || `${employeeId}_${date}`}`, employeeId, employeeIdNormalized: employeeId, employeeName: String(assignment.employeeName || assignment.displayName || ''), date, shiftCode: String(assignment.code || ''), shiftType: shift === 'Night' ? 'NIGHT_SHIFT' : 'DAY_SHIFT', shiftLabel: `${assignment.isCrossCoverage ? `Cross Coverage ${homeArea} to ${assignedArea}: ` : ''}${assignment.code || shift} - ${assignment.unit || assignment.area || ''}`.trim(), startTime: shift === 'Night' ? '19:00' : '07:00', endTime: shift === 'Night' ? '07:00' : '19:00', rosterType: rosterType(assignment.assignedArea || assignment.workforceGroup || assignment.homeGroup), rosterSource: 'Published Schedule', sourceDocId: input.version.versionId, homeArea, assignedArea, isCrossCoverage: Boolean(assignment.isCrossCoverage) };
  });
  return { items, coveredDates: new Set(covered), activeVersionIds: [input.version.versionId], conflicts };
}

export function mergePublishedScheduleCalendar<T extends { date: string }>(legacyItems: T[], published: PublishedCalendarProjection): Array<T | SchedulingCalendarItem> {
  if (!published.coveredDates.size) return legacyItems;
  return [...legacyItems.filter((item) => !published.coveredDates.has(item.date)), ...published.items].sort((a, b) => a.date.localeCompare(b.date));
}
