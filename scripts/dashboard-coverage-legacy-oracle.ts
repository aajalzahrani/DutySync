import { getCoverageMinimumTotal } from '../app/coverageSettings';
import { createLoadStatsSelection } from '../app/loadStats/loadStatsIdentity';
import { selectExactLoadStats } from '../app/loadStats/loadStatsSelectors';
import type { LoadStatsGroupSummary } from '../app/loadStats/loadStatsTypes';
import { isOrienteeShiftCode } from '../app/orienteeUtils';
import { classifyScheduleCode, isEducation9DCode } from '../app/scheduleCodeContract';
import { selectUniqueEducationStaff } from '../app/dashboard/educationCalendarContext';
import type {
  CoverageDay,
  CoverageShiftBlock,
  CoverageShiftKey,
  DashboardEventImpact,
  OnDutyStaffMember,
  OrienteeDetailRow,
  OrienteeStaffMember,
  SelectedCoverageTile,
  StaffAdjustmentDoc,
} from '../app/dashboard/coverage/coverageTypes';

const ACTIVE_EVENT_IMPACT_STATUSES = [
  'pending_operation_review',
  'approved_schedule_pending_update',
  'pending_line_manager_approval',
  'line_manager_approved',
  'schedule_updated_pending_line_manager_followup',
  'schedule_updated_pending_operation_closure',
  'schedule_updated_pending_line_manager_closure',
  'line_manager_followup_completed',
  'operation_closed',
  'line_manager_closed',
];
const UNAVAILABLE_EVENT_TYPES = new Set(['sick_leave', 'emergency_leave', 'annual_leave', 'death_leave', 'accompany_leave', 'absence']);
const SUPPORT_EVENT_TYPES = new Set(['overtime', 'time_owing']);

function safeNumber(value: any) {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : 0;
}

function sumDocs(docs: readonly any[], keys: string[]) {
  return docs.reduce((total, item) => total + keys.reduce((sum, key) => sum + safeNumber(item?.[key]), 0), 0);
}

function normalizedEmployeeId(value: any) {
  const cleaned = String(value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!cleaned) return '';
  return /^\d+$/.test(cleaned) ? cleaned.replace(/^0+/, '') : cleaned;
}

function staffKey(member: any) {
  const id = normalizedEmployeeId(member?.employeeIdNormalized || member?.employeeId);
  const name = String(member?.employeeName || member?.name || '').trim().toLowerCase().replace(/\s+/g, '_');
  const code = String(member?.shiftCode || '').trim().toUpperCase();
  return [id || name || 'staff', code || 'code'].join('|');
}

function collectOnDutyStaff(docs: readonly any[], shift: CoverageShiftKey) {
  const field = shift === 'night' ? 'onDutyStaffNight' : 'onDutyStaffDay';
  const seen = new Set<string>();
  const staff: OnDutyStaffMember[] = [];
  docs.forEach((coverageDocument) => {
    const list = Array.isArray(coverageDocument?.[field]) ? coverageDocument[field] : [];
    list.forEach((item: any) => {
      const employeeId = String(item?.employeeIdNormalized || item?.employeeId || '').trim();
      const employeeName = String(item?.employeeName || '').trim();
      const area = String(item?.area || '').trim().toLowerCase();
      const shiftCode = String(item?.shiftCode || '').trim();
      if (!employeeName || !area || !shiftCode || isOrienteeShiftCode(shiftCode)) return;
      const key = `${area}|${employeeId || employeeName}|${shiftCode}`;
      if (seen.has(key)) return;
      seen.add(key);
      staff.push({
        employeeId: String(item?.employeeId || '').trim(),
        employeeIdNormalized: employeeId,
        employeeName,
        rosterType: String(item?.rosterType || coverageDocument?.rosterType || '').trim(),
        area,
        areaLabel: area.toUpperCase(),
        category: String(item?.category || area).trim().toLowerCase(),
        categoryLabel: String(item?.categoryLabel || item?.areaLabel || area).trim(),
        shift,
        shiftCode,
        shiftLabel: String(item?.shiftLabel || '').trim(),
        date: String(item?.date || coverageDocument?.date || '').trim(),
      });
    });
  });
  return staff.sort((left, right) => left.employeeName.localeCompare(right.employeeName, 'en'));
}

