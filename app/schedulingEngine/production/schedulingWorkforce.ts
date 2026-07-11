import type { ReligionGroup, SchedulingSettings, WorkforceClassification, WorkforceEmployee, WorkforceGroup } from './schedulingBusinessTypes';

export type DirectorySchedulingRecord = {
  id: string;
  employeeId: string;
  employeeName: string;
  workingArea: string;
  religionGroup: ReligionGroup;
  active: boolean;
};

function normalizeArea(value: string): string {
  return String(value || '').toUpperCase().replace(/[()#;,_/\\-]+/g, ' ').replace(/\s+/g, ' ').trim();
}
function aliasMatches(workingArea: string, aliases: string[]): boolean {
  const normalized = normalizeArea(workingArea);
  return aliases.some((alias) => {
    const target = normalizeArea(alias);
    return target.length > 0 && new RegExp(`(^|\\s)${target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$)`).test(normalized);
  });
}

function classifyGroup(workingArea: string, settings: SchedulingSettings): WorkforceGroup | null {
  const cc = aliasMatches(workingArea, settings.ccWorkingAreaAliases);
  const gc = aliasMatches(workingArea, settings.gcWorkingAreaAliases);
  return cc === gc ? null : cc ? 'CC' : 'GC';
}

export function classifySchedulingWorkforce(input: {
  directory: DirectorySchedulingRecord[];
  profiles: Record<string, Record<string, any>>;
  settings: SchedulingSettings;
}): WorkforceClassification {
  const included: WorkforceEmployee[] = [];
  const needsReview: WorkforceClassification['needsReview'] = [];
  const excluded: WorkforceClassification['excluded'] = [];

  input.directory.forEach((employee) => {
    const employeeId = String(employee.employeeId || '').trim();
    if (!employeeId || !employee.active) return;
    const group = classifyGroup(employee.workingArea, input.settings);
    if (!group) {
      const reason = employee.workingArea ? 'Working Area does not resolve uniquely to CC or GC.' : 'Working Area is missing.';
      needsReview.push({ employeeId, employeeName: employee.employeeName, sourceWorkingArea: employee.workingArea, reason });
      excluded.push({ employeeId, employeeName: employee.employeeName, sourceWorkingArea: employee.workingArea, reason: 'Not automatically included in the CC/GC workforce.' });
      return;
    }
    const profile = input.profiles[employeeId] || null;
    included.push({
      employeeId,
      employeeName: employee.employeeName || employeeId,
      workforceGroup: group,
      sourceWorkingArea: employee.workingArea,
      classificationReason: `Working Area matched the ${group} aliases.`,
      religionGroup: employee.religionGroup,
      defaultShift: profile?.defaultShift === 'Day' || profile?.defaultShift === 'Night' ? profile.defaultShift : null,
      scheduleType: String(profile?.scheduleType || '12H'),
      targetHoursOverride: typeof profile?.quota?.targetHoursOverride === 'number' ? profile.quota.targetHoursOverride : null,
      included: true,
      reviewStatus: employee.religionGroup === 'Unknown' && input.settings.ramadanActive ? 'needs_review' : 'ready',
      profile,
    });
  });

  return {
    included: included.sort((a, b) => a.employeeName.localeCompare(b.employeeName)),
    needsReview,
    excluded,
    ccCount: included.filter((item) => item.workforceGroup === 'CC').length,
    gcCount: included.filter((item) => item.workforceGroup === 'GC').length,
  };
}
