import type { EffectiveSetting, ReligionGroup, SchedulingSettings, WorkforceGroup } from './schedulingBusinessTypes';

export const RECOMMENDED_SCHEDULING_SETTINGS: SchedulingSettings = {
  schemaVersion: 2,
  weeklyTargetHours: 48,
  plannedWorkingDays: 5,
  shiftDurationHours: 12,
  muslimWeeklyTargetHours: 48,
  nonMuslimWeeklyTargetHours: 48,
  ramadanWeeklyTargetHours: 36,
  ramadanActive: false,
  workBlockMinimum: 2,
  workBlockMaximum: 4,
  offBlockMinimum: 2,
  periodsBeforeRotation: 2,
  nightToDayRestDays: 3,
  dayToNightRestDays: 2,
  weekendDays: [5, 6],
  targetWeekendScore: 3,
  minimumWeekendScore: 2.5,
  previousWeekendWeight: 0.5,
  codeContinuityWeight: 2,
  fairnessWeight: 1,
  shortageDistribution: 'even',
  crossCoverageMode: 'Minimum Coverage Only',
  ccWorkingAreaAliases: ['CC', 'CRITICAL CARE', 'RESPIRATORY CRITICAL CARE'],
  gcWorkingAreaAliases: ['GC', 'GENERAL CARE', 'RESPIRATORY GENERAL CARE'],
  groupOverrides: {},
  periodOverride: null,
  employeeOverrides: {},
};

function finite(value: unknown, fallback: number): number {
  const next = Number(value);
  return Number.isFinite(next) ? next : fallback;
}
export function normalizeSchedulingSettings(value: Partial<SchedulingSettings> | null | undefined): SchedulingSettings {
  const source = value || {};
  const base = RECOMMENDED_SCHEDULING_SETTINGS;
  return {
    ...base,
    ...source,
    schemaVersion: 2,
    weeklyTargetHours: finite(source.weeklyTargetHours, base.weeklyTargetHours),
    plannedWorkingDays: Math.max(1, finite(source.plannedWorkingDays, base.plannedWorkingDays)),
    shiftDurationHours: Math.max(1, finite(source.shiftDurationHours, base.shiftDurationHours)),
    muslimWeeklyTargetHours: finite(source.muslimWeeklyTargetHours, base.muslimWeeklyTargetHours),
    nonMuslimWeeklyTargetHours: finite(source.nonMuslimWeeklyTargetHours, base.nonMuslimWeeklyTargetHours),
    ramadanWeeklyTargetHours: finite(source.ramadanWeeklyTargetHours, base.ramadanWeeklyTargetHours),
    workBlockMinimum: Math.max(2, Math.round(finite(source.workBlockMinimum, base.workBlockMinimum))),
    workBlockMaximum: Math.max(2, Math.round(finite(source.workBlockMaximum, base.workBlockMaximum))),
    offBlockMinimum: Math.max(2, Math.round(finite(source.offBlockMinimum, base.offBlockMinimum))),
    crossCoverageMode: source.crossCoverageMode === 'Disabled' || source.crossCoverageMode === 'Minimum and Maximum Coverage' ? source.crossCoverageMode : 'Minimum Coverage Only',
    groupOverrides: source.groupOverrides || {},
    periodOverride: source.periodOverride || null,
    employeeOverrides: source.employeeOverrides || {},
    ccWorkingAreaAliases: source.ccWorkingAreaAliases?.length ? source.ccWorkingAreaAliases.map(String) : base.ccWorkingAreaAliases,
    gcWorkingAreaAliases: source.gcWorkingAreaAliases?.length ? source.gcWorkingAreaAliases.map(String) : base.gcWorkingAreaAliases,
  };
}

export function effectiveWeeklyTarget(input: {
  settings: SchedulingSettings;
  employeeId: string;
  workforceGroup: WorkforceGroup;
  religionGroup: ReligionGroup;
}): EffectiveSetting<number> {
  const { settings, employeeId, workforceGroup, religionGroup } = input;
  const employeeValue = settings.employeeOverrides[employeeId]?.weeklyTargetHours;
  if (typeof employeeValue === 'number') return { value: employeeValue, source: 'Employee override' };
  const periodValue = settings.periodOverride?.weeklyTargetHours;
  if (typeof periodValue === 'number') return { value: periodValue, source: 'Period override' };
  const groupValue = settings.groupOverrides[workforceGroup]?.weeklyTargetHours;
  if (typeof groupValue === 'number') return { value: groupValue, source: 'Group override' };
  if (settings.ramadanActive) return { value: settings.ramadanWeeklyTargetHours, source: 'Period override' };
  if (religionGroup === 'Muslim') return { value: settings.muslimWeeklyTargetHours, source: 'Global default' };
  if (religionGroup === 'Non-Muslim') return { value: settings.nonMuslimWeeklyTargetHours, source: 'Global default' };
  return { value: settings.weeklyTargetHours, source: 'Global default' };
}

export function validateSchedulingSettings(settings: SchedulingSettings): string[] {
  const issues: string[] = [];
  if (settings.workBlockMinimum > settings.workBlockMaximum) issues.push('Minimum work block cannot exceed maximum work block.');
  if (settings.shiftDurationHours <= 0) issues.push('Shift duration must be greater than zero.');
  if (settings.plannedWorkingDays < 1 || settings.plannedWorkingDays > 7) issues.push('Planned working days must be between 1 and 7.');
  if (settings.periodsBeforeRotation < 1) issues.push('Day and Night rotation must cover at least one schedule period.');
  return issues;
}
