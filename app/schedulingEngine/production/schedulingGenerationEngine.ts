import { evaluateAssignmentExceptions } from './schedulingExceptions';
import { calculateLedgerWeekendFairness, ledgerBlocksAssignment } from './schedulingAvailabilityLedger';
import { dateRange } from './schedulingLeave';
import { planBlocksAssignment } from './schedulingPlans';
import { resolveEmployeeSchedulingSettings } from './schedulingSettings';
import type {
  CodeCatalogEntry,
  DailyCoverageRequirement,
  EmployeeCapacity,
  EmployeeAvailabilityLedger,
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
  availabilityLedgers?: Record<string, EmployeeAvailabilityLedger>;
};

export type ProductionGenerationOutput = {
  assignments: ScheduleAssignment[];
  preCrossCoverageAssignments: ScheduleAssignment[];
  shiftModes: Record<string, SchedulingShift>;
  warnings: string[];
  crossCoverage: { rejectedCandidateReasons: Record<string, number> };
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
    const rules = resolveEmployeeSchedulingSettings({ settings, employeeId: employee.employeeId, workforceGroup: employee.workforceGroup, effectiveDate: employee.activeStart });
    return periods >= rules.periodsBeforeRotation.value ? opposite(context.lastShift) : context.lastShift;
  }
  if (employee.defaultShift) return employee.defaultShift;
  return hash(`${seed}:${employee.employeeId}`) % 2 === 0 ? 'Day' : 'Night';
}

function requiredTransitionRest(employee: WorkforceEmployee, mode: SchedulingShift, previous: PreviousScheduleContext, settings: SchedulingSettings): number {
  const context = previous.employees[employee.employeeId];
  if (!context?.lastShift || context.lastShift === mode) return 0;
  const rules = resolveEmployeeSchedulingSettings({ settings, employeeId: employee.employeeId, workforceGroup: employee.workforceGroup, effectiveDate: employee.activeStart });
  const required = context.lastShift === 'Night' ? rules.nightToDayRestDays.value : rules.dayToNightRestDays.value;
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

function weekendOffScore(workedDates: string[], startDate: string, endDate: string, weekendDays: [number, number], excludedDates: string[] = []): number {
  const worked = new Set(workedDates);
  const excluded = new Set(excludedDates);
  let score = 0;
  for (let time = Date.parse(`${startDate}T00:00:00Z`); time <= Date.parse(`${endDate}T00:00:00Z`); time += 86_400_000) {
    const date = new Date(time);
    if (date.getUTCDay() !== weekendDays[0]) continue;
    const first = date.toISOString().slice(0, 10);
    const second = new Date(time + 86_400_000).toISOString().slice(0, 10);
    if (excluded.has(first) || excluded.has(second)) continue;
    if (!worked.has(first) && !worked.has(second)) score += 1;
    else if (!worked.has(first) || !worked.has(second)) score += 0.5;
  }
  return score;
}

function dayDistance(left: string, right: string): number {
  return Math.round(Math.abs(Date.parse(`${left}T00:00:00Z`) - Date.parse(`${right}T00:00:00Z`)) / 86_400_000);
}

function signedDayDistance(left: string, right: string): number {
  return Math.round((Date.parse(`${right}T00:00:00Z`) - Date.parse(`${left}T00:00:00Z`)) / 86_400_000);
}

function previousBoundaryAllowsBlock(input: ProductionGenerationInput, employee: WorkforceEmployee, dates: string[], minimum: number, maximum: number, offMinimum: number): boolean {
  if (!dates.length) return false;
  const previous = input.previousSchedule.employees[employee.employeeId];
  if (!previous?.finalWorkingDate || previous.trailingWorkDays <= 0) return true;
  const distance = signedDayDistance(previous.finalWorkingDate, dates[0]);
  if (distance <= 0) return false;
  if (distance === 1) {
    const combinedLength = previous.trailingWorkDays + dates.length;
    return combinedLength >= minimum && combinedLength <= maximum;
  }
  const offDays = distance - 1;
  return offDays >= offMinimum;
}

function blockCanFit(existingDates: string[], candidate: string[], offMinimum: number): boolean {
  if (candidate.some((date) => existingDates.includes(date))) return false;
  if (!existingDates.length) return true;
  return candidate.every((date) => existingDates.every((existing) => dayDistance(date, existing) > offMinimum));
}

function availableForBasicBlock(input: ProductionGenerationInput, employee: WorkforceEmployee, mode: SchedulingShift, dates: string[]): boolean {
  const ledger = input.availabilityLedgers?.[employee.employeeId];
  const leave = input.leaveImpacts.find((item) => item.employeeId === employee.employeeId);
  return dates.every((date) => {
    if (ledger && ledgerBlocksAssignment({ ledger, date, shift: mode })) return false;
    if (date < employee.activeStart || date > employee.activeEnd) return false;
    if (employee.participationExcludedDates?.includes(date)) return false;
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
        if (ledgerBlocksAssignment({ ledger: input.availabilityLedgers?.[employee.employeeId], date, shift: mode, code, unit: candidate.unit })) return false;
        if (planBlocksAssignment({ plans: input.otherPlans, employeeId: employee.employeeId, date, shift: mode, code, unit: candidate.unit })) return false;
        return !evaluateAssignmentExceptions({ exceptions: input.exceptions, employeeId: employee.employeeId, employeeGender: employee.gender, employeeQualifications: employee.qualifications, employeePatientAgeGroups: employee.patientAgeGroups, workforceGroup: employee.workforceGroup, date, shift: mode, code, unit: candidate.unit }).blocked;
      });
      if (safe) return { unit: candidate.unit, code };
    }
  }
  return null;
}

