import { evaluateAssignmentExceptions } from './schedulingExceptions';
import { dateRange } from './schedulingLeave';
import { planBlocksAssignment } from './schedulingPlans';
import type {
  CodeCatalogEntry,
  DailyCoverageRequirement,
  EmployeeCapacity,
  LeaveImpact,
  OtherPlan,
  PreviousScheduleContext,
  ScheduleAssignment,
  SchedulingException,
  SchedulingSettings,
  SchedulingShift,
  WorkforceEmployee,
  WorkforceGroup,
} from './schedulingBusinessTypes';

export const PRODUCTION_GENERATOR_VERSION = 'dutysync-production-blocks-v2';

export type ProductionGenerationInput = {
  startDate: string;
  endDate: string;
  seed: string;
  settings: SchedulingSettings;
  employees: WorkforceEmployee[];
  capacities: EmployeeCapacity[];
  requirements: DailyCoverageRequirement[];
  catalog: CodeCatalogEntry[];
  leaveImpacts: LeaveImpact[];
  otherPlans: OtherPlan[];
  exceptions: SchedulingException[];
  previousSchedule: PreviousScheduleContext;
  lockedAssignments: ScheduleAssignment[];
};

export type ProductionGenerationOutput = {
  assignments: ScheduleAssignment[];
  shiftModes: Record<string, SchedulingShift>;
  warnings: string[];
};

function hash(value: string): number {
  let result = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    result ^= value.charCodeAt(index);
    result = Math.imul(result, 16777619);
  }
  return result >>> 0;
}

function opposite(shift: SchedulingShift): SchedulingShift {
  return shift === 'Day' ? 'Night' : 'Day';
}

export function resolvePeriodShiftMode(employee: WorkforceEmployee, previous: PreviousScheduleContext, settings: SchedulingSettings, seed: string): SchedulingShift {
  const context = previous.employees[employee.employeeId];
  if (context?.lastShift) {
    const periods = context.lastShift === 'Day' ? context.consecutiveDayPeriods : context.consecutiveNightPeriods;
    return periods >= settings.periodsBeforeRotation ? opposite(context.lastShift) : context.lastShift;
  }
  if (employee.defaultShift) return employee.defaultShift;
  return hash(`${seed}:${employee.employeeId}`) % 2 === 0 ? 'Day' : 'Night';
}

function requiredTransitionRest(employeeId: string, mode: SchedulingShift, previous: PreviousScheduleContext, settings: SchedulingSettings): number {
  const context = previous.employees[employeeId];
  if (!context?.lastShift || context.lastShift === mode) return 0;
  const required = context.lastShift === 'Night' ? settings.nightToDayRestDays : settings.dayToNightRestDays;
  return Math.max(0, required - context.trailingOffDays);
}

function blockLengths(target: number, minimum: number, maximum: number): number[] {
  const safeTarget = Math.max(0, Math.floor(target));
  if (safeTarget < minimum) return [];
  const result: number[] = [];
  let remaining = safeTarget;
  while (remaining >= minimum) {
    let length = Math.min(maximum, remaining);
    if (remaining - length > 0 && remaining - length < minimum) length -= minimum - (remaining - length);
    if (length < minimum) break;
    result.push(length);
    remaining -= length;
  }
  return result;
}

function requirementKey(date: string, shift: SchedulingShift, group: WorkforceGroup, unit: string): string {
  return `${date}:${shift}:${group}:${unit}`;
}

function weekendOffScore(workedDates: string[], startDate: string, endDate: string, weekendDays: [number, number]): number {
  const worked = new Set(workedDates);
  let score = 0;
  for (let time = Date.parse(`${startDate}T00:00:00Z`); time <= Date.parse(`${endDate}T00:00:00Z`); time += 86_400_000) {
    const date = new Date(time);
    if (date.getUTCDay() !== weekendDays[0]) continue;
    const first = date.toISOString().slice(0, 10);
    const second = new Date(time + 86_400_000).toISOString().slice(0, 10);
    if (!worked.has(first) && !worked.has(second)) score += 1;
    else if (!worked.has(first) || !worked.has(second)) score += 0.5;
  }
  return score;
}

function dayDistance(left: string, right: string): number {
  return Math.round(Math.abs(Date.parse(`${left}T00:00:00Z`) - Date.parse(`${right}T00:00:00Z`)) / 86_400_000);
}

