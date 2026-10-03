import { getCoverageMinimumTotal } from '../../coverageSettings';
import { createLoadStatsSelection } from '../../loadStats/loadStatsIdentity';
import { selectExactLoadStats } from '../../loadStats/loadStatsSelectors';
import type { LoadStatsGroupSummary } from '../../loadStats/loadStatsTypes';
import { isOrienteeShiftCode } from '../../orienteeUtils';
import { classifyScheduleCode, isEducation9DCode } from '../../scheduleCodeContract';
import { selectUniqueEducationStaff } from '../educationCalendarContext';
import type {
  CoverageDay,
  CoverageShiftBlock,
  CoverageShiftKey,
  CoverageStatusSummary,
  DashboardEventImpact,
  OnDutyStaffMember,
  OrienteeDetailRow,
  OrienteeStaffMember,
  SelectedCoverageTile,
  StaffAdjustmentDoc,
} from './coverageTypes';

const UNAVAILABLE_EVENT_TYPES = new Set(['sick_leave', 'emergency_leave', 'annual_leave', 'death_leave', 'accompany_leave', 'absence']);
const SUPPORT_EVENT_TYPES = new Set(['overtime', 'time_owing']);
export const COVERAGE_ADJUSTMENT_AREAS = ['cc', 'gc', 'er', 'pft', 'pr', 'bronchoscopy', 'ambulatory', 'education'] as const;
export const COVERAGE_ADJUSTMENT_LABELS: Record<string, string> = {
  cc: 'CC',
  gc: 'GC',
  er: 'ER',
  pft: 'PFT Clinic',
  pr: 'PR Clinic',
  bronchoscopy: 'Bronchoscopy Clinic',
  racd: 'RACD Coordinator',
  ambulatory: 'Ambulatory Clinic',
  education: 'Education',
};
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

export type CoverageDocumentInput = Readonly<Record<string, any>>;

export type CoverageDaySelectorInput = Readonly<{
  date: string;
  docs: readonly CoverageDocumentInput[];
  forcedShift?: 'DAY' | 'NIGHT';
  currentSlot: Readonly<{ date: string; shift: 'DAY' | 'NIGHT' }>;
}>;

function safeNumber(value: any) {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : 0;
}

function sumDocs(docs: readonly CoverageDocumentInput[], keys: string[]) {
  return docs.reduce((total, item) => total + keys.reduce((sum, key) => sum + safeNumber(item?.[key]), 0), 0);
}

export function normalizeCoverageEmployeeId(value: any) {
  const cleaned = String(value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!cleaned) return '';
  return /^\d+$/.test(cleaned) ? cleaned.replace(/^0+/, '') : cleaned;
}

export function coverageStaffKey(member: any) {
  const id = normalizeCoverageEmployeeId(member?.employeeIdNormalized || member?.employeeId);
  const name = String(member?.employeeName || member?.name || '').trim().toLowerCase().replace(/\s+/g, '_');
  const code = String(member?.shiftCode || '').trim().toUpperCase();
  return [id || name || 'staff', code || 'code'].join('|');
}

function isErCode50(code: any, rosterType = '') {
  const normalizedCode = String(code || '').trim().toUpperCase().replace(/\s+/g, '');
  if (normalizedCode !== 'D50' && normalizedCode !== 'N50') return false;
  return classifyScheduleCode(normalizedCode, { rosterType }).area === 'er';
}

function collectOnDutyStaff(docs: readonly CoverageDocumentInput[], shift: CoverageShiftKey) {
  const field = shift === 'night' ? 'onDutyStaffNight' : 'onDutyStaffDay';
  const seen = new Set<string>();
  const staff: OnDutyStaffMember[] = [];
  docs.forEach((coverageDocument) => {
    const list = Array.isArray(coverageDocument?.[field]) ? coverageDocument[field] : [];
    list.forEach((item: any) => {
      const employeeId = String(item?.employeeIdNormalized || item?.employeeId || '').trim();
      const employeeName = String(item?.employeeName || '').trim();
      const storedArea = String(item?.area || '').trim().toLowerCase();
      const shiftCode = String(item?.shiftCode || '').trim();
      const rosterType = String(item?.rosterType || coverageDocument?.rosterType || '').trim();
      const code50 = isErCode50(shiftCode, rosterType || storedArea);
      const classifiedShift = code50 ? classifyScheduleCode(shiftCode, { rosterType: rosterType || storedArea }).shift : '';
      if (!employeeName || !storedArea || !shiftCode || isOrienteeShiftCode(shiftCode)) return;
      if (code50 && classifiedShift && classifiedShift !== shift) return;
      const area = code50 ? 'er' : storedArea;
      const key = `${area}|${employeeId || employeeName}|${shiftCode}`;
      if (seen.has(key)) return;
      seen.add(key);
      staff.push({
        employeeId: String(item?.employeeId || '').trim(),
        employeeIdNormalized: employeeId,
        employeeName,
        rosterType,
        area,
        areaLabel: code50 ? 'ER' : String(item?.areaLabel || area).trim().toUpperCase(),
        category: code50 ? 'er' : String(item?.category || area).trim().toLowerCase(),
        categoryLabel: code50 ? 'ER' : String(item?.categoryLabel || item?.areaLabel || area).trim(),
        shift,
        shiftCode,
        shiftLabel: String(item?.shiftLabel || '').trim(),
        date: String(item?.date || coverageDocument?.date || '').trim(),
      });
    });
  });
  return staff.sort((left, right) => left.employeeName.localeCompare(right.employeeName, 'en'));
}

