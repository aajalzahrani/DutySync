import type { EffectiveSetting, ReligionGroup, ResolvedEmployeeSchedulingSettings, SchedulingSettings, WorkforceGroup } from './schedulingBusinessTypes';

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
  areaUnitOverrides: {},
  periodOverride: null,
  employeeOverrides: {},
};

function finite(value: unknown, fallback: number): number {
  const next = Number(value);
  return Number.isFinite(next) ? next : fallback;
}

function activeOverride(value: any, effectiveDate?: string): boolean {
  if (!value || value.active === false) return false;
  if (!effectiveDate) return true;
  const start = String(value.effectiveStartDate || value.startDate || '').slice(0, 10);
  const end = String(value.effectiveEndDate || value.endDate || '').slice(0, 10);
  return (!start || start <= effectiveDate) && (!end || end >= effectiveDate);
}

function provenance(value: any, fallbackId: string) {
  return { sourceId: String(value?.sourceId || value?.overrideId || fallbackId), effectivePeriod: { startDate: value?.effectiveStartDate || value?.startDate || null, endDate: value?.effectiveEndDate || value?.endDate || null } };
}

function areaKeys(value: string | string[] | null | undefined): string[] {
  const values = Array.isArray(value) ? value : value ? [value] : [];
  return [...new Set(values.map((item) => String(item || '').trim()).filter(Boolean))];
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
    workBlockMinimum: Math.min(4, Math.max(2, Math.round(finite(source.workBlockMinimum, base.workBlockMinimum)))),
    workBlockMaximum: Math.min(4, Math.max(2, Math.round(finite(source.workBlockMaximum, base.workBlockMaximum)))),
    offBlockMinimum: Math.max(2, Math.round(finite(source.offBlockMinimum, base.offBlockMinimum))),
    nightToDayRestDays: Math.max(3, Math.round(finite(source.nightToDayRestDays, base.nightToDayRestDays))),
    dayToNightRestDays: Math.max(2, Math.round(finite(source.dayToNightRestDays, base.dayToNightRestDays))),
    crossCoverageMode: source.crossCoverageMode === 'Disabled' || source.crossCoverageMode === 'Minimum and Maximum Coverage' ? source.crossCoverageMode : 'Minimum Coverage Only',
    groupOverrides: source.groupOverrides || {},
    areaUnitOverrides: source.areaUnitOverrides || {},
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
  areaUnitKey?: string | string[] | null;
  effectiveDate?: string;
}): EffectiveSetting<number> {
  const { settings, employeeId, workforceGroup, religionGroup } = input;
  const fallbackPath: EffectiveSetting<number>['fallbackPath'] = ['Employee override', 'Period override', 'Area override', 'Group override', 'Global default'];
  const employeeOverride = settings.employeeOverrides[employeeId];
  const employeeValue = activeOverride(employeeOverride, input.effectiveDate) ? employeeOverride?.weeklyTargetHours : undefined;
  if (typeof employeeValue === 'number') return { value: employeeValue, source: 'Employee override', ...provenance(employeeOverride, employeeId), fallbackPath };
  const periodOverride = settings.periodOverride;
  const periodValue = activeOverride(periodOverride, input.effectiveDate) ? periodOverride?.weeklyTargetHours : undefined;
  if (typeof periodValue === 'number') return { value: periodValue, source: 'Period override', ...provenance(periodOverride, 'selected-period'), fallbackPath };
  for (const areaKey of areaKeys(input.areaUnitKey)) {
    const areaOverride = settings.areaUnitOverrides?.[areaKey];
    const areaValue = activeOverride(areaOverride, input.effectiveDate) ? areaOverride?.weeklyTargetHours : undefined;
    if (typeof areaValue === 'number') return { value: areaValue, source: 'Area override', ...provenance(areaOverride, areaKey), fallbackPath };
  }
  const groupOverride = settings.groupOverrides[workforceGroup];
  const groupValue = activeOverride(groupOverride, input.effectiveDate) ? groupOverride?.weeklyTargetHours : undefined;
  if (typeof groupValue === 'number') return { value: groupValue, source: 'Group override', ...provenance(groupOverride, workforceGroup), fallbackPath };
  if (settings.ramadanActive && religionGroup === 'Muslim') return { value: settings.ramadanWeeklyTargetHours, source: 'Period override', sourceId: 'ramadan-muslim', fallbackPath };
  if (religionGroup === 'Muslim') return { value: settings.muslimWeeklyTargetHours, source: 'Global default', sourceId: 'muslim-target', fallbackPath };
  if (religionGroup === 'Non-Muslim') return { value: settings.nonMuslimWeeklyTargetHours, source: 'Global default', sourceId: 'non-muslim-target', fallbackPath };
  return { value: settings.weeklyTargetHours, source: 'Global default', sourceId: 'unknown-religion-fallback', fallbackPath };
}

