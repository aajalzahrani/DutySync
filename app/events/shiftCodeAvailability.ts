import type { CoverageDay, OnDutyStaffMember } from '../dashboard/coverage/coverageTypes';
import type { EventScheduleContext, EffectiveEmployeeAssignment } from './eventScheduleContext';
import { classifyScheduleCode, getAmbulatoryOperationalAssignments, normalizeScheduleCode } from '../scheduleCodeContract';
import { normalizeEmployeeId } from './eventTypes';
import { buildSupervisorAssignmentTargets } from './operationalCodeCatalog';

export type AssignableShift = 'day' | 'night';
export type ShiftCodeArea = 'cc' | 'gc' | 'er' | 'cctt_bronch' | 'ambulatory';

export type ShiftCodeTarget = {
  key: string;
  area: ShiftCodeArea;
  areaLabel: string;
  code: string;
  shift: AssignableShift;
  label: string;
  kind: 'coverage' | 'supervisor';
};

const AREA_LABELS: Record<ShiftCodeArea, string> = {
  cc: 'Critical Care',
  gc: 'General Care',
  er: 'ER',
  cctt_bronch: 'CCTT + Bronch',
  ambulatory: 'Ambulatory',
};

function codeRange(prefix: 'D' | 'N', start: number, end: number) {
  return Array.from({ length: end - start + 1 }, (_, index) => `${prefix}${start + index}`);
}

export function buildAssignableShiftCodeTargets(shift: AssignableShift, options: Readonly<{ includeSupervisor?: boolean; includeAmbulatoryCodeChange?: boolean }> = {}): ShiftCodeTarget[] {
  const prefix = shift === 'night' ? 'N' : 'D';
  const groups: Array<{ area: ShiftCodeArea; codes: string[] }> = [
    { area: 'cc', codes: codeRange(prefix, 1, 39) },
    { area: 'gc', codes: codeRange(prefix, 1, 30) },
    { area: 'er', codes: [...codeRange(prefix, 40, 45), `${prefix}50`] },
  ];
  const numericTargets = groups.flatMap(({ area, codes }) => codes.map((code) => ({
    key: `${area}|${code}`,
    area,
    areaLabel: AREA_LABELS[area],
    code,
    shift,
    label: code === `${prefix}50` ? `${code} - CCTT + Bronch` : `${code} - ${AREA_LABELS[area]}`,
    kind: 'coverage' as const,
  })));
  const ambulatoryTargets: ShiftCodeTarget[] = options.includeAmbulatoryCodeChange === true && shift === 'day'
    ? getAmbulatoryOperationalAssignments().map((assignment) => ({
        key: `${assignment.area}|${assignment.code}`,
        area: assignment.area,
        areaLabel: AREA_LABELS.ambulatory,
        code: assignment.code,
        shift: 'day',
        label: `${assignment.code} - ${assignment.label}`,
        kind: 'coverage' as const,
      }))
    : [];
  const baseTargets = [...numericTargets, ...ambulatoryTargets];
  if (options.includeSupervisor !== true) return baseTargets;
  const supervisorTargets: ShiftCodeTarget[] = buildSupervisorAssignmentTargets(shift).map((target) => ({
    key: target.key,
    area: target.group,
    areaLabel: `${target.groupLabel} · Supervisor`,
    code: target.code,
    shift,
    label: `${target.code} · ${target.groupLabel}`,
    kind: 'supervisor' as const,
  }));
  return [...baseTargets, ...supervisorTargets];
}

export function shiftCodeAreaLabel(area: string) {
  return AREA_LABELS[area as ShiftCodeArea] || String(area || '').trim() || 'Other';
}

function memberShift(member: OnDutyStaffMember): AssignableShift | '' {
  const explicit = String(member.shift || '').trim().toLowerCase();
  if (explicit === 'day' || explicit === 'night') return explicit;
  const classified = classifyScheduleCode(member.shiftCode, { rosterType: member.rosterType || member.area });
  return classified.shift === 'night' ? 'night' : classified.shift === 'day' ? 'day' : '';
}

function memberArea(member: OnDutyStaffMember): ShiftCodeArea | '' {
  const code = normalizeScheduleCode(member.shiftCode);
  const classified = classifyScheduleCode(code, { rosterType: member.rosterType || member.area });
  if (classified.area === 'cc' || classified.area === 'gc' || classified.area === 'er' || classified.area === 'ambulatory') return classified.area;
  const explicit = String(member.area || member.category || '').trim().toLowerCase();
  if (explicit === 'cctt_bronch' && (code === 'D50' || code === 'N50')) return 'er';
  if (explicit === 'cc' || explicit === 'gc' || explicit === 'er' || explicit === 'cctt_bronch' || explicit === 'ambulatory') return explicit as ShiftCodeArea;
  return '';
}

function usedTargetKeys(day: CoverageDay, shift: AssignableShift, excludedEmployeeId = '') {
  const excluded = normalizeEmployeeId(excludedEmployeeId);
  const list = [
    ...(shift === 'night' ? day.onDutyStaffNight || [] : day.onDutyStaffDay || []),
    ...(day.coverageStaff || []),
  ];
  const used = new Set<string>();
  list.forEach((member) => {
    if (member.isExcluded) return;
    const employeeId = normalizeEmployeeId(member.employeeIdNormalized || member.employeeId);
    if (excluded && employeeId === excluded) return;
    if (memberShift(member) !== shift) return;
    const area = memberArea(member);
    const code = normalizeScheduleCode(member.shiftCode);
    if (!area || !code) return;
    used.add(`${area}|${code}`);
  });
  return used;
}

export function selectAvailableShiftCodeTargets(input: {
  days: readonly CoverageDay[];
  shift: AssignableShift;
  excludedEmployeeId?: string;
  includeSupervisor?: boolean;
  includeAmbulatoryCodeChange?: boolean;
}) {
  const targets = buildAssignableShiftCodeTargets(input.shift, {
    includeSupervisor: input.includeSupervisor === true,
    includeAmbulatoryCodeChange: input.includeAmbulatoryCodeChange === true,
  });
  if (!input.days.length) return [];
  const usedByDay = input.days.map((day) => usedTargetKeys(day, input.shift, input.excludedEmployeeId));
  return targets.filter((target) => usedByDay.every((used) => !used.has(target.key))
    && input.days.every(day => !day.projectionTotalsAuthoritative || !day.availableCodeKeys || day.availableCodeKeys[input.shift].includes(target.key)));
}

export function selectCodeChangeEligibilityAssignments(context: EventScheduleContext | null, dates: string[]) {
  if (!context) return [];
  return dates.map((date) => {
    const base = context.assignments?.[date];
    if (!base) return null;
    if (!base.isWorking) return base;
    const effective = context.effectiveAssignments?.[date];
    if (!effective || effective.isWorking) return base;
    return {
      ...base,
      label: effective.label || base.label,
      isWorking: false,
      isOff: effective.isOff,
      source: effective.source,
    } as EffectiveEmployeeAssignment;
  }).filter(Boolean) as EffectiveEmployeeAssignment[];
}

export function isNoOpCodeChange(assignments: readonly EffectiveEmployeeAssignment[], target: Pick<ShiftCodeTarget, 'area' | 'code'>) {
  if (!assignments.length) return false;
  const targetCode = normalizeScheduleCode(target.code);
  const targetArea = String(target.area || '').trim().toLowerCase();
  return assignments.every((assignment) =>
    normalizeScheduleCode(assignment.code) === targetCode
    && String(assignment.area || '').trim().toLowerCase() === targetArea);
}
