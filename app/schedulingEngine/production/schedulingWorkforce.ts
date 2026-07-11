import { buildEmployeeIdMatcher, employeeIdComparisonKey } from './schedulingEmployeeIdentity';
import type { CrossCoverageEligibility, HomeScheduleArea, OtherPlan, ReligionGroup, SchedulingCategory, SchedulingException, SchedulingSettings, WorkforceClassification, WorkforceEmployee, WorkforceGroup } from './schedulingBusinessTypes';

export type DirectorySchedulingRecord = {
  id: string;
  employeeId: string;
  employeeName: string;
  workingArea: string;
  department: string;
  section: string;
  position: string;
  jobCategory: string;
  gender?: string | null;
  religionGroup: ReligionGroup;
  status: string;
  active: boolean;
  respiratoryHiringDate: string | null;
  lastWorkingDate: string | null;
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

function validIsoDate(value: unknown): string | null {
  const text = String(value || '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const parsed = Date.parse(`${text}T12:00:00Z`);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === text ? text : null;
}

function inclusiveDays(startDate: string, endDate: string): number {
  return Math.floor((Date.parse(`${endDate}T12:00:00Z`) - Date.parse(`${startDate}T12:00:00Z`)) / 86_400_000) + 1;
}

function inclusiveDateRange(startDate: string, endDate: string): string[] {
  const dates: string[] = [];
  for (let time = Date.parse(`${startDate}T12:00:00Z`); time <= Date.parse(`${endDate}T12:00:00Z`); time += 86_400_000) dates.push(new Date(time).toISOString().slice(0, 10));
  return dates;
}

function legacyHomeArea(profile: Record<string, any> | null): HomeScheduleArea {
  if (profile?.homeScheduleArea === 'CC' || profile?.homeScheduleArea === 'GC' || profile?.homeScheduleArea === 'None' || profile?.homeScheduleArea === 'Needs Review') return profile.homeScheduleArea;
  if (profile?.reviewStatus !== 'confirmed') return 'Needs Review';
  if (profile?.homeGroup === 'CC_SHIFTS' || profile?.homeGroup === 'CC') return 'CC';
  if (profile?.homeGroup === 'GC_SHIFTS' || profile?.homeGroup === 'GC') return 'GC';
  if (profile?.homeGroup && profile.homeGroup !== 'UNASSIGNED') return 'None';
  return 'Needs Review';
}

function legacyCategory(profile: Record<string, any> | null): SchedulingCategory {
  const explicit = profile?.schedulingCategory;
  if (['12-Hour Shift Staff', '9-Hour Staff', 'Trainee / Student', 'Special Role', 'Not Scheduled', 'Needs Review'].includes(explicit)) return explicit;
  if (profile?.reviewStatus !== 'confirmed') return 'Needs Review';
  if (profile?.scheduleType === '12H' && (!profile?.role || profile.role === 'Staff')) return '12-Hour Shift Staff';
  if (profile?.scheduleType === '9H') return '9-Hour Staff';
  if (profile?.role && profile.role !== 'Staff' && profile.role !== 'Unknown') return 'Special Role';
  return 'Needs Review';
}

function crossCoverageEligibility(profile: Record<string, any> | null): CrossCoverageEligibility {
  return profile?.crossCoverageEligible === 'Yes' || profile?.crossCoverageEligible === 'No' ? profile.crossCoverageEligible : 'Needs Review';
}

function fullPeriodExclusion(plans: OtherPlan[], employeeId: string, startDate: string, endDate: string): boolean {
  return plans.some((plan) => plan.active && plan.employeeId === employeeId && plan.segments.some((segment) => segment.active && segment.effectType === 'FULL_EXCLUSION' && segment.startDate <= startDate && segment.endDate >= endDate));
}

function fullPeriodEmployeeException(exceptions: SchedulingException[], employeeId: string, startDate: string, endDate: string): boolean {
  const employeeKey = employeeIdComparisonKey(employeeId);
  return exceptions.some((item) => item.active && item.scope === 'employee' && item.restriction === 'prohibit'
    && employeeIdComparisonKey(item.employeeId) === employeeKey
    && item.shift === 'Both' && item.codeIds.length === 0 && item.areaIds.length === 0
    && (!item.startDate || item.startDate <= startDate) && (!item.endDate || item.endDate >= endDate));
}

export function classifySchedulingWorkforce(input: {
  directory: DirectorySchedulingRecord[];
  profiles: Record<string, Record<string, any>>;
  settings: SchedulingSettings;
  startDate: string;
  endDate: string;
  otherPlans?: OtherPlan[];
  exceptions?: SchedulingException[];
}): WorkforceClassification {
  const included: WorkforceEmployee[] = [];
  const needsReview: WorkforceClassification['needsReview'] = [];
  const excluded: WorkforceClassification['excluded'] = [];
  const exclusionCounts: Record<string, number> = {};
  const countExclusion = (reason: string) => { exclusionCounts[reason] = (exclusionCounts[reason] || 0) + 1; };
  const canonicalIds = input.directory.map((item) => String(item.employeeId || '').trim()).filter(Boolean);
  const matchDirectoryId = buildEmployeeIdMatcher(canonicalIds);
  const profileByCanonical = new Map<string, Record<string, any>>();
  Object.entries(input.profiles).forEach(([key, profile]) => {
    const result = matchDirectoryId(profile.employeeId || key);
    if (result.canonicalEmployeeId && !profileByCanonical.has(result.canonicalEmployeeId)) profileByCanonical.set(result.canonicalEmployeeId, profile);
  });
  const comparisonCounts = canonicalIds.reduce((map, id) => { const key = employeeIdComparisonKey(id) || `invalid:${id}`; map.set(key, (map.get(key) || 0) + 1); return map; }, new Map<string, number>());

  input.directory.forEach((employee) => {
    const employeeId = String(employee.employeeId || '').trim();
    const review = (reason: string, category?: SchedulingCategory, homeArea?: HomeScheduleArea) => {
      needsReview.push({ employeeId, employeeName: employee.employeeName, sourceWorkingArea: employee.workingArea, reason, category, homeArea });
      excluded.push({ employeeId, employeeName: employee.employeeName, sourceWorkingArea: employee.workingArea, reason, category, homeArea });
      countExclusion(reason);
    };
    if (!employeeId) { countExclusion('Missing Employee ID'); return; }
    const comparisonKey = employeeIdComparisonKey(employeeId);
    if (!comparisonKey || (comparisonCounts.get(comparisonKey) || 0) > 1) { review('Ambiguous Employee ID'); return; }
    if (!employee.active) { excluded.push({ employeeId, employeeName: employee.employeeName, sourceWorkingArea: employee.workingArea, reason: 'Inactive status' }); countExclusion('Inactive'); return; }
    const profile = profileByCanonical.get(employeeId) || input.profiles[employeeId] || null;
    const homeArea = legacyHomeArea(profile);
    const category = legacyCategory(profile);
    const crossCoverageEligible = crossCoverageEligibility(profile);
    if (homeArea === 'Needs Review') { review('Home Schedule Area needs review.', category, homeArea); return; }
    if (homeArea === 'None') { excluded.push({ employeeId, employeeName: employee.employeeName, sourceWorkingArea: employee.workingArea, reason: 'Home Schedule Area is None.', category, homeArea }); countExclusion('Home Area None'); return; }
    if (category !== '12-Hour Shift Staff') {
      const reason = category === 'Needs Review' ? 'Scheduling Category needs review.' : `${category} is excluded from v1 automatic generation.`;
      if (category === 'Needs Review') review(reason, category, homeArea); else { excluded.push({ employeeId, employeeName: employee.employeeName, sourceWorkingArea: employee.workingArea, reason, category, homeArea }); countExclusion(category); }
      return;
    }
    const crossCoverageNeedsReview = crossCoverageEligible === 'Needs Review';
    if (crossCoverageNeedsReview) needsReview.push({ employeeId, employeeName: employee.employeeName, sourceWorkingArea: employee.workingArea, reason: 'Cross Coverage eligibility needs review; Home Area scheduling remains available.', category, homeArea });
    if (profile?.reviewStatus && profile.reviewStatus !== 'confirmed' && !crossCoverageNeedsReview) { review('Scheduling profile needs confirmation.', category, homeArea); return; }

    const overrideDate = validIsoDate(profile?.firstWorkingDateOverride);
    const hiringDate = validIsoDate(employee.respiratoryHiringDate);
    const firstWorkingDate = overrideDate || hiringDate || input.startDate;
    const dateSource: WorkforceEmployee['employmentDateSource'] = overrideDate ? 'First Working Date Override' : hiringDate ? 'Respiratory Hiring Date' : 'Schedule period start';
    const lastWorkingDate = employee.lastWorkingDate ? validIsoDate(employee.lastWorkingDate) : null;
    if (employee.lastWorkingDate && !lastWorkingDate) { review('Last Working Date is invalid.', category, homeArea); return; }
    if (lastWorkingDate && lastWorkingDate < firstWorkingDate) { review('Last Working Date is before First Working Date.', category, homeArea); return; }
    const activeStart = firstWorkingDate > input.startDate ? firstWorkingDate : input.startDate;
    const activeEnd = lastWorkingDate && lastWorkingDate < input.endDate ? lastWorkingDate : input.endDate;
    if (activeEnd < activeStart) {
      const reason = firstWorkingDate > input.endDate ? 'Before First Working Date' : 'After Last Working Date';
      excluded.push({ employeeId, employeeName: employee.employeeName, sourceWorkingArea: employee.workingArea, reason, category, homeArea }); countExclusion('No period overlap'); return;
    }
    if (fullPeriodExclusion(input.otherPlans || [], employeeId, activeStart, activeEnd)) { excluded.push({ employeeId, employeeName: employee.employeeName, sourceWorkingArea: employee.workingArea, reason: 'Full-period Other Plan exclusion', category, homeArea }); countExclusion('Full-period plan'); return; }
    if (fullPeriodEmployeeException(input.exceptions || [], employeeId, activeStart, activeEnd)) { excluded.push({ employeeId, employeeName: employee.employeeName, sourceWorkingArea: employee.workingArea, reason: 'Full-period employee exception', category, homeArea }); countExclusion('Full-period employee exception'); return; }

    const participation = profile?.periodParticipation || { status: 'Automatic' };
    const participationStatus = participation.status === 'Included' || participation.status === 'Excluded' ? participation.status : 'Automatic';
    let participationExcludedDates: string[] = [];
    let participationExclusionReason: string | null = null;
    if (participationStatus === 'Excluded') {
      const reason = String(participation.reason || '').trim();
      const note = String(participation.note || '').trim();
      const exclusionStart = participation.startDate ? validIsoDate(participation.startDate) : activeStart;
      const exclusionEnd = participation.endDate ? validIsoDate(participation.endDate) : activeEnd;
      if (!reason) { review('Period exclusion reason is required.', category, homeArea); return; }
      if (reason === 'Other' && !note) { review('Other period exclusion requires a note.', category, homeArea); return; }
      if (!exclusionStart || !exclusionEnd || exclusionEnd < exclusionStart) { review('Period exclusion dates are invalid.', category, homeArea); return; }
      const clippedStart = exclusionStart > activeStart ? exclusionStart : activeStart;
      const clippedEnd = exclusionEnd < activeEnd ? exclusionEnd : activeEnd;
      if (clippedStart <= clippedEnd) participationExcludedDates = inclusiveDateRange(clippedStart, clippedEnd);
      participationExclusionReason = reason;
      if (participationExcludedDates.length >= inclusiveDays(activeStart, activeEnd)) {
        excluded.push({ employeeId, employeeName: employee.employeeName, sourceWorkingArea: employee.workingArea, reason: `Period excluded: ${reason}`, category, homeArea });
        countExclusion('Period excluded');
        return;
      }
    }

    const allowedCoverageAreas: WorkforceGroup[] = [];
    if (aliasMatches(employee.workingArea, input.settings.ccWorkingAreaAliases)) allowedCoverageAreas.push('CC');
    if (aliasMatches(employee.workingArea, input.settings.gcWorkingAreaAliases)) allowedCoverageAreas.push('GC');
    if (!allowedCoverageAreas.includes(homeArea)) allowedCoverageAreas.push(homeArea);
    const employmentWarnings = [
      ...(hiringDate || overrideDate ? [] : ['First Working Date uses the schedule start because no hiring date is available.']),
      ...(crossCoverageNeedsReview ? ['Cross Coverage is not approved; Home Area scheduling remains available.'] : []),
    ];
    included.push({
      employeeId, employeeName: employee.employeeName || employeeId, workforceGroup: homeArea, homeArea,
      sourceWorkingArea: employee.workingArea, classificationReason: `Confirmed Home Schedule Area is ${homeArea}.`, religionGroup: employee.religionGroup, gender: employee.gender || null,
      qualifications: Array.isArray(profile?.qualifications) ? profile.qualifications.map(String) : [], patientAgeGroups: Array.isArray(profile?.patientAgeGroups) ? profile.patientAgeGroups.map(String) : [],
      defaultShift: profile?.defaultShift === 'Day' || profile?.defaultShift === 'Night' ? profile.defaultShift : null,
      scheduleType: String(profile?.scheduleType || '12H'), schedulingCategory: category, crossCoverageEligible, allowedCoverageAreas,
      effectiveFirstWorkingDate: firstWorkingDate, lastWorkingDate, activeStart, activeEnd, activeCalendarDays: inclusiveDays(activeStart, activeEnd), participationStatus, participationExcludedDates, participationExclusionReason, employmentDateSource: dateSource, employmentWarnings,
      targetHoursOverride: typeof profile?.quota?.targetHoursOverride === 'number' ? profile.quota.targetHoursOverride : null,
      included: true, reviewStatus: crossCoverageNeedsReview || employee.religionGroup === 'Unknown' && input.settings.ramadanActive ? 'needs_review' : 'ready', profile,
    });
  });

  return {
    included: included.sort((a, b) => a.employeeName.localeCompare(b.employeeName)), needsReview, excluded,
    ccCount: included.filter((item) => item.homeArea === 'CC').length,
    gcCount: included.filter((item) => item.homeArea === 'GC').length,
    exclusionCounts,
    startingDuringPeriod: included.filter((item) => item.activeStart > input.startDate).length,
    leavingDuringPeriod: included.filter((item) => item.activeEnd < input.endDate).length,
    crossCoverageEligibleCount: included.filter((item) => item.crossCoverageEligible === 'Yes').length,
  };
}