function collectCoverageStaff(docs: readonly any[]) {
  const seen = new Set<string>();
  const staff: OnDutyStaffMember[] = [];
  docs.forEach((coverageDocument) => {
    const list = Array.isArray(coverageDocument?.coverageStaff) ? coverageDocument.coverageStaff : [];
    list.forEach((item: any) => {
      const employeeId = String(item?.employeeIdNormalized || item?.employeeId || '').trim();
      const employeeName = String(item?.employeeName || '').trim();
      const category = String(item?.category || item?.area || '').trim().toLowerCase();
      const shiftCode = String(item?.shiftCode || '').trim();
      if (!employeeName || !category || !shiftCode || isOrienteeShiftCode(shiftCode)) return;
      const key = `${category}|${employeeId || employeeName}|${shiftCode}`;
      if (seen.has(key)) return;
      seen.add(key);
      staff.push({
        employeeId: String(item?.employeeId || '').trim(),
        employeeIdNormalized: employeeId,
        employeeName,
        rosterType: String(item?.rosterType || coverageDocument?.rosterType || '').trim(),
        area: String(item?.area || category).trim().toLowerCase(),
        areaLabel: String(item?.areaLabel || item?.area || category).trim().toUpperCase(),
        category,
        categoryLabel: String(item?.categoryLabel || category).trim(),
        shift: String(item?.shift || '').trim(),
        shiftCode,
        shiftLabel: String(item?.shiftLabel || '').trim(),
        date: String(item?.date || coverageDocument?.date || '').trim(),
      });
    });
  });
  return staff.sort((left, right) => left.employeeName.localeCompare(right.employeeName, 'en'));
}

function collectOrienteeStaff(docs: readonly any[]) {
  const seen = new Set<string>();
  const staff: OrienteeStaffMember[] = [];
  docs.forEach((coverageDocument) => {
    const list = Array.isArray(coverageDocument?.orienteeStaff) ? coverageDocument.orienteeStaff : [];
    list.forEach((item: any) => {
      const employeeId = String(item?.employeeIdNormalized || item?.employeeId || '').trim();
      const employeeName = String(item?.employeeName || '').trim();
      const orienteeCode = String(item?.orienteeCode || item?.shiftCode || '').trim().toUpperCase();
      if (!employeeName || !orienteeCode) return;
      const key = [employeeId || employeeName, orienteeCode, String(item?.trainerRosterType || item?.targetArea || '').trim().toLowerCase(), String(item?.trainerShift || item?.targetShift || '').trim().toLowerCase()].join('|');
      if (seen.has(key)) return;
      seen.add(key);
      staff.push({
        employeeId: String(item?.employeeId || '').trim(),
        employeeIdNormalized: employeeId,
        employeeName,
        rosterType: String(item?.rosterType || '').trim().toLowerCase(),
        sourceRosterType: String(item?.sourceRosterType || coverageDocument?.rosterType || '').trim().toLowerCase(),
        sourceCoverageDocId: String(item?.sourceCoverageDocId || item?.coverageDocumentId || coverageDocument?.coverageDocumentId || coverageDocument?.id || '').trim(),
        coverageDocumentId: String(item?.coverageDocumentId || item?.sourceCoverageDocId || coverageDocument?.coverageDocumentId || coverageDocument?.id || '').trim(),
        orienteeCode,
        trainerNumber: String(item?.trainerNumber || '').trim(),
        trainerScope: String(item?.trainerScope || '').trim().toLowerCase(),
        trainerRosterType: String(item?.trainerRosterType || '').trim().toLowerCase(),
        trainerShift: String(item?.trainerShift || '').trim().toLowerCase(),
        targetArea: String(item?.targetArea || '').trim().toLowerCase(),
        targetShift: String(item?.targetShift || '').trim().toLowerCase(),
        sourceShift: String(item?.sourceShift || item?.shift || coverageDocument?.shift || '').trim().toLowerCase(),
        date: String(item?.date || coverageDocument?.date || '').trim(),
        sourceSheetName: String(item?.sourceSheetName || '').trim(),
        derivedTargetTrainerCode: String(item?.derivedTargetTrainerCode || '').trim().toUpperCase(),
        targetResolutionType: String(item?.targetResolutionType || '').trim(),
        specialTargetCode: String(item?.specialTargetCode || '').trim().toUpperCase(),
        orienteeMetadataNumber: String(item?.orienteeMetadataNumber || '').trim(),
        targetCategory: String(item?.targetCategory || '').trim(),
        targetDurationHours: item?.targetDurationHours == null || item?.targetDurationHours === '' ? null : Number.isFinite(Number(item.targetDurationHours)) ? Number(item.targetDurationHours) : null,
        orienteeUnassigned: item?.orienteeUnassigned === true,
        shiftCode: String(item?.shiftCode || '').trim(),
        shiftLabel: String(item?.shiftLabel || '').trim(),
      });
    });
  });
  return staff.sort((left, right) => left.employeeName.localeCompare(right.employeeName, 'en'));
}