export function resolveSchedulingSetting<K extends keyof SchedulingSettings>(input: { settings: SchedulingSettings; key: K; employeeId?: string; workforceGroup?: WorkforceGroup; areaUnitKey?: string | string[]; effectiveDate?: string }): EffectiveSetting<SchedulingSettings[K]> {
  const path: EffectiveSetting<SchedulingSettings[K]>['fallbackPath'] = ['Employee override', 'Period override', 'Area override', 'Group override', 'Global default'];
  const employeeOverride = input.employeeId ? input.settings.employeeOverrides[input.employeeId] : undefined;
  const employee = activeOverride(employeeOverride, input.effectiveDate) ? employeeOverride?.[input.key] : undefined;
  if (employee !== undefined) return { value: employee as SchedulingSettings[K], source: 'Employee override', ...provenance(employeeOverride, input.employeeId || 'employee'), fallbackPath: path };
  const periodOverride = input.settings.periodOverride;
  const period = activeOverride(periodOverride, input.effectiveDate) ? periodOverride?.[input.key] : undefined;
  if (period !== undefined) return { value: period as SchedulingSettings[K], source: 'Period override', ...provenance(periodOverride, 'selected-period'), fallbackPath: path };
  for (const areaKey of areaKeys(input.areaUnitKey)) {
    const areaOverride = input.settings.areaUnitOverrides?.[areaKey];
    const area = activeOverride(areaOverride, input.effectiveDate) ? areaOverride?.[input.key] : undefined;
    if (area !== undefined) return { value: area as SchedulingSettings[K], source: 'Area override', ...provenance(areaOverride, areaKey), fallbackPath: path };
  }
  const groupOverride = input.workforceGroup ? input.settings.groupOverrides[input.workforceGroup] : undefined;
  const group = activeOverride(groupOverride, input.effectiveDate) ? groupOverride?.[input.key] : undefined;
  if (group !== undefined) return { value: group as SchedulingSettings[K], source: 'Group override', ...provenance(groupOverride, input.workforceGroup || 'group'), fallbackPath: path };
  return { value: input.settings[input.key], source: 'Global default', sourceId: 'global', fallbackPath: path };
}

export function resolveEmployeeSchedulingSettings(input: {
  settings: SchedulingSettings;
  employeeId: string;
  workforceGroup: WorkforceGroup;
  unit?: string | null;
  effectiveDate?: string;
}): ResolvedEmployeeSchedulingSettings {
  const areaUnitKey = [input.unit || '', `AREA:${input.workforceGroup}`, input.workforceGroup].filter(Boolean);
  const resolveNumber = <K extends keyof SchedulingSettings>(key: K) => resolveSchedulingSetting({
    settings: input.settings,
    key,
    employeeId: input.employeeId,
    workforceGroup: input.workforceGroup,
    areaUnitKey,
    effectiveDate: input.effectiveDate,
  }) as EffectiveSetting<number>;
  const withValue = (setting: EffectiveSetting<number>, value: number): EffectiveSetting<number> => ({ ...setting, value });
  const plannedWorkingDays = resolveNumber('plannedWorkingDays');
  const shiftDurationHours = resolveNumber('shiftDurationHours');
  const workBlockMinimum = resolveNumber('workBlockMinimum');
  const workBlockMaximum = resolveNumber('workBlockMaximum');
  const offBlockMinimum = resolveNumber('offBlockMinimum');
  const periodsBeforeRotation = resolveNumber('periodsBeforeRotation');
  const nightToDayRestDays = resolveNumber('nightToDayRestDays');
  const dayToNightRestDays = resolveNumber('dayToNightRestDays');
  const safeWorkMinimum = Math.min(4, Math.max(2, Math.round(Number(workBlockMinimum.value) || 2)));
  const safeWorkMaximum = Math.min(4, Math.max(safeWorkMinimum, Math.round(Number(workBlockMaximum.value) || 4)));
  return {
    plannedWorkingDays: withValue(plannedWorkingDays, Math.min(7, Math.max(1, Number(plannedWorkingDays.value) || 5))),
    shiftDurationHours: withValue(shiftDurationHours, Math.max(1, Number(shiftDurationHours.value) || 12)),
    workBlockMinimum: withValue(workBlockMinimum, safeWorkMinimum),
    workBlockMaximum: withValue(workBlockMaximum, safeWorkMaximum),
    offBlockMinimum: withValue(offBlockMinimum, Math.max(2, Math.round(Number(offBlockMinimum.value) || 2))),
    periodsBeforeRotation: withValue(periodsBeforeRotation, Math.max(1, Math.round(Number(periodsBeforeRotation.value) || 1))),
    nightToDayRestDays: withValue(nightToDayRestDays, Math.max(3, Math.round(Number(nightToDayRestDays.value) || 3))),
    dayToNightRestDays: withValue(dayToNightRestDays, Math.max(2, Math.round(Number(dayToNightRestDays.value) || 2))),
    targetWeekendScore: resolveNumber('targetWeekendScore'),
    minimumWeekendScore: resolveNumber('minimumWeekendScore'),
    previousWeekendWeight: resolveNumber('previousWeekendWeight'),
    codeContinuityWeight: resolveNumber('codeContinuityWeight'),
    fairnessWeight: resolveNumber('fairnessWeight'),
  };
}

export function validateSchedulingSettings(settings: SchedulingSettings): string[] {
  const issues: string[] = [];
  if (settings.workBlockMinimum > settings.workBlockMaximum) issues.push('Minimum work block cannot exceed maximum work block.');
  if (settings.shiftDurationHours <= 0) issues.push('Shift duration must be greater than zero.');
  if (settings.plannedWorkingDays < 1 || settings.plannedWorkingDays > 7) issues.push('Planned working days must be between 1 and 7.');
  if (settings.periodsBeforeRotation < 1) issues.push('Day and Night rotation must cover at least one schedule period.');
  return issues;
}