function blockCanFit(existingDates: string[], candidate: string[], offMinimum: number): boolean {
  if (candidate.some((date) => existingDates.includes(date))) return false;
  if (!existingDates.length) return true;
  return candidate.every((date) => existingDates.every((existing) => dayDistance(date, existing) > offMinimum));
}

function availableForBasicBlock(input: ProductionGenerationInput, employee: WorkforceEmployee, mode: SchedulingShift, dates: string[]): boolean {
  const leave = input.leaveImpacts.find((item) => item.employeeId === employee.employeeId);
  return dates.every((date) => {
    if (leave?.dates.includes(date)) return false;
    return !input.otherPlans.some((plan) => plan.active && plan.employeeId === employee.employeeId && plan.segments.some((segment) => segment.active && date >= segment.startDate && date <= segment.endDate && (segment.shift === 'Both' || segment.shift === mode) && (segment.effectType === 'FULL_EXCLUSION' || segment.effectType === 'SHIFT_RESTRICTION')));
  });
}

function chooseUnitAndCode(input: ProductionGenerationInput, employee: WorkforceEmployee, mode: SchedulingShift, dates: string[], counts: Map<string, number>, usedCodes: Set<string>): { unit: string; code: string } | null {
  const catalogByUnit = new Map<string, CodeCatalogEntry[]>();
  input.catalog.filter((item) => item.active && item.roleType === 'normal_coverage' && item.workforceGroup === employee.workforceGroup).forEach((item) => {
    const values = catalogByUnit.get(item.unit) || [];
    values.push(item);
    catalogByUnit.set(item.unit, values);
  });
  const scored = [...catalogByUnit.entries()].map(([unit, entries]) => {
    let score = 0;
    dates.forEach((date) => {
      const requirement = input.requirements.find((item) => item.date === date && item.shift === mode && item.workforceGroup === employee.workforceGroup && item.unit === unit);
      if (!requirement) return;
      const assigned = counts.get(requirementKey(date, mode, employee.workforceGroup, unit)) || 0;
      if (assigned < requirement.minimum) score += 100 + (requirement.minimum - assigned) * 10;
      else if (assigned < requirement.maximum) score += 10;
    });
    return { unit, entries, score };
  }).sort((a, b) => b.score - a.score || hash(`${input.seed}:${employee.employeeId}:${dates[0]}:${a.unit}`) - hash(`${input.seed}:${employee.employeeId}:${dates[0]}:${b.unit}`));

  for (const candidate of scored) {
    if (candidate.score <= 0) continue;
    for (const entry of candidate.entries.sort((a, b) => a.codeNumber - b.codeNumber)) {
      const code = mode === 'Day' ? entry.dayCode : entry.nightCode;
      const safe = dates.every((date) => {
        if (usedCodes.has(`${date}:${mode}:${employee.workforceGroup}:${code}`)) return false;
        if (planBlocksAssignment({ plans: input.otherPlans, employeeId: employee.employeeId, date, shift: mode, code, unit: candidate.unit })) return false;
        return !evaluateAssignmentExceptions({ exceptions: input.exceptions, employeeId: employee.employeeId, workforceGroup: employee.workforceGroup, date, shift: mode, code, unit: candidate.unit }).blocked;
      });
      if (safe) return { unit: candidate.unit, code };
    }
  }
  return null;
}

function scoreBlock(input: ProductionGenerationInput, employee: WorkforceEmployee, mode: SchedulingShift, dates: string[], existingDates: string[], counts: Map<string, number>): number {
  let score = 0;
  const previousWeekendScore = input.previousSchedule.employees[employee.employeeId]?.previousWeekendScore || 0;
  dates.forEach((date) => {
    input.requirements.filter((item) => item.date === date && item.shift === mode && item.workforceGroup === employee.workforceGroup).forEach((requirement) => {
      const assigned = counts.get(requirementKey(date, mode, employee.workforceGroup, requirement.unit)) || 0;
      if (assigned < requirement.minimum) score += 1000 / Math.max(1, requirement.minimum) + (requirement.minimum - assigned) * 100;
      else if (assigned < requirement.maximum) score += 10;
    });
  });
  const projectedWeekendScore = weekendOffScore([...existingDates, ...dates], input.startDate, input.endDate, input.settings.weekendDays);
  const fairnessValue = projectedWeekendScore + previousWeekendScore * input.settings.previousWeekendWeight;
  score += fairnessValue * input.settings.fairnessWeight * 120;
  if (projectedWeekendScore < input.settings.minimumWeekendScore) score -= (input.settings.minimumWeekendScore - projectedWeekendScore) * 240;
  return score + (hash(`${input.seed}:${employee.employeeId}:${dates.join(',')}`) % 1000) / 1_000_000;
}