export function legacyBuildCoverageDay(input: {
  date: string;
  docs: readonly any[];
  forcedShift?: 'DAY' | 'NIGHT';
  currentSlot: { date: string; shift: 'DAY' | 'NIGHT' };
}): CoverageDay {
  const activeShift = input.forcedShift ? input.forcedShift.toLowerCase() as CoverageShiftKey : input.date === input.currentSlot.date ? (input.currentSlot.shift === 'NIGHT' ? 'night' : 'day') : 'day';
  const ccDay = sumDocs(input.docs, ['ccDay']);
  const ccNight = sumDocs(input.docs, ['ccNight']);
  const gcDay = sumDocs(input.docs, ['gcDay']);
  const gcNight = sumDocs(input.docs, ['gcNight']);
  const erDay = sumDocs(input.docs, ['erDay']);
  const erNight = sumDocs(input.docs, ['erNight']);
  return {
    date: input.date, activeShift, ccDay, ccNight, gcDay, gcNight, erDay, erNight,
    dayShift: ccDay + gcDay + erDay,
    nightShift: ccNight + gcNight + erNight,
    activePftClinic: sumDocs(input.docs, ['activePftClinic']),
    activePrClinic: sumDocs(input.docs, ['activePrClinic']),
    activeBronchoscopyClinic: sumDocs(input.docs, ['activeBronchoscopyClinic']),
    activeAmbulatoryClinic: sumDocs(input.docs, ['activeAmbulatoryClinic']),
    racdCoordinator: sumDocs(input.docs, ['racdCoordinator']),
    educator9D: sumDocs(input.docs, ['educator9D']),
    ccStaff: activeShift === 'night' ? ccNight : ccDay,
    gcStaff: activeShift === 'night' ? gcNight : gcDay,
    erStaff: activeShift === 'night' ? erNight : erDay,
    onDutyStaffDay: collectOnDutyStaff(input.docs, 'day'),
    onDutyStaffNight: collectOnDutyStaff(input.docs, 'night'),
    coverageStaff: collectCoverageStaff(input.docs),
    orienteeStaff: collectOrienteeStaff(input.docs),
  };
}

function countArea(list: readonly OnDutyStaffMember[], area: string) {
  return list.filter((member) => String(member.area || '').toLowerCase() === area && !member.isExcluded).length;
}

function countCoverageArea(list: readonly OnDutyStaffMember[], category: string) {
  const target = String(category || '').toLowerCase();
  return list.filter((member) => String(member.category || member.area || '').toLowerCase() === target && !member.isExcluded).length;
}

function recalculate(day: CoverageDay): CoverageDay {
  const ccDay = countArea(day.onDutyStaffDay, 'cc');
  const ccNight = countArea(day.onDutyStaffNight, 'cc');
  const gcDay = countArea(day.onDutyStaffDay, 'gc');
  const gcNight = countArea(day.onDutyStaffNight, 'gc');
  const erDay = countArea(day.onDutyStaffDay, 'er');
  const erNight = countArea(day.onDutyStaffNight, 'er');
  return {
    ...day, ccDay, ccNight, gcDay, gcNight, erDay, erNight,
    dayShift: ccDay + gcDay + erDay,
    nightShift: ccNight + gcNight + erNight,
    ccStaff: day.activeShift === 'night' ? ccNight : ccDay,
    gcStaff: day.activeShift === 'night' ? gcNight : gcDay,
    erStaff: day.activeShift === 'night' ? erNight : erDay,
    activePftClinic: countCoverageArea(day.coverageStaff, 'pft'),
    activePrClinic: countCoverageArea(day.coverageStaff, 'pr'),
    activeBronchoscopyClinic: countCoverageArea(day.coverageStaff, 'bronchoscopy'),
    activeAmbulatoryClinic: countCoverageArea(day.coverageStaff, 'ambulatory'),
    educator9D: selectUniqueEducationStaff(day.coverageStaff).length,
  };
}