function collectLegacyErCode50Staff(
  docs: readonly CoverageDocumentInput[],
  shift: CoverageShiftKey,
  existing: readonly OnDutyStaffMember[],
) {
  const seen = new Set(existing.map((member) => coverageStaffKey(member)));
  const added: OnDutyStaffMember[] = [];
  docs.forEach((coverageDocument) => {
    const list = Array.isArray(coverageDocument?.coverageStaff) ? coverageDocument.coverageStaff : [];
    list.forEach((item: any) => {
      const shiftCode = String(item?.shiftCode || '').trim();
      const rosterType = String(item?.rosterType || coverageDocument?.rosterType || '').trim();
      if (!isErCode50(shiftCode, rosterType || String(item?.area || '').trim())) return;
      const classified = classifyScheduleCode(shiftCode, { rosterType: rosterType || String(item?.area || '').trim() });
      if (classified.shift !== shift) return;
      const employeeName = String(item?.employeeName || '').trim();
      if (!employeeName) return;
      const member: OnDutyStaffMember = {
        employeeId: String(item?.employeeId || '').trim(),
        employeeIdNormalized: String(item?.employeeIdNormalized || item?.employeeId || '').trim(),
        employeeName,
        rosterType,
        area: 'er',
        areaLabel: 'ER',
        category: 'er',
        categoryLabel: 'ER',
        shift,
        shiftCode,
        shiftLabel: String(item?.shiftLabel || '').trim(),
        date: String(item?.date || coverageDocument?.date || '').trim(),
      };
      const key = coverageStaffKey(member);
      if (seen.has(key)) return;
      seen.add(key);
      added.push(member);
    });
  });
  return added.sort((left, right) => left.employeeName.localeCompare(right.employeeName, 'en'));
}

