import type { IsoDate, SchedulingException, SchedulingShift, WorkforceGroup } from './schedulingBusinessTypes';

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.map((item) => String(item || '').trim()).filter(Boolean) : [];
}

export function normalizeSchedulingExceptions(
  employeeRecords: Array<Record<string, any>>,
  codeRecords: Array<Record<string, any>>,
): SchedulingException[] {
  const records: Array<Record<string, any> & { scope: 'employee' | 'code' }> = [
    ...employeeRecords.map((item) => ({ ...item, scope: 'employee' as const })),
    ...codeRecords.map((item) => ({ ...item, scope: 'code' as const })),
  ];
  return records
    .flatMap((record) => {
      if (record.active === false) return [];
      const scope = record.scope === 'code' ? 'code' : 'employee';
      return [{
        exceptionId: String(record.exceptionId || record.id || `${scope}:exception`),
        scope,
        employeeId: record.employeeId == null ? null : String(record.employeeId).trim(),
        codeIds: strings(record.codeIds?.length ? record.codeIds : record.code ? [record.code] : []),
        areaIds: strings(record.areaIds?.length ? record.areaIds : record.area ? [record.area] : []),
        allowedEmployeeIds: strings(record.allowedEmployeeIds),
        allowedWorkforceGroups: strings(record.allowedWorkforceGroups).filter((item) => item === 'CC' || item === 'GC') as WorkforceGroup[],
        requiredGender: record.requiredGender == null ? null : String(record.requiredGender),
        startDate: record.startDate || record.periodStart || null,
        endDate: record.endDate || record.periodEnd || null,
        shift: record.shift === 'Day' || record.shift === 'Night' ? record.shift : 'Both',
        restriction: record.restriction === 'allow_only' ? 'allow_only' : record.severity === 'warn' || record.restriction === 'warn' ? 'warn' : 'prohibit',
        reason: String(record.reason || 'Scheduling restriction'),
        details: String(record.details || ''),
        active: true,
      } as SchedulingException];
    });
}

function applies(exception: SchedulingException, date: IsoDate, shift: SchedulingShift): boolean {
  if (!exception.active) return false;
  if (exception.startDate && date < exception.startDate) return false;
  if (exception.endDate && date > exception.endDate) return false;
  return exception.shift === 'Both' || exception.shift === shift;
}

export function evaluateAssignmentExceptions(input: {
  exceptions: SchedulingException[];
  employeeId: string;
  workforceGroup: WorkforceGroup;
  date: IsoDate;
  shift: SchedulingShift;
  code: string;
  unit: string;
}): { blocked: boolean; warnings: string[]; reason: string | null } {
  const active = input.exceptions.filter((exception) => applies(exception, input.date, input.shift));
  const employeeProhibition = active.find((exception) =>
    exception.scope === 'employee' && exception.employeeId === input.employeeId && exception.restriction === 'prohibit' &&
    (!exception.codeIds.length || exception.codeIds.includes(input.code)) && (!exception.areaIds.length || exception.areaIds.includes(input.unit)));
  if (employeeProhibition) return { blocked: true, warnings: [], reason: employeeProhibition.reason };

  const codeProhibition = active.find((exception) => exception.scope === 'code' && exception.restriction !== 'warn' &&
    (exception.codeIds.includes(input.code) || exception.areaIds.includes(input.unit)) &&
    ((exception.allowedEmployeeIds.length && !exception.allowedEmployeeIds.includes(input.employeeId)) ||
      (exception.allowedWorkforceGroups.length && !exception.allowedWorkforceGroups.includes(input.workforceGroup))));
  if (codeProhibition) return { blocked: true, warnings: [], reason: codeProhibition.reason };

  const warnings = active.filter((exception) => exception.restriction === 'warn' &&
    (!exception.employeeId || exception.employeeId === input.employeeId) &&
    (!exception.codeIds.length || exception.codeIds.includes(input.code)) &&
    (!exception.areaIds.length || exception.areaIds.includes(input.unit))).map((item) => item.reason);
  return { blocked: false, warnings, reason: null };
}