function eventApplies(event: DashboardEventImpact, date: string) {
  if (!ACTIVE_EVENT_IMPACT_STATUSES.includes(event.status)) return false;
  if (event.affectedDates.includes(date)) return true;
  return !!event.startDate && !!event.endDate && event.startDate <= date && event.endDate >= date;
}

function eventShift(value: any): CoverageShiftKey | '' {
  const shift = String(value || '').trim().toLowerCase();
  if (shift === 'night' || shift === 'n') return 'night';
  if (shift === 'day' || shift === 'd') return 'day';
  return '';
}

function eventMatches(member: OnDutyStaffMember, event: DashboardEventImpact) {
  const eventId = event.employeeIdNormalized || normalizedEmployeeId(event.employeeId);
  const memberId = normalizedEmployeeId(member.employeeIdNormalized || member.employeeId);
  if (eventId && memberId && eventId === memberId) return true;
  if (eventId) return false;
  const eventCode = String(event.originalShiftCode || '').trim().toUpperCase();
  return !!eventCode && String(member.shiftCode || '').trim().toUpperCase() === eventCode;
}

function removeMember(list: OnDutyStaffMember[], event: DashboardEventImpact) {
  const index = list.findIndex((member) => eventMatches(member, event));
  if (index >= 0) list.splice(index, 1);
}

function takeMember(list: OnDutyStaffMember[], event: DashboardEventImpact) {
  const index = list.findIndex((member) => eventMatches(member, event));
  if (index < 0) return null;
  const [member] = list.splice(index, 1);
  return member;
}

function eventArea(value: any) {
  const area = String(value || '').trim().toLowerCase();
  if (area === 'critical_care') return 'cc';
  if (area === 'general_care') return 'gc';
  if (area === 'clinic') return 'ambulatory';
  return area;
}

function inferArea(code: any, fallback: string) {
  const base = eventArea(fallback);
  const result = classifyScheduleCode(code, { rosterType: base });
  return ['cc', 'gc', 'er', 'ambulatory', 'education'].includes(String(result.area || '')) ? result.area || base || '' : base || '';
}

function clinicArea(area: string) {
  return ['pft', 'pr', 'bronchoscopy', 'ambulatory', 'educator9d', 'education'].includes(String(area || '').toLowerCase());
}