function scoreBlock(input: ProductionGenerationInput, employee: WorkforceEmployee, mode: SchedulingShift, dates: string[], existingDates: string[], counts: Map<string, number>): number {
  const rules = resolveEmployeeSchedulingSettings({ settings: input.settings, employeeId: employee.employeeId, workforceGroup: employee.workforceGroup, effectiveDate: dates[0] || input.startDate });
  let score = 0;
  const previousWeekendScore = input.previousSchedule.employees[employee.employeeId]?.previousWeekendScore || 0;
  dates.forEach((date) => {
    input.requirements.filter((item) => item.date === date && item.shift === mode && item.workforceGroup === employee.workforceGroup).forEach((requirement) => {
      const assigned = counts.get(requirementKey(date, mode, employee.workforceGroup, requirement.unit)) || 0;
      if (assigned < requirement.minimum) score += 1000 / Math.max(1, requirement.minimum) + (requirement.minimum - assigned) * 100;
      else if (assigned < requirement.maximum) score += 10;
    });
  });
  const ledger = input.availabilityLedgers?.[employee.employeeId];
  const projectedWeekendScore = ledger
    ? calculateLedgerWeekendFairness({ ledger, workedDates: [...existingDates, ...dates], weekendDays: input.settings.weekendDays }).score
    : weekendOffScore([...existingDates, ...dates], input.startDate, input.endDate, input.settings.weekendDays, employee.participationExcludedDates);
  const fairnessValue = projectedWeekendScore + previousWeekendScore * rules.previousWeekendWeight.value;
  score += fairnessValue * rules.fairnessWeight.value * 120;
  if (projectedWeekendScore < rules.targetWeekendScore.value) score -= (rules.targetWeekendScore.value - projectedWeekendScore) * rules.fairnessWeight.value * 60;
  if (projectedWeekendScore < rules.minimumWeekendScore.value) score -= (rules.minimumWeekendScore.value - projectedWeekendScore) * 240;
  return score + (hash(`${input.seed}:${employee.employeeId}:${dates.join(',')}`) % 1000) / 1_000_000;
}

