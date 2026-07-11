import type { CodeCatalogEntry, PreviousEmployeeContext, PreviousScheduleContext, ScheduleAssignment, SchedulingShift } from './schedulingBusinessTypes';

function normalizedMatchKey(value: unknown): string {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  const compact = raw.replace(/\s+/g, '');
  return /^\d+$/.test(compact) ? String(Number(compact)) : compact.toUpperCase();
}

function shiftFromCode(value: unknown): SchedulingShift | null {
  const code = String(value || '').trim().toUpperCase();
  return code.startsWith('D') ? 'Day' : code.startsWith('N') ? 'Night' : null;
}

function dateHeader(value: string): string {
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString().slice(0, 10) : '';
}

function buildEmployeeContext(employeeId: string, rows: Array<{ date: string; code: string }>): PreviousEmployeeContext {
  const sorted = rows.filter((item) => item.date).sort((a, b) => a.date.localeCompare(b.date));
  const last = sorted[sorted.length - 1];
  let trailingWorkDays = 0;
  let trailingOffDays = 0;
  for (let index = sorted.length - 1; index >= 0; index -= 1) {
    const isOff = !shiftFromCode(sorted[index].code);
    if (index === sorted.length - 1) isOff ? trailingOffDays++ : trailingWorkDays++;
    else if ((trailingOffDays > 0) === isOff) isOff ? trailingOffDays++ : trailingWorkDays++;
    else break;
  }
  const lastShift = shiftFromCode(last?.code);
  return { employeeId, lastShift, lastCode: lastShift ? String(last.code).toUpperCase() : null, trailingWorkDays, trailingOffDays, consecutiveDayPeriods: lastShift === 'Day' ? 1 : 0, consecutiveNightPeriods: lastShift === 'Night' ? 1 : 0, previousWeekendScore: 0, expectedNextShift: lastShift };
}

export function parsePreviousScheduleRows(input: { rows: Array<Record<string, unknown>>; workforceEmployeeIds: string[]; sourceLabel: string }): PreviousScheduleContext {
  const workforceMap = new Map(input.workforceEmployeeIds.map((id) => [normalizedMatchKey(id), id]));
  const byEmployee = new Map<string, Array<{ date: string; code: string }>>();
  const unresolved = new Set<string>();
  input.rows.forEach((row) => {
    const rawId = row.employeeId ?? row['Employee ID'] ?? row['EmployeeId'] ?? row['Staff ID'];
    const matchedId = workforceMap.get(normalizedMatchKey(rawId));
    if (!matchedId) { if (String(rawId || '').trim()) unresolved.add(String(rawId)); return; }
    const verticalDate = String(row.date ?? row.Date ?? '').slice(0, 10);
    const verticalCode = String(row.code ?? row.Code ?? row.assignment ?? '').trim();
    const target = byEmployee.get(matchedId) || [];
    if (verticalDate && verticalCode) target.push({ date: verticalDate, code: verticalCode });
    Object.entries(row).forEach(([key, value]) => {
      const date = dateHeader(key);
      if (date && String(value || '').trim()) target.push({ date, code: String(value) });
    });
    byEmployee.set(matchedId, target);
  });
  const employees: Record<string, PreviousEmployeeContext> = {};
  byEmployee.forEach((rows, employeeId) => { employees[employeeId] = buildEmployeeContext(employeeId, rows); });
  return { source: 'excel', sourceLabel: input.sourceLabel, employees, unresolvedEmployeeIds: [...unresolved], connectedAt: new Date().toISOString() };
}

export function previousContextFromActiveSchedule(assignments: ScheduleAssignment[], workforceEmployeeIds: string[], sourceLabel: string): PreviousScheduleContext {
  const rows = assignments.map((item) => ({ employeeId: item.employeeId, date: item.date, code: item.code }));
  return { ...parsePreviousScheduleRows({ rows, workforceEmployeeIds, sourceLabel }), source: 'active_schedule' };
}

export function emptyPreviousScheduleContext(): PreviousScheduleContext {
  return { source: 'none', sourceLabel: 'Not connected', employees: {}, unresolvedEmployeeIds: [], connectedAt: null };
}

export function codeEntryForCode(catalog: CodeCatalogEntry[], code: string): CodeCatalogEntry | null {
  const normalized = String(code || '').toUpperCase();
  return catalog.find((item) => item.dayCode === normalized || item.nightCode === normalized) || null;
}