function deduplicate(staff: OnDutyStaffMember[]) {
  const seen = new Set<string>();
  return staff.filter((member) => {
    const key = staffKey(member);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function sorted(staff: OnDutyStaffMember[]) {
  return [...staff].sort((left, right) => left.employeeName.localeCompare(right.employeeName, 'en'));
}

export function legacyApplyEventImpacts(day: CoverageDay, events: readonly DashboardEventImpact[]) {
  if (!events.length) return { ...day };
  const dayStaff = [...day.onDutyStaffDay];
  const nightStaff = [...day.onDutyStaffNight];
  const coverageStaff = [...day.coverageStaff];
  const consumed = new Set<string>();
  events.forEach((event) => {
    if (!eventApplies(event, day.date)) return;
    const shift = eventShift(event.shift);
    if (!shift && (SUPPORT_EVENT_TYPES.has(event.eventType) || event.eventType === 'code_change')) return;
    if (UNAVAILABLE_EVENT_TYPES.has(event.eventType)) {
      const id = event.employeeIdNormalized || normalizedEmployeeId(event.employeeId);
      const code = String(event.originalShiftCode || event.code || '').trim().toUpperCase();
      const key = `${day.date}|${shift || 'any'}|${id || code || event.id}`;
      if (consumed.has(key)) return;
      consumed.add(key);
      if (shift === 'night') removeMember(nightStaff, event);
      else if (shift === 'day') removeMember(dayStaff, event);
      else { removeMember(dayStaff, event); removeMember(nightStaff, event); }
      removeMember(coverageStaff, event);
      return;
    }
    if (event.eventType === 'code_change') {
      const sourceList = shift === 'night' ? nightStaff : dayStaff;
      const member = takeMember(sourceList, event) || takeMember(coverageStaff, event);
      if (!member) return;
      const nextCode = event.newShiftCode || event.code || member.shiftCode;
      const nextArea = event.area || inferArea(nextCode, member.area);
      const updated: OnDutyStaffMember = { ...member, area: nextArea, areaLabel: nextArea.toUpperCase(), category: clinicArea(nextArea) ? nextArea : member.category, categoryLabel: clinicArea(nextArea) ? nextArea.toUpperCase() : member.categoryLabel, shift, shiftCode: nextCode, shiftLabel: `${nextCode} ${event.eventTypeLabel || 'Code Change'}`.trim() };
      (clinicArea(nextArea) ? coverageStaff : sourceList).push(updated);
      return;
    }
    if (SUPPORT_EVENT_TYPES.has(event.eventType)) {
      const nextArea = event.area || inferArea(event.code, '');
      if (!nextArea) return;
      const member: OnDutyStaffMember = { employeeId: event.employeeId || event.employeeIdNormalized, employeeIdNormalized: event.employeeIdNormalized || normalizedEmployeeId(event.employeeId), employeeName: event.employeeName || 'Employee', rosterType: 'event', area: nextArea, areaLabel: nextArea.toUpperCase(), category: clinicArea(nextArea) ? nextArea : undefined, categoryLabel: clinicArea(nextArea) ? nextArea.toUpperCase() : undefined, shift, shiftCode: event.code || event.eventTypeLabel, shiftLabel: event.eventTypeLabel, adjustmentStatus: 'manual' };
      (clinicArea(nextArea) ? coverageStaff : (shift === 'night' ? nightStaff : dayStaff)).push(member);
    }
  });
  return recalculate({ ...day, onDutyStaffDay: sorted(deduplicate(dayStaff)), onDutyStaffNight: sorted(deduplicate(nightStaff)), coverageStaff: sorted(deduplicate(coverageStaff)) });
}

const LEGACY_ADJUSTMENT_AREAS = ['cc', 'gc', 'er', 'pft', 'pr', 'bronchoscopy', 'ambulatory', 'education'];
const LEGACY_ADJUSTMENT_LABELS: Record<string, string> = {
  cc: 'CC',
  gc: 'GC',
  er: 'ER',
  pft: 'PFT Clinic',
  pr: 'PR Clinic',
  bronchoscopy: 'Bronchoscopy Clinic',
  ambulatory: 'Ambulatory Clinic',
  education: 'Education',
};

function legacyAdjustmentMember(value: any, area: string, shift: string): OnDutyStaffMember {
  const normalizedArea = String(area || value?.area || value?.category || '').toLowerCase();
  return {
    employeeId: String(value?.employeeId || '').trim(),
    employeeIdNormalized: normalizedEmployeeId(value?.employeeIdNormalized || value?.employeeId),
    employeeName: String(value?.employeeName || value?.name || 'Manual staff').trim(),
    area: normalizedArea,
    areaLabel: LEGACY_ADJUSTMENT_LABELS[normalizedArea] || normalizedArea.toUpperCase(),
    shift,
    shiftCode: String(value?.shiftCode || 'MANUAL').trim(),
    shiftLabel: String(value?.shiftLabel || 'Manual adjustment').trim(),
    isExcluded: value?.isExcluded === true,
    adjustmentStatus: value?.adjustmentStatus,
  };
}

function legacyCoverageAdjustmentMember(value: any, category: string): OnDutyStaffMember {
  const normalizedCategory = String(category || value?.category || value?.area || '').toLowerCase();
  return {
    employeeId: String(value?.employeeId || '').trim(),
    employeeIdNormalized: normalizedEmployeeId(value?.employeeIdNormalized || value?.employeeId),
    employeeName: String(value?.employeeName || value?.name || 'Manual staff').trim(),
    area: normalizedCategory,
    areaLabel: LEGACY_ADJUSTMENT_LABELS[normalizedCategory] || normalizedCategory.toUpperCase(),
    category: normalizedCategory,
    categoryLabel: LEGACY_ADJUSTMENT_LABELS[normalizedCategory] || normalizedCategory,
    shift: String(value?.shift || (normalizedCategory === 'education' ? 'education' : 'clinic')).trim(),
    shiftCode: String(value?.shiftCode || 'MANUAL').trim(),
    shiftLabel: String(value?.shiftLabel || 'Manual adjustment').trim(),
    isExcluded: value?.isExcluded === true,
    adjustmentStatus: value?.adjustmentStatus,
  };
}

function legacyAdjustmentMap(list: readonly OnDutyStaffMember[]) {
  const map = new Map<string, OnDutyStaffMember>();
  list.forEach((member) => map.set(staffKey(member), member));
  return map;
}

export function legacyApplyAdjustmentMapToCoverageDay(day: CoverageDay, adjustmentMap: Readonly<Record<string, StaffAdjustmentDoc>>) {
  const dayMap = legacyAdjustmentMap(day.onDutyStaffDay || []);
  const nightMap = legacyAdjustmentMap(day.onDutyStaffNight || []);
  const coverageMap = legacyAdjustmentMap(day.coverageStaff || []);
  const deleteEverywhere = (key: string) => {
    dayMap.delete(key);
    nightMap.delete(key);
    coverageMap.delete(key);
  };
  const findExisting = (key: string, value: any) => dayMap.get(key) || nightMap.get(key) || coverageMap.get(key)
    || legacyAdjustmentMember(value, String(value?.area || value?.category || '').toLowerCase(), 'day');
  const putInGroup = (key: string, value: any, group: string, shiftHint: CoverageShiftKey) => {
    const normalizedGroup = String(group || '').toLowerCase();
    if (!normalizedGroup) return;
    if (['cc', 'gc', 'er'].includes(normalizedGroup)) {
      const target = shiftHint === 'night' ? nightMap : dayMap;
      target.set(key, legacyAdjustmentMember(value, normalizedGroup, shiftHint));
      return;
    }
    const coverageGroup = normalizedGroup === 'education' && isEducation9DCode(value?.shiftCode) ? 'educator9d' : normalizedGroup;
    coverageMap.set(key, legacyCoverageAdjustmentMember(value, coverageGroup));
  };
  Object.entries(adjustmentMap || {}).forEach(([shiftKey, adjustment]) => {
    if (!adjustment) return;
    const shiftHint: CoverageShiftKey = String(shiftKey || '').toUpperCase() === 'NIGHT' ? 'night' : 'day';
    LEGACY_ADJUSTMENT_AREAS.forEach((group) => {
      Object.entries(adjustment.excluded?.[group] || {}).forEach(([key, value]: any) => {
        const existing = findExisting(String(key), value);
        const excludedMember = { ...existing, ...value, isExcluded: true, adjustmentStatus: 'excluded' as const };
        deleteEverywhere(String(key));
        putInGroup(String(key), excludedMember, group, shiftHint);
      });
    });
    Object.values(adjustment.transfers || {}).forEach((transfer: any) => {
      const key = String(transfer?.key || transfer?.employeeKey || transfer?.employeeIdNormalized || transfer?.employeeId || '').trim() || staffKey(transfer);
      const toGroup = String(transfer?.toGroup || '').toLowerCase();
      const existing = findExisting(key, transfer);
      deleteEverywhere(key);
      if (toGroup) putInGroup(key, { ...existing, ...transfer, isExcluded: false, adjustmentStatus: 'transferred' }, toGroup, shiftHint);
    });
    LEGACY_ADJUSTMENT_AREAS.forEach((group) => {
      Object.entries(adjustment.added?.[group] || {}).forEach(([key, value]: any) => {
        deleteEverywhere(key);
        putInGroup(key, { ...value, adjustmentStatus: 'manual' }, group, shiftHint);
      });
    });
  });
  const onDutyStaffDay = Array.from(dayMap.values()).sort((left, right) => left.employeeName.localeCompare(right.employeeName, 'en'));
  const onDutyStaffNight = Array.from(nightMap.values()).sort((left, right) => left.employeeName.localeCompare(right.employeeName, 'en'));
  const coverageStaff = Array.from(coverageMap.values()).sort((left, right) => left.employeeName.localeCompare(right.employeeName, 'en'));
  const adjusted = { ...day, onDutyStaffDay, onDutyStaffNight, coverageStaff };
  return recalculate(adjusted);
}

function loadStatsFor(loadStatsByContext: any, date: string, area: 'cc' | 'gc' | 'er', shift: CoverageShiftKey) {
  return selectExactLoadStats<LoadStatsGroupSummary>(loadStatsByContext, createLoadStatsSelection({ dateKey: date, shift: shift === 'night' ? 'NIGHT' : 'DAY', group: area }));
}

function areaValue(day: CoverageDay, area: 'cc' | 'gc' | 'er', shift: CoverageShiftKey) {
  if (area === 'cc') return shift === 'night' ? safeNumber(day.ccNight) : safeNumber(day.ccDay);
  if (area === 'gc') return shift === 'night' ? safeNumber(day.gcNight) : safeNumber(day.gcDay);
  return shift === 'night' ? safeNumber(day.erNight) : safeNumber(day.erDay);
}

function legacyTile(input: { title: string; area: 'cc' | 'gc' | 'er'; shift: CoverageShiftKey; value: number; ideal: number; icon: string; day: CoverageDay; loadStats?: LoadStatsGroupSummary | null }): SelectedCoverageTile {
  const list = input.shift === 'night' ? input.day.onDutyStaffNight : input.day.onDutyStaffDay;
  const staff = list.filter((member) => String(member.area || '').toLowerCase() === input.area);
  const minimumCoverage = Math.max(0, safeNumber(input.ideal));
  const needByHours = input.loadStats ? Math.max(0, safeNumber(input.loadStats.totalRequiredStaff)) : null;
  const finalNeed = Math.max(minimumCoverage, needByHours ?? 0);
  const rosterCount = safeNumber(input.value);
  const currentCounted = countArea(staff, input.area);
  return { title: input.title, area: input.area, shift: input.shift, value: currentCounted, ideal: minimumCoverage, icon: input.icon, date: input.day.date, staff, allShiftStaff: [...input.day.onDutyStaffDay, ...input.day.onDutyStaffNight, ...input.day.coverageStaff], coverageDay: input.day, orienteeStaff: input.day.orienteeStaff || [], rosterCount, adjustmentDelta: currentCounted - rosterCount, loadStats: input.loadStats || null, minimumCoverage, needByHours, finalNeed, gap: currentCounted - finalNeed, idealLabel: ['cc', 'gc'].includes(input.area) ? 'By area' : '17' };
}

export function legacyBuildCoverageShiftBlock(input: { day: CoverageDay; shift: CoverageShiftKey; coverageSettings: any; loadStatsByContext: any; keyPrefix: string }): CoverageShiftBlock {
  const { day, shift } = input;
  return { key: `${input.keyPrefix}-${day.date}-${shift}`, date: day.date, shift, title: shift === 'night' ? 'Night Shift Coverage' : 'Day Shift Coverage', total: shift === 'night' ? safeNumber(day.nightShift) : safeNumber(day.dayShift), items: [
    legacyTile({ title: 'CC Staff', area: 'cc', shift, value: areaValue(day, 'cc', shift), ideal: getCoverageMinimumTotal(input.coverageSettings, 'cc', shift), icon: 'medical-outline', day, loadStats: loadStatsFor(input.loadStatsByContext, day.date, 'cc', shift) }),
    legacyTile({ title: 'GC Staff', area: 'gc', shift, value: areaValue(day, 'gc', shift), ideal: getCoverageMinimumTotal(input.coverageSettings, 'gc', shift), icon: 'people-outline', day, loadStats: loadStatsFor(input.loadStatsByContext, day.date, 'gc', shift) }),
    legacyTile({ title: 'ER Staff', area: 'er', shift, value: areaValue(day, 'er', shift), ideal: getCoverageMinimumTotal(input.coverageSettings, 'er', shift), icon: 'flash-outline', day, loadStats: loadStatsFor(input.loadStatsByContext, day.date, 'er', shift) }),
  ] };
}

export function legacyOrderedCoverageSections(sections: readonly CoverageShiftBlock[]) {
  const seen = new Set<string>();
  return sections.filter((section) => {
    const key = `${section.date}-${section.shift}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function legacyOrienteeStatusProjection(rows: readonly OrienteeDetailRow[]) {
  const matchedRows = rows.filter((item) => item.status === 'matched' || item.status === 'manual');
  const unmatchedRows = rows.filter((item) => item.status === 'unmatched');
  const unassignedRows = rows.filter((item) => item.status === 'unassigned');
  return Object.freeze({ rows, matchedRows, unmatchedRows, unassignedRows, summary: Object.freeze({ matched: matchedRows.length, unmatched: unmatchedRows.length, unassigned: unassignedRows.length }) });
}