export function generateProductionSchedule(input: ProductionGenerationInput): ProductionGenerationOutput {
  const allDates = dateRange(input.startDate, input.endDate);
  const assignments: ScheduleAssignment[] = input.lockedAssignments.map((item) => ({ ...item, source: 'locked', locked: true }));
  const counts = new Map<string, number>();
  const usedCodes = new Set<string>();
  assignments.forEach((item) => {
    const key = requirementKey(item.date, item.shift, item.workforceGroup, item.unit);
    counts.set(key, (counts.get(key) || 0) + 1);
    usedCodes.add(`${item.date}:${item.shift}:${item.workforceGroup}:${item.code}`);
  });
  const shiftModes: Record<string, SchedulingShift> = {};
  const warnings: string[] = [];

  const orderedEmployees = [...input.employees].sort((a, b) => hash(`${input.seed}:${a.employeeId}`) - hash(`${input.seed}:${b.employeeId}`));
  const states = orderedEmployees.flatMap((employee) => {
    const capacity = input.capacities.find((item) => item.employeeId === employee.employeeId);
    if (!capacity) return [];
    const mode = resolvePeriodShiftMode(employee, input.previousSchedule, input.settings, input.seed);
    shiftModes[employee.employeeId] = mode;
    const locked = assignments.filter((item) => item.employeeId === employee.employeeId);
    const target = Math.max(0, capacity.roundedTargetShifts - locked.length);
    return [{ employee, mode, lengths: blockLengths(target, input.settings.workBlockMinimum, input.settings.workBlockMaximum), existingDates: locked.map((item) => item.date), allowedDates: allDates.slice(requiredTransitionRest(employee.employeeId, mode, input.previousSchedule, input.settings)) }];
  });

  const maximumBlocks = Math.max(0, ...states.map((state) => state.lengths.length));
  for (let blockIndex = 0; blockIndex < maximumBlocks; blockIndex += 1) {
    states.forEach((state) => {
      const length = state.lengths[blockIndex];
      if (!length) return;
      const candidates: Array<{ dates: string[]; score: number }> = [];
      for (let start = 0; start + length <= state.allowedDates.length; start += 1) {
        const candidateDates = state.allowedDates.slice(start, start + length);
        if (!blockCanFit(state.existingDates, candidateDates, input.settings.offBlockMinimum)) continue;
        if (!availableForBasicBlock(input, state.employee, state.mode, candidateDates)) continue;
        candidates.push({ dates: candidateDates, score: scoreBlock(input, state.employee, state.mode, candidateDates, state.existingDates, counts) });
      }
      candidates.sort((a, b) => b.score - a.score);
      const selected = candidates.find((candidate) => chooseUnitAndCode(input, state.employee, state.mode, candidate.dates, counts, usedCodes));
      if (!selected) { warnings.push(`${state.employee.employeeName} could not receive another valid ${length}-shift block.`); return; }
      const placement = chooseUnitAndCode(input, state.employee, state.mode, selected.dates, counts, usedCodes);
      if (!placement) return;
      selected.dates.forEach((date, dayIndex) => {
        const assignment: ScheduleAssignment = { assignmentId: `generated:${input.seed}:${state.employee.employeeId}:${blockIndex}:${dayIndex}`, date, shift: state.mode, workforceGroup: state.employee.workforceGroup, unit: placement.unit, code: placement.code, employeeId: state.employee.employeeId, employeeName: state.employee.employeeName, source: 'generated', locked: false, overrideReason: null, updatedBy: null, updatedAt: null };
        assignments.push(assignment);
        state.existingDates.push(date);
        const key = requirementKey(date, state.mode, state.employee.workforceGroup, placement.unit);
        counts.set(key, (counts.get(key) || 0) + 1);
        usedCodes.add(`${date}:${state.mode}:${state.employee.workforceGroup}:${placement.code}`);
      });
    });
  }

  return { assignments: assignments.sort((a, b) => `${a.date}:${a.shift}:${a.unit}:${a.code}`.localeCompare(`${b.date}:${b.shift}:${b.unit}:${b.code}`)), shiftModes, warnings };
}
