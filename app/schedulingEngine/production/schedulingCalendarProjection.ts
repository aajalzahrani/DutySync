export type SchedulingCalendarPointer = {
  periodId: string;
  activeVersionId?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  status?: string | null;
  inactive?: boolean;
  updatedAt?: any;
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
  if (!period || !employeeId || input.pointer.activeVersionId !== input.version?.versionId) return { items: [], coveredDates: new Set(), activeVersionIds: [], conflicts: [] };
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