function collectCoverageStaff(docs: readonly CoverageDocumentInput[]) {
  const seen = new Set<string>();
  const staff: OnDutyStaffMember[] = [];
  docs.forEach((coverageDocument) => {
    const list = Array.isArray(coverageDocument?.coverageStaff) ? coverageDocument.coverageStaff : [];
    list.forEach((item: any) => {
      const employeeId = String(item?.employeeIdNormalized || item?.employeeId || '').trim();
      const employeeName = String(item?.employeeName || '').trim();
      const category = String(item?.category || item?.area || '').trim().toLowerCase();
      const shiftCode = String(item?.shiftCode || '').trim();
      const rosterType = String(item?.rosterType || coverageDocument?.rosterType || '').trim();
      if (!employeeName || !category || !shiftCode || isOrienteeShiftCode(shiftCode)) return;
      if (isErCode50(shiftCode, rosterType || category)) return;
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

function collectOrienteeStaff(docs: readonly CoverageDocumentInput[]) {
  const seen = new Set<string>();
  const canonicalIdentityCodes = new Set<string>();
  const staff: OrienteeStaffMember[] = [];

  function identityCodeKey(item: any, coverageDocument: CoverageDocumentInput) {
    const employeeId = normalizeCoverageEmployeeId(item?.employeeIdNormalized || item?.employeeId);
    const employeeName = String(item?.employeeName || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const orienteeCode = String(item?.orienteeCode || item?.shiftCode || '').trim().toUpperCase();
    const sourceRoster = String(item?.sourceRosterType || item?.rosterType || coverageDocument?.rosterType || '').trim().toLowerCase();
    const identity = employeeId ? `id:${employeeId}` : employeeName ? `name:${employeeName}:${sourceRoster || 'unknown'}` : '';
    return identity && orienteeCode ? `${identity}|${orienteeCode}` : '';
  }

  function addItem(item: any, coverageDocument: CoverageDocumentInput, source: 'canonical' | 'legacy') {
    const employeeId = String(item?.employeeIdNormalized || item?.employeeId || '').trim();
    const employeeName = String(item?.employeeName || '').trim();
    const orienteeCode = String(item?.orienteeCode || item?.shiftCode || '').trim().toUpperCase();
    if (!employeeName || !orienteeCode) return;
    if (source === 'legacy' && !isOrienteeShiftCode(orienteeCode)) return;

    const identityCode = identityCodeKey(item, coverageDocument);
    if (source === 'legacy' && identityCode && canonicalIdentityCodes.has(identityCode)) return;
    if (source === 'canonical' && identityCode) canonicalIdentityCodes.add(identityCode);

    const key = [
      employeeId || employeeName,
      orienteeCode,
      String(item?.trainerRosterType || item?.targetArea || '').trim().toLowerCase(),
      String(item?.trainerShift || item?.targetShift || '').trim().toLowerCase(),
    ].join('|');
    if (seen.has(key)) return;
    seen.add(key);
    staff.push({
      employeeId: String(item?.employeeId || '').trim(),
      employeeIdNormalized: employeeId,
      employeeName,
      rosterType: String(item?.rosterType || '').trim().toLowerCase(),
      sourceRosterType: String(item?.sourceRosterType || item?.rosterType || coverageDocument?.rosterType || '').trim().toLowerCase(),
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
      targetDurationHours: item?.targetDurationHours == null || item?.targetDurationHours === ''
        ? null
        : Number.isFinite(Number(item.targetDurationHours)) ? Number(item.targetDurationHours) : null,
      orienteeUnassigned: item?.orienteeUnassigned === true,
      shiftCode: String(item?.shiftCode || '').trim(),
      shiftLabel: String(item?.shiftLabel || '').trim(),
    });
  }

  // Canonical orienteeStaff always wins. Existing rosterDailyCoverage documents
  // can still carry pre-promotion trainee rows in coverageStaff, so add those
  // only as a read-time fallback without mutating or backfilling Production.
  docs.forEach((coverageDocument) => {
    const canonical = Array.isArray(coverageDocument?.orienteeStaff) ? coverageDocument.orienteeStaff : [];
    canonical.forEach((item: any) => addItem(item, coverageDocument, 'canonical'));
  });
  docs.forEach((coverageDocument) => {
    const legacy = Array.isArray(coverageDocument?.coverageStaff) ? coverageDocument.coverageStaff : [];
    legacy.forEach((item: any) => addItem(item, coverageDocument, 'legacy'));
  });

  return staff.sort((left, right) => left.employeeName.localeCompare(right.employeeName, 'en'));
}

export function selectCoverageDayFromDocuments(input: CoverageDaySelectorInput): CoverageDay {
  const activeShift = input.forcedShift
    ? input.forcedShift.toLowerCase() as CoverageShiftKey
    : input.date === input.currentSlot.date
      ? (input.currentSlot.shift === 'NIGHT' ? 'night' : 'day')
      : 'day';
  const onDutyStaffDayBase = collectOnDutyStaff(input.docs, 'day');
  const onDutyStaffNightBase = collectOnDutyStaff(input.docs, 'night');
  const legacyErCode50Day = collectLegacyErCode50Staff(input.docs, 'day', onDutyStaffDayBase);
  const legacyErCode50Night = collectLegacyErCode50Staff(input.docs, 'night', onDutyStaffNightBase);
  const onDutyStaffDay = [...onDutyStaffDayBase, ...legacyErCode50Day].sort((left, right) => left.employeeName.localeCompare(right.employeeName, 'en'));
  const onDutyStaffNight = [...onDutyStaffNightBase, ...legacyErCode50Night].sort((left, right) => left.employeeName.localeCompare(right.employeeName, 'en'));
  const ccDay = sumDocs(input.docs, ['ccDay']);
  const ccNight = sumDocs(input.docs, ['ccNight']);
  const gcDay = sumDocs(input.docs, ['gcDay']);
  const gcNight = sumDocs(input.docs, ['gcNight']);
  const erDay = sumDocs(input.docs, ['erDay']) + legacyErCode50Day.length;
  const erNight = sumDocs(input.docs, ['erNight']) + legacyErCode50Night.length;
  return {
    date: input.date,
    activeShift,
    ccDay,
    ccNight,
    gcDay,
    gcNight,
    erDay,
    erNight,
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
    onDutyStaffDay,
    onDutyStaffNight,
    coverageStaff: collectCoverageStaff(input.docs),
    orienteeStaff: collectOrienteeStaff(input.docs),
  };
}

export function countCoverageDutyArea(list: readonly OnDutyStaffMember[], area: string) {
  return list.filter((member) => String(member.area || '').toLowerCase() === area && !member.isExcluded).length;
}

export function countCoverageCategory(list: readonly OnDutyStaffMember[], category: string) {
  const target = String(category || '').toLowerCase();
  return list.filter((member) => String(member.category || member.area || '').toLowerCase() === target && !member.isExcluded).length;
}

export function countCoverageEducator9D(list: readonly OnDutyStaffMember[]) {
  return selectUniqueEducationStaff(list).length;
}

function recalculateCoverageDay(day: CoverageDay): CoverageDay {
  const ccDay = countCoverageDutyArea(day.onDutyStaffDay, 'cc');
  const ccNight = countCoverageDutyArea(day.onDutyStaffNight, 'cc');
  const gcDay = countCoverageDutyArea(day.onDutyStaffDay, 'gc');
  const gcNight = countCoverageDutyArea(day.onDutyStaffNight, 'gc');
  const erDay = countCoverageDutyArea(day.onDutyStaffDay, 'er');
  const erNight = countCoverageDutyArea(day.onDutyStaffNight, 'er');
  return {
    ...day,
    ccDay,
    ccNight,
    gcDay,
    gcNight,
    erDay,
    erNight,
    dayShift: ccDay + gcDay + erDay,
    nightShift: ccNight + gcNight + erNight,
    ccStaff: day.activeShift === 'night' ? ccNight : ccDay,
    gcStaff: day.activeShift === 'night' ? gcNight : gcDay,
    erStaff: day.activeShift === 'night' ? erNight : erDay,
    activePftClinic: countCoverageCategory(day.coverageStaff, 'pft'),
    activePrClinic: countCoverageCategory(day.coverageStaff, 'pr'),
    activeBronchoscopyClinic: countCoverageCategory(day.coverageStaff, 'bronchoscopy'),
    activeAmbulatoryClinic: countCoverageCategory(day.coverageStaff, 'ambulatory'),
    educator9D: countCoverageEducator9D(day.coverageStaff),
  };
}

export function normalizeCoverageShift(value: any): CoverageShiftKey | '' {
  const shift = String(value || '').trim().toLowerCase();
  if (shift === 'night' || shift === 'n') return 'night';
  if (shift === 'day' || shift === 'd') return 'day';
  return '';
}

export function normalizeCoverageEventArea(value: any) {
  const area = String(value || '').trim().toLowerCase();
  if (area === 'critical_care') return 'cc';
  if (area === 'general_care') return 'gc';
  if (area === 'clinic') return 'ambulatory';
  if (area === 'cctt_bronch' || area === 'cctt bronch' || area === 'cctt+bronch' || area === 'cctt + bronch') return 'er';
  return area;
}

export function coverageEventAppliesOnDate(event: DashboardEventImpact, date: string) {
  if (!ACTIVE_EVENT_IMPACT_STATUSES.includes(event.status)) return false;
  if (event.affectedDates.includes(date)) return true;
  return !!event.startDate && !!event.endDate && event.startDate <= date && event.endDate >= date;
}

function eventMatchesMember(member: OnDutyStaffMember, event: DashboardEventImpact) {
  const eventId = event.employeeIdNormalized || normalizeCoverageEmployeeId(event.employeeId);
  const memberId = normalizeCoverageEmployeeId(member.employeeIdNormalized || member.employeeId);
  if (eventId && memberId && eventId === memberId) return true;
  if (eventId) return false;
  const eventCode = String(event.originalShiftCode || '').trim().toUpperCase();
  return !!eventCode && String(member.shiftCode || '').trim().toUpperCase() === eventCode;
}

function eventImpactPersonKey(event: DashboardEventImpact, date: string, shift: string) {
  const id = event.employeeIdNormalized || normalizeCoverageEmployeeId(event.employeeId);
  const code = String(event.originalShiftCode || event.code || '').trim().toUpperCase();
  return `${date}|${shift}|${id || code || event.id}`;
}

function removeEventEmployee(list: OnDutyStaffMember[], event: DashboardEventImpact) {
  const index = list.findIndex((member) => eventMatchesMember(member, event));
  if (index >= 0) list.splice(index, 1);
}

function takeEventEmployee(list: OnDutyStaffMember[], event: DashboardEventImpact) {
  const index = list.findIndex((member) => eventMatchesMember(member, event));
  if (index < 0) return null;
  const [member] = list.splice(index, 1);
  return member;
}

function inferAreaFromShiftCode(code: any, fallback: string) {
  const base = normalizeCoverageEventArea(fallback);
  const result = classifyScheduleCode(code, { rosterType: base });
  if (['cc', 'gc', 'er', 'ambulatory', 'education'].includes(String(result.area || ''))) return result.area || base || '';
  return base || '';
}

function isClinicArea(area: string) {
  return ['pft', 'pr', 'bronchoscopy', 'racd', 'ambulatory', 'educator9d', 'education'].includes(String(area || '').toLowerCase());
}

function usesCoverageStaff(area: string) {
  return isClinicArea(area) || String(area || '').toLowerCase() === 'cctt_bronch';
}

function eventCodePlacement(code: any, area: string, shift: CoverageShiftKey, rosterType = '') {
  const normalizedArea = normalizeCoverageEventArea(area);
  const classified = classifyScheduleCode(code, { rosterType: normalizedArea || String(rosterType || '').trim().toLowerCase() });
  if (classified.classification === 'supervisor') {
    const supervisorShift: CoverageShiftKey = classified.shift === 'night' ? 'night' : classified.shift === 'day' ? 'day' : shift;
    return {
      usesCoverageStaff: true,
      category: supervisorShift === 'night' ? 'supervisorNight' : 'supervisorDay',
      categoryLabel: supervisorShift === 'night' ? 'Supervisor Night' : 'Supervisor Day',
    };
  }
  if (classified.classification === 'clinic' && classified.category) {
    return {
      usesCoverageStaff: true,
      category: classified.category,
      categoryLabel: COVERAGE_ADJUSTMENT_LABELS[classified.category] || classified.displayLabel || coverageStaffAreaLabel(classified.category),
    };
  }
  if (usesCoverageStaff(normalizedArea)) {
    return {
      usesCoverageStaff: true,
      category: normalizedArea,
      categoryLabel: coverageStaffAreaLabel(normalizedArea),
    };
  }
  return {
    usesCoverageStaff: false,
    category: undefined,
    categoryLabel: undefined,
  };
}

function coverageStaffAreaLabel(area: string) {
  return String(area || '').toLowerCase() === 'cctt_bronch' ? 'CCTT + Bronch' : String(area || '').toUpperCase();
}

function deduplicateStaff(staff: OnDutyStaffMember[]) {
  const seen = new Set<string>();
  return staff.filter((member) => {
    const key = coverageStaffKey(member);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function sortStaffMembers(staff: OnDutyStaffMember[]) {
  return [...staff].sort((left, right) => left.employeeName.localeCompare(right.employeeName, 'en'));
}

function readEventImpactMillis(value: unknown) {
  if (!value) return 0;
  const candidate = value as any;
  if (typeof candidate?.toMillis === 'function') return Number(candidate.toMillis()) || 0;
  if (typeof candidate?.seconds === 'number') return Number(candidate.seconds) * 1000;
  if (value instanceof Date) return value.getTime();
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

function eventImpactSequence(event: DashboardEventImpact) {
  const sequence = Number(event.codeChangeSequence);
  return Number.isInteger(sequence) && sequence > 0 ? sequence : 0;
}

function orderedCoverageEventImpacts(events: readonly DashboardEventImpact[]) {
  return [...events].sort((left, right) => {
    const leftUnavailable = UNAVAILABLE_EVENT_TYPES.has(left.eventType) ? 1 : 0;
    const rightUnavailable = UNAVAILABLE_EVENT_TYPES.has(right.eventType) ? 1 : 0;
    if (leftUnavailable !== rightUnavailable) return leftUnavailable - rightUnavailable;

    if (left.eventType === 'code_change' && right.eventType === 'code_change') {
      const leftSequence = eventImpactSequence(left);
      const rightSequence = eventImpactSequence(right);
      if (leftSequence && rightSequence && leftSequence !== rightSequence) return leftSequence - rightSequence;
      if (leftSequence && !rightSequence) return 1;
      if (!leftSequence && rightSequence) return -1;
    }

    return readEventImpactMillis(left.createdAt) - readEventImpactMillis(right.createdAt)
      || String(left.id || '').localeCompare(String(right.id || ''), 'en');
  });
}

export function selectCoverageDayWithEventImpacts(day: CoverageDay, events: readonly DashboardEventImpact[]) {
  if (!events.length) return { ...day };
  const dayStaff = [...day.onDutyStaffDay];
  const nightStaff = [...day.onDutyStaffNight];
  const coverageStaff = [...day.coverageStaff];
  const baseRacdCoverageCount = countCoverageCategory(day.coverageStaff, 'racd');
  const consumedUnavailableEvents = new Set<string>();
  orderedCoverageEventImpacts(events).forEach((event) => {
    if (!coverageEventAppliesOnDate(event, day.date)) return;
    const shift = normalizeCoverageShift(event.shift);
    if (!shift && (SUPPORT_EVENT_TYPES.has(event.eventType) || event.eventType === 'code_change')) return;
    if (UNAVAILABLE_EVENT_TYPES.has(event.eventType)) {
      const eventKey = eventImpactPersonKey(event, day.date, shift || 'any');
      if (consumedUnavailableEvents.has(eventKey)) return;
      consumedUnavailableEvents.add(eventKey);
      if (shift === 'night') removeEventEmployee(nightStaff, event);
      else if (shift === 'day') removeEventEmployee(dayStaff, event);
      else {
        removeEventEmployee(dayStaff, event);
        removeEventEmployee(nightStaff, event);
      }
      removeEventEmployee(coverageStaff, event);
      return;
    }
    if (event.eventType === 'code_change') {
      if (!shift) return;
      const sourceList = shift === 'night' ? nightStaff : dayStaff;
      const member = takeEventEmployee(sourceList, event) || takeEventEmployee(coverageStaff, event);
      if (!member) return;
      const nextCode = event.newShiftCode || event.code || member.shiftCode;
      const nextArea = inferAreaFromShiftCode(nextCode, event.area || member.area);
      const placement = eventCodePlacement(nextCode, nextArea, shift, member.rosterType);
      const updated: OnDutyStaffMember = {
        ...member,
        area: nextArea,
        areaLabel: coverageStaffAreaLabel(nextArea),
        category: placement.category,
        categoryLabel: placement.categoryLabel,
        shift,
        shiftCode: nextCode,
        shiftLabel: `${nextCode} ${event.eventTypeLabel || 'Code Change'}`.trim(),
      };
      (placement.usesCoverageStaff ? coverageStaff : sourceList).push(updated);
      return;
    }
    if (SUPPORT_EVENT_TYPES.has(event.eventType)) {
      const nextArea = normalizeCoverageEventArea(event.area || inferAreaFromShiftCode(event.code, ''));
      if (!nextArea) return;
      const member: OnDutyStaffMember = {
        employeeId: event.employeeId || event.employeeIdNormalized,
        employeeIdNormalized: event.employeeIdNormalized || normalizeCoverageEmployeeId(event.employeeId),
        employeeName: event.employeeName || 'Employee',
        rosterType: 'event',
        area: nextArea,
        areaLabel: coverageStaffAreaLabel(nextArea),
        category: usesCoverageStaff(nextArea) ? nextArea : undefined,
        categoryLabel: usesCoverageStaff(nextArea) ? coverageStaffAreaLabel(nextArea) : undefined,
        shift,
        shiftCode: event.code || event.eventTypeLabel,
        shiftLabel: event.eventTypeLabel,
        adjustmentStatus: 'manual',
      };
      (usesCoverageStaff(nextArea) ? coverageStaff : (shift === 'night' ? nightStaff : dayStaff)).push(member);
    }
  });
  const projectedCoverageStaff = sortStaffMembers(deduplicateStaff(coverageStaff));
  const racdCoverageDelta = countCoverageCategory(projectedCoverageStaff, 'racd') - baseRacdCoverageCount;
  return recalculateCoverageDay({
    ...day,
    racdCoordinator: Math.max(0, safeNumber(day.racdCoordinator) + racdCoverageDelta),
    onDutyStaffDay: sortStaffMembers(deduplicateStaff(dayStaff)),
    onDutyStaffNight: sortStaffMembers(deduplicateStaff(nightStaff)),
    coverageStaff: projectedCoverageStaff,
  });
}

export function toCoverageDutyStaffMember(value: any, area: string, shift: string): OnDutyStaffMember {
  const normalizedArea = String(area || value?.area || value?.category || '').toLowerCase();
  return {
    employeeId: String(value?.employeeId || '').trim(),
    employeeIdNormalized: normalizeCoverageEmployeeId(value?.employeeIdNormalized || value?.employeeId),
    employeeName: String(value?.employeeName || value?.name || 'Manual staff').trim(),
    area: normalizedArea,
    areaLabel: COVERAGE_ADJUSTMENT_LABELS[normalizedArea] || normalizedArea.toUpperCase(),
    shift,
    shiftCode: String(value?.shiftCode || 'MANUAL').trim(),
    shiftLabel: String(value?.shiftLabel || 'Manual adjustment').trim(),
    isExcluded: value?.isExcluded === true,
    adjustmentStatus: value?.adjustmentStatus,
  };
}

function toCoverageCategoryStaffMember(value: any, category: string): OnDutyStaffMember {
  const normalizedCategory = String(category || value?.category || value?.area || '').toLowerCase();
  return {
    employeeId: String(value?.employeeId || '').trim(),
    employeeIdNormalized: normalizeCoverageEmployeeId(value?.employeeIdNormalized || value?.employeeId),
    employeeName: String(value?.employeeName || value?.name || 'Manual staff').trim(),
    area: normalizedCategory,
    areaLabel: COVERAGE_ADJUSTMENT_LABELS[normalizedCategory] || normalizedCategory.toUpperCase(),
    category: normalizedCategory,
    categoryLabel: COVERAGE_ADJUSTMENT_LABELS[normalizedCategory] || normalizedCategory,
    shift: String(value?.shift || (normalizedCategory === 'education' ? 'education' : 'clinic')).trim(),
    shiftCode: String(value?.shiftCode || 'MANUAL').trim(),
    shiftLabel: String(value?.shiftLabel || 'Manual adjustment').trim(),
    isExcluded: value?.isExcluded === true,
    adjustmentStatus: value?.adjustmentStatus,
  };
}

function staffListToMap(list: readonly OnDutyStaffMember[]) {
  const map = new Map<string, OnDutyStaffMember>();
  list.forEach((member) => map.set(coverageStaffKey(member), member));
  return map;
}

function applyStaffAdjustments(day: CoverageDay, adjustmentMap: Readonly<Record<string, StaffAdjustmentDoc>>) {
  const dayMap = staffListToMap(day.onDutyStaffDay || []);
  const nightMap = staffListToMap(day.onDutyStaffNight || []);
  const coverageMap = staffListToMap(day.coverageStaff || []);
  const deleteEverywhere = (key: string) => {
    dayMap.delete(key);
    nightMap.delete(key);
    coverageMap.delete(key);
  };
  const findExisting = (key: string, value: any) => dayMap.get(key) || nightMap.get(key) || coverageMap.get(key)
    || toCoverageDutyStaffMember(value, String(value?.area || value?.category || '').toLowerCase(), 'day');
  const putInGroup = (key: string, value: any, group: string, shiftHint: CoverageShiftKey) => {
    const normalizedGroup = String(group || '').toLowerCase();
    if (!normalizedGroup) return;
    if (['cc', 'gc', 'er'].includes(normalizedGroup)) {
      const target = shiftHint === 'night' ? nightMap : dayMap;
      target.set(key, toCoverageDutyStaffMember(value, normalizedGroup, shiftHint));
      return;
    }
    const coverageGroup = normalizedGroup === 'education' && isEducation9DCode(value?.shiftCode) ? 'educator9d' : normalizedGroup;
    coverageMap.set(key, toCoverageCategoryStaffMember(value, coverageGroup));
  };
  Object.entries(adjustmentMap || {}).forEach(([shiftKey, adjustment]) => {
    if (!adjustment) return;
    const shiftHint: CoverageShiftKey = String(shiftKey || '').toUpperCase() === 'NIGHT' ? 'night' : 'day';
    COVERAGE_ADJUSTMENT_AREAS.forEach((group) => {
      Object.entries(adjustment.excluded?.[group] || {}).forEach(([key, value]: any) => {
        const existing = findExisting(String(key), value);
        const excludedMember = { ...existing, ...value, isExcluded: true, adjustmentStatus: 'excluded' as const };
        deleteEverywhere(String(key));
        putInGroup(String(key), excludedMember, group, shiftHint);
      });
    });
    Object.values(adjustment.transfers || {}).forEach((transfer: any) => {
      const key = String(transfer?.key || transfer?.employeeKey || transfer?.employeeIdNormalized || transfer?.employeeId || '').trim() || coverageStaffKey(transfer);
      const toGroup = String(transfer?.toGroup || '').toLowerCase();
      const existing = findExisting(key, transfer);
      deleteEverywhere(key);
      if (toGroup) putInGroup(key, { ...existing, ...transfer, isExcluded: false, adjustmentStatus: 'transferred' }, toGroup, shiftHint);
    });
    COVERAGE_ADJUSTMENT_AREAS.forEach((group) => {
      Object.entries(adjustment.added?.[group] || {}).forEach(([key, value]: any) => {
        deleteEverywhere(key);
        putInGroup(key, { ...value, adjustmentStatus: 'manual' }, group, shiftHint);
      });
    });
  });
  return {
    onDutyStaffDay: Array.from(dayMap.values()).sort((left, right) => left.employeeName.localeCompare(right.employeeName, 'en')),
    onDutyStaffNight: Array.from(nightMap.values()).sort((left, right) => left.employeeName.localeCompare(right.employeeName, 'en')),
    coverageStaff: Array.from(coverageMap.values()).sort((left, right) => left.employeeName.localeCompare(right.employeeName, 'en')),
  };
}

export function selectCoverageDayWithAdjustments(day: CoverageDay, adjustmentMap: Readonly<Record<string, StaffAdjustmentDoc>>) {
  const adjusted = applyStaffAdjustments(day, adjustmentMap);
  const ccDay = countCoverageDutyArea(adjusted.onDutyStaffDay, 'cc');
  const gcDay = countCoverageDutyArea(adjusted.onDutyStaffDay, 'gc');
  const erDay = countCoverageDutyArea(adjusted.onDutyStaffDay, 'er');
  const ccNight = countCoverageDutyArea(adjusted.onDutyStaffNight, 'cc');
  const gcNight = countCoverageDutyArea(adjusted.onDutyStaffNight, 'gc');
  const erNight = countCoverageDutyArea(adjusted.onDutyStaffNight, 'er');
  return {
    ...day,
    ccDay,
    gcDay,
    erDay,
    ccNight,
    gcNight,
    erNight,
    activePftClinic: countCoverageCategory(adjusted.coverageStaff, 'pft'),
    activePrClinic: countCoverageCategory(adjusted.coverageStaff, 'pr'),
    activeBronchoscopyClinic: countCoverageCategory(adjusted.coverageStaff, 'bronchoscopy'),
    activeAmbulatoryClinic: countCoverageCategory(adjusted.coverageStaff, 'ambulatory'),
    educator9D: countCoverageEducator9D(adjusted.coverageStaff),
    dayShift: ccDay + gcDay + erDay,
    nightShift: ccNight + gcNight + erNight,
    ccStaff: day.activeShift === 'night' ? ccNight : ccDay,
    gcStaff: day.activeShift === 'night' ? gcNight : gcDay,
    erStaff: day.activeShift === 'night' ? erNight : erDay,
    ...adjusted,
  };
}

function getCoverageLoadStats(loadStatsByContext: any, date: string, area: 'cc' | 'gc' | 'er', shift: CoverageShiftKey) {
  return selectExactLoadStats<LoadStatsGroupSummary>(loadStatsByContext, createLoadStatsSelection({
    dateKey: date,
    shift: shift === 'night' ? 'NIGHT' : 'DAY',
    group: area,
  }));
}

export function selectCoverageTile(input: {
  title: string;
  area: 'cc' | 'gc' | 'er';
  shift: CoverageShiftKey;
  value: number;
  ideal: number;
  icon: string;
  day: CoverageDay;
  loadStats?: LoadStatsGroupSummary | null;
}): SelectedCoverageTile {
  const list = input.shift === 'night' ? input.day.onDutyStaffNight : input.day.onDutyStaffDay;
  const staff = list.filter((member) => String(member.area || '').toLowerCase() === input.area);
  const allShiftStaff = [...(input.day.onDutyStaffDay || []), ...(input.day.onDutyStaffNight || []), ...(input.day.coverageStaff || [])];
  const minimumCoverage = Math.max(0, safeNumber(input.ideal));
  const needByHours = input.loadStats ? Math.max(0, safeNumber(input.loadStats.totalRequiredStaff)) : null;
  const finalNeed = Math.max(minimumCoverage, needByHours ?? 0);
  const rosterCount = safeNumber(input.value);
  const currentCounted = countCoverageDutyArea(staff, input.area);
  return {
    title: input.title,
    area: input.area,
    shift: input.shift,
    value: currentCounted,
    ideal: minimumCoverage,
    icon: input.icon,
    date: input.day.date,
    staff,
    allShiftStaff,
    coverageDay: input.day,
    orienteeStaff: input.day.orienteeStaff || [],
    rosterCount,
    adjustmentDelta: currentCounted - rosterCount,
    loadStats: input.loadStats || null,
    minimumCoverage,
    needByHours,
    finalNeed,
    gap: currentCounted - finalNeed,
    idealLabel: ['cc', 'gc'].includes(input.area) ? 'By area' : '17',
  };
}

function getCoverageAreaValue(day: CoverageDay, area: 'cc' | 'gc' | 'er', shift: CoverageShiftKey) {
  if (area === 'cc') return shift === 'night' ? safeNumber(day.ccNight) : safeNumber(day.ccDay);
  if (area === 'gc') return shift === 'night' ? safeNumber(day.gcNight) : safeNumber(day.gcDay);
  return shift === 'night' ? safeNumber(day.erNight) : safeNumber(day.erDay);
}

export function selectCoverageShiftBlock(input: {
  day: CoverageDay;
  shift: CoverageShiftKey;
  coverageSettings: any;
  loadStatsByContext: any;
  keyPrefix: string;
}): CoverageShiftBlock {
  const { day, shift } = input;
  return {
    key: `${input.keyPrefix}-${day.date}-${shift}`,
    date: day.date,
    shift,
    title: shift === 'night' ? 'Night Shift Coverage' : 'Day Shift Coverage',
    total: shift === 'night' ? safeNumber(day.nightShift) : safeNumber(day.dayShift),
    items: [
      selectCoverageTile({ title: 'CC Staff', area: 'cc', shift, value: getCoverageAreaValue(day, 'cc', shift), ideal: getCoverageMinimumTotal(input.coverageSettings, 'cc', shift), icon: 'medical-outline', day, loadStats: getCoverageLoadStats(input.loadStatsByContext, day.date, 'cc', shift) }),
      selectCoverageTile({ title: 'GC Staff', area: 'gc', shift, value: getCoverageAreaValue(day, 'gc', shift), ideal: getCoverageMinimumTotal(input.coverageSettings, 'gc', shift), icon: 'people-outline', day, loadStats: getCoverageLoadStats(input.loadStatsByContext, day.date, 'gc', shift) }),
      selectCoverageTile({ title: 'ER Staff', area: 'er', shift, value: getCoverageAreaValue(day, 'er', shift), ideal: getCoverageMinimumTotal(input.coverageSettings, 'er', shift), icon: 'flash-outline', day, loadStats: getCoverageLoadStats(input.loadStatsByContext, day.date, 'er', shift) }),
    ],
  };
}

export function selectCoverageShiftFromOperationalSlot(shift: 'DAY' | 'NIGHT'): CoverageShiftKey {
  return shift === 'NIGHT' ? 'night' : 'day';
}

export function selectCoverageTotalForShift(day: CoverageDay, shift: CoverageShiftKey) {
  return shift === 'night' ? safeNumber(day.nightShift) : safeNumber(day.dayShift);
}

export function selectOrderedCoverageSections(sections: readonly CoverageShiftBlock[]) {
  const seen = new Set<string>();
  return sections.filter((section) => {
    const key = `${section.date}-${section.shift}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function selectOrienteeStatusProjection(rows: readonly OrienteeDetailRow[]) {
  const matchedRows = rows.filter((item) => item.status === 'matched' || item.status === 'manual');
  const unmatchedRows = rows.filter((item) => item.status === 'unmatched');
  const unassignedRows = rows.filter((item) => item.status === 'unassigned');
  const summary: CoverageStatusSummary = Object.freeze({
    matched: matchedRows.length,
    unmatched: unmatchedRows.length,
    unassigned: unassignedRows.length,
  });
  return Object.freeze({ rows, matchedRows, unmatchedRows, unassignedRows, summary });
}