export function generateProductionSchedule(input: ProductionGenerationInput): ProductionGenerationOutput {
  const allDates = dateRange(input.startDate, input.endDate);
  const assignments: ScheduleAssignment[] = input.lockedAssignments.map((item) => {
    const employee = input.employees.find((candidate) => candidate.employeeId === item.employeeId);
    const homeArea = item.homeArea || employee?.homeArea || item.workforceGroup;
    const assignedArea = item.assignedArea || item.workforceGroup;
    return { ...item, homeArea, assignedArea, workforceGroup: assignedArea, isCrossCoverage: homeArea !== assignedArea, crossCoverageDirection: homeArea !== assignedArea ? `${homeArea} to ${assignedArea}` as ScheduleAssignment['crossCoverageDirection'] : null, source: 'locked', locked: true };
  });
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
    const rules = resolveEmployeeSchedulingSettings({ settings: input.settings, employeeId: employee.employeeId, workforceGroup: employee.workforceGroup, effectiveDate: input.startDate });
    return [{ employee, mode, rules, lengths: blockLengths(target, rules.workBlockMinimum.value, rules.workBlockMaximum.value), existingDates: locked.map((item) => item.date), allowedDates: allDates.slice(requiredTransitionRest(employee, mode, input.previousSchedule, input.settings)).filter((date) => date >= employee.activeStart && date <= employee.activeEnd) }];
  });

  const maximumBlocks = Math.max(0, ...states.map((state) => state.lengths.length));
  for (let blockIndex = 0; blockIndex < maximumBlocks; blockIndex += 1) {
    states.forEach((state) => {
      const length = state.lengths[blockIndex];
      if (!length) return;
      const candidates: Array<{ dates: string[]; score: number }> = [];
      for (let start = 0; start + length <= state.allowedDates.length; start += 1) {
        const candidateDates = state.allowedDates.slice(start, start + length);
        if (!blockCanFit(state.existingDates, candidateDates, state.rules.offBlockMinimum.value)) continue;
        if (!state.existingDates.length && !previousBoundaryAllowsBlock(input, state.employee, candidateDates, state.rules.workBlockMinimum.value, state.rules.workBlockMaximum.value, state.rules.offBlockMinimum.value)) continue;
        if (!availableForBasicBlock(input, state.employee, state.mode, candidateDates)) continue;
        candidates.push({ dates: candidateDates, score: scoreBlock(input, state.employee, state.mode, candidateDates, state.existingDates, counts) });
      }
      candidates.sort((a, b) => b.score - a.score);
      let selected: { dates: string[]; score: number; placement: { unit: string; code: string } } | null = null;
      for (const candidate of candidates) {
        const placement = chooseUnitAndCode(input, state.employee, state.mode, candidate.dates, counts, usedCodes);
        if (!placement) continue;
        const unitRules = resolveEmployeeSchedulingSettings({ settings: input.settings, employeeId: state.employee.employeeId, workforceGroup: state.employee.workforceGroup, unit: placement.unit, effectiveDate: candidate.dates[0] || input.startDate });
        if (candidate.dates.length < unitRules.workBlockMinimum.value || candidate.dates.length > unitRules.workBlockMaximum.value) continue;
        if (!blockCanFit(state.existingDates, candidate.dates, unitRules.offBlockMinimum.value)) continue;
        selected = { ...candidate, placement };
        break;
      }
      if (!selected) { warnings.push(`${state.employee.employeeName} could not receive another valid ${length}-shift block.`); return; }
      const placement = selected.placement;
      selected.dates.forEach((date, dayIndex) => {
        const assignment: ScheduleAssignment = { assignmentId: `generated:${input.seed}:${state.employee.employeeId}:${blockIndex}:${dayIndex}`, date, shift: state.mode, workforceGroup: state.employee.homeArea, homeArea: state.employee.homeArea, assignedArea: state.employee.homeArea, isCrossCoverage: false, crossCoverageDirection: null, crossCoverageReason: null, unit: placement.unit, code: placement.code, employeeId: state.employee.employeeId, employeeName: state.employee.employeeName, source: 'generated', locked: false, overrideReason: null, updatedBy: null, updatedAt: null };
        assignments.push(assignment);
        state.existingDates.push(date);
        const key = requirementKey(date, state.mode, state.employee.workforceGroup, placement.unit);
        counts.set(key, (counts.get(key) || 0) + 1);
        usedCodes.add(`${date}:${state.mode}:${state.employee.workforceGroup}:${placement.code}`);
      });
    });
  }

  const preCrossCoverageAssignments = assignments.map((item) => ({ ...item }));
  const rejectedCandidateReasons: Record<string, number> = {};
  const reject = (reason: string) => { rejectedCandidateReasons[reason] = (rejectedCandidateReasons[reason] || 0) + 1; };
  if (input.settings.crossCoverageMode !== 'Disabled') {
    const targetFor = (requirement: DailyCoverageRequirement) => input.settings.crossCoverageMode === 'Minimum and Maximum Coverage' ? requirement.maximum : requirement.minimum;
    const assignedFor = (requirement: DailyCoverageRequirement) => counts.get(requirementKey(requirement.date, requirement.shift, requirement.workforceGroup, requirement.unit)) || 0;
    const orderedRequirements = [...input.requirements].sort((a, b) => `${a.date}:${a.shift}:${a.workforceGroup}:${a.unit}`.localeCompare(`${b.date}:${b.shift}:${b.workforceGroup}:${b.unit}`));
    orderedRequirements.forEach((requirement) => {
      while (assignedFor(requirement) < targetFor(requirement)) {
        const entries = input.catalog.filter((item) => item.active && item.roleType === 'normal_coverage' && item.workforceGroup === requirement.workforceGroup && item.unit === requirement.unit).sort((a, b) => a.codeNumber - b.codeNumber);
        if (!entries.length) { reject('Receiving Unit has no active code'); break; }
        const candidates = input.employees.flatMap((employee) => {
          if (employee.homeArea === requirement.workforceGroup) return [];
          if (employee.crossCoverageEligible !== 'Yes') { reject('Employee is not approved for Cross Coverage'); return []; }
          if (!employee.allowedCoverageAreas.includes(requirement.workforceGroup)) { reject('Receiving area is not allowed'); return []; }
          const mode = shiftModes[employee.employeeId] || resolvePeriodShiftMode(employee, input.previousSchedule, input.settings, input.seed);
          if (mode !== requirement.shift) { reject('Day or Night mode does not match'); return []; }
          const capacity = input.capacities.find((item) => item.employeeId === employee.employeeId);
          const employeeRows = assignments.filter((item) => item.employeeId === employee.employeeId);
          const remaining = Math.max(0, (capacity?.roundedTargetShifts || 0) - employeeRows.length);
          const rules = resolveEmployeeSchedulingSettings({ settings: input.settings, employeeId: employee.employeeId, workforceGroup: requirement.workforceGroup, unit: requirement.unit, effectiveDate: requirement.date });
          if (remaining < rules.workBlockMinimum.value) { reject('No remaining block-safe capacity'); return []; }
          const sameNeed = orderedRequirements.filter((item) => item.workforceGroup === requirement.workforceGroup && item.shift === requirement.shift && item.unit === requirement.unit && item.date >= requirement.date && assignedFor(item) < targetFor(item));
          let placement: { dates: string[]; code: string } | null = null;
          for (let length = Math.min(rules.workBlockMaximum.value, remaining); length >= rules.workBlockMinimum.value && !placement; length -= 1) {
            const dates = Array.from({ length }, (_, index) => addDaysIso(requirement.date, index));
            if (!dates.every((date) => sameNeed.some((item) => item.date === date))) continue;
            if (!blockCanFit(employeeRows.map((item) => item.date), dates, rules.offBlockMinimum.value)) continue;
            if (!employeeRows.length && !previousBoundaryAllowsBlock(input, employee, dates, rules.workBlockMinimum.value, rules.workBlockMaximum.value, rules.offBlockMinimum.value)) { reject('Previous work block boundary would be exceeded'); continue; }
            if (!availableForBasicBlock(input, employee, mode, dates)) { reject('Leave, plan, or employment date conflict'); continue; }
            for (const entry of entries) {
              const code = mode === 'Day' ? entry.dayCode : entry.nightCode;
              const safe = dates.every((date) => !usedCodes.has(`${date}:${mode}:${requirement.workforceGroup}:${code}`)
                && !ledgerBlocksAssignment({ ledger: input.availabilityLedgers?.[employee.employeeId], date, shift: mode, code, unit: requirement.unit })
                && !planBlocksAssignment({ plans: input.otherPlans, employeeId: employee.employeeId, date, shift: mode, code, unit: requirement.unit })
                && !evaluateAssignmentExceptions({ exceptions: input.exceptions, employeeId: employee.employeeId, employeeGender: employee.gender, employeeQualifications: employee.qualifications, employeePatientAgeGroups: employee.patientAgeGroups, workforceGroup: requirement.workforceGroup, date, shift: mode, code, unit: requirement.unit }).blocked);
              if (safe) { placement = { dates, code }; break; }
            }
          }
          if (!placement) { reject('No valid 2-4 shift Cross Coverage block'); return []; }
          const crossCount = employeeRows.filter((item) => item.isCrossCoverage).length;
          const workloadRatio = employeeRows.length / Math.max(1, capacity?.roundedTargetShifts || 1);
          return [{ employee, mode, placement, score: workloadRatio * 1000 + crossCount * 100 + (hash(`${input.seed}:cross:${employee.employeeId}:${requirement.requirementId}`) % 1000) / 1000 }];
        }).sort((a, b) => a.score - b.score || a.employee.employeeId.localeCompare(b.employee.employeeId));
        const selected = candidates[0];
        if (!selected) {
          const moveCandidates = input.employees.flatMap((employee) => {
            if (employee.homeArea === requirement.workforceGroup || employee.crossCoverageEligible !== 'Yes' || !employee.allowedCoverageAreas.includes(requirement.workforceGroup)) return [];
            const mode = shiftModes[employee.employeeId] || resolvePeriodShiftMode(employee, input.previousSchedule, input.settings, input.seed);
            if (mode !== requirement.shift) return [];
            const employeeRows = assignments.filter((item) => item.employeeId === employee.employeeId && !item.isCrossCoverage && item.source === 'generated' && !item.locked).sort((a, b) => a.date.localeCompare(b.date));
            const blocks: ScheduleAssignment[][] = [];
            employeeRows.forEach((row) => {
              const current = blocks[blocks.length - 1];
              if (current && addDaysIso(current[current.length - 1].date, 1) === row.date) current.push(row); else blocks.push([row]);
            });
            const rules = resolveEmployeeSchedulingSettings({ settings: input.settings, employeeId: employee.employeeId, workforceGroup: requirement.workforceGroup, unit: requirement.unit, effectiveDate: requirement.date });
            const block = blocks.find((rows) => rows.some((row) => row.date === requirement.date)
              && rows.length >= rules.workBlockMinimum.value && rows.length <= rules.workBlockMaximum.value
              && rows.every((row) => {
                const receiving = input.requirements.find((item) => item.date === row.date && item.shift === mode && item.workforceGroup === requirement.workforceGroup && item.unit === requirement.unit);
                const donor = input.requirements.find((item) => item.date === row.date && item.shift === mode && item.workforceGroup === employee.homeArea && item.unit === row.unit);
                return Boolean(receiving && donor && assignedFor(receiving!) < targetFor(receiving!) && assignedFor(donor!) - 1 >= donor!.minimum);
              }));
            if (!block) { reject('Donor minimum would be damaged'); return []; }
            const entry = entries.find((candidate) => {
              const code = mode === 'Day' ? candidate.dayCode : candidate.nightCode;
              return block.every((row) => !usedCodes.has(`${row.date}:${mode}:${requirement.workforceGroup}:${code}`)
                && !ledgerBlocksAssignment({ ledger: input.availabilityLedgers?.[employee.employeeId], date: row.date, shift: mode, code, unit: requirement.unit })
                && !planBlocksAssignment({ plans: input.otherPlans, employeeId: employee.employeeId, date: row.date, shift: mode, code, unit: requirement.unit })
                && !evaluateAssignmentExceptions({ exceptions: input.exceptions, employeeId: employee.employeeId, employeeGender: employee.gender, employeeQualifications: employee.qualifications, employeePatientAgeGroups: employee.patientAgeGroups, workforceGroup: requirement.workforceGroup, date: row.date, shift: mode, code, unit: requirement.unit }).blocked);
            });
            if (!entry) { reject('Receiving Unit or code restriction'); return []; }
            const crossCount = assignments.filter((item) => item.employeeId === employee.employeeId && item.isCrossCoverage).length;
            return [{ employee, mode, block, code: mode === 'Day' ? entry.dayCode : entry.nightCode, score: 10_000 + crossCount * 100 + (hash(`${input.seed}:cross-move:${employee.employeeId}:${requirement.requirementId}`) % 1000) / 1000 }];
          }).sort((a, b) => a.score - b.score || a.employee.employeeId.localeCompare(b.employee.employeeId));
          const moved = moveCandidates[0];
          if (!moved) break;
          moved.block.forEach((row) => {
            const donorKey = requirementKey(row.date, row.shift, moved.employee.homeArea, row.unit);
            counts.set(donorKey, Math.max(0, (counts.get(donorKey) || 0) - 1));
            usedCodes.delete(`${row.date}:${row.shift}:${moved.employee.homeArea}:${row.code}`);
            row.workforceGroup = requirement.workforceGroup;
            row.homeArea = moved.employee.homeArea;
            row.assignedArea = requirement.workforceGroup;
            row.isCrossCoverage = true;
            row.crossCoverageDirection = `${moved.employee.homeArea} to ${requirement.workforceGroup}` as ScheduleAssignment['crossCoverageDirection'];
            row.crossCoverageReason = `Moved without reducing ${moved.employee.homeArea} below minimum coverage`;
            row.unit = requirement.unit;
            row.code = moved.code;
            const receivingKey = requirementKey(row.date, row.shift, requirement.workforceGroup, requirement.unit);
            counts.set(receivingKey, (counts.get(receivingKey) || 0) + 1);
            usedCodes.add(`${row.date}:${row.shift}:${requirement.workforceGroup}:${moved.code}`);
          });
          continue;
        }
        selected.placement.dates.forEach((date, index) => {
          const assignment: ScheduleAssignment = {
            assignmentId: `cross:${input.seed}:${selected.employee.employeeId}:${requirement.requirementId}:${index}`,
            date, shift: selected.mode, workforceGroup: requirement.workforceGroup, homeArea: selected.employee.homeArea, assignedArea: requirement.workforceGroup,
            isCrossCoverage: true, crossCoverageDirection: `${selected.employee.homeArea} to ${requirement.workforceGroup}` as ScheduleAssignment['crossCoverageDirection'],
            crossCoverageReason: `Unresolved ${requirement.workforceGroup} minimum coverage`, unit: requirement.unit, code: selected.placement.code,
            employeeId: selected.employee.employeeId, employeeName: selected.employee.employeeName, source: 'generated', locked: false, overrideReason: null, updatedBy: null, updatedAt: null,
          };
          assignments.push(assignment);
          counts.set(requirementKey(date, selected.mode, requirement.workforceGroup, requirement.unit), (counts.get(requirementKey(date, selected.mode, requirement.workforceGroup, requirement.unit)) || 0) + 1);
          usedCodes.add(`${date}:${selected.mode}:${requirement.workforceGroup}:${selected.placement.code}`);
        });
      }
    });
  }

  return { assignments: assignments.sort((a, b) => `${a.date}:${a.shift}:${a.unit}:${a.code}`.localeCompare(`${b.date}:${b.shift}:${b.unit}:${b.code}`)), preCrossCoverageAssignments, shiftModes, warnings, crossCoverage: { rejectedCandidateReasons } };
}

function addDaysIso(date: string, days: number): string {
  return new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}
