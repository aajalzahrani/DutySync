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
        requiredQualification: record.requiredQualification == null ? null : String(record.requiredQualification),
        requiredPatientAgeGroup: record.requiredPatientAgeGroup == null ? null : String(record.requiredPatientAgeGroup),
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
  employeeGender?: string | null;
  employeeQualifications?: string[];
  employeePatientAgeGroups?: string[];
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

  const targetsAssignment = (exception: SchedulingException) => exception.scope === 'code'
    && (exception.codeIds.length > 0 || exception.areaIds.length > 0)
    && (!exception.codeIds.length || exception.codeIds.includes(input.code))
    && (!exception.areaIds.length || exception.areaIds.includes(input.unit));
  const normalizedGender = String(input.employeeGender || '').trim().toLowerCase();
  const mandatoryRequirement = active.find((exception) => {
    if (!targetsAssignment(exception) || exception.restriction === 'warn') return false;
    if (exception.requiredGender && normalizedGender !== String(exception.requiredGender).trim().toLowerCase()) return true;
    const qualifications = (input.employeeQualifications || []).map((value) => String(value).trim().toLowerCase());
    if (exception.requiredQualification && !qualifications.includes(String(exception.requiredQualification).trim().toLowerCase())) return true;
    const ageGroups = (input.employeePatientAgeGroups || []).map((value) => String(value).trim().toLowerCase());
    if (exception.requiredPatientAgeGroup && !ageGroups.includes(String(exception.requiredPatientAgeGroup).trim().toLowerCase())) return true;
    return false;
  });
  if (mandatoryRequirement) {
    if (mandatoryRequirement.requiredGender && !normalizedGender) return { blocked: true, warnings: [], reason: `${mandatoryRequirement.reason}: employee gender is not available.` };
    if (mandatoryRequirement.requiredQualification && !(input.employeeQualifications || []).length) return { blocked: true, warnings: [], reason: `${mandatoryRequirement.reason}: required qualification data is not available.` };
    if (mandatoryRequirement.requiredPatientAgeGroup && !(input.employeePatientAgeGroups || []).length) return { blocked: true, warnings: [], reason: `${mandatoryRequirement.reason}: patient age-group eligibility data is not available.` };
    return { blocked: true, warnings: [], reason: mandatoryRequirement.reason };
  }

  const codeProhibition = active.find((exception) => {
    if (!targetsAssignment(exception) || exception.restriction === 'warn') return false;
    const hasEligibilityRule = Boolean(
      exception.requiredGender
      || exception.requiredQualification
      || exception.requiredPatientAgeGroup
      || exception.allowedEmployeeIds.length
      || exception.allowedWorkforceGroups.length,
    );
    if (exception.restriction === 'prohibit' && !hasEligibilityRule) return true;
    if (exception.allowedEmployeeIds.length && !exception.allowedEmployeeIds.includes(input.employeeId)) return true;
    if (exception.allowedWorkforceGroups.length && !exception.allowedWorkforceGroups.includes(input.workforceGroup)) return true;
    return false;
  });
  if (codeProhibition) return { blocked: true, warnings: [], reason: codeProhibition.reason };

  const warnings = active.filter((exception) => exception.restriction === 'warn' &&
    (!exception.employeeId || exception.employeeId === input.employeeId) &&
    (!exception.codeIds.length || exception.codeIds.includes(input.code)) &&
    (!exception.areaIds.length || exception.areaIds.includes(input.unit))).map((item) => item.reason);
  return { blocked: false, warnings, reason: null };
}
