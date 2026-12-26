import { openScheduleReadForCurrentMode } from './versionedScheduleReader';
import * as FileSystem from 'expo-file-system/legacy';
import * as MailComposer from 'expo-mail-composer';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { collection, doc, getDoc, getDocs, limit, query, serverTimestamp, where } from 'firebase/firestore';
import * as XLSX from 'xlsx';

import { db } from './firebaseConfig';
import { getOperationalShiftSlots, type OperationalShiftCode } from './shiftTiming';
import { isOrienteeShiftCode } from './orienteeUtils';
import { loadConfirmedBookingLeaveImpactMap } from './bookingScheduleImpact';
import { classifyScheduleCode } from './scheduleCodeContract';
import { setDoc } from './viewAs/guardedFirestore';

const ROSTER_CONTEXT_TYPES = ['cc', 'gc', 'admin', 'ambulatory'] as const;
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
const UNAVAILABLE_EVENT_TYPES = new Set([
  'sick_leave',
  'emergency_leave',
  'annual_leave',
  'death_leave',
  'accompany_leave',
  'absence',
  'booking_leave',
  'eid_alfitr_leave',
  'eid_al_fitr_leave',
  'eid_fitr_leave',
  'eid_aladha_leave',
  'eid_al_adha_leave',
  'eid_adha_leave',
  'national_day_leave',
  'saudi_foundation_day_leave',
  'foundation_day_leave',
  'professional_leave',
  'marriage_leave',
  'paternity_leave',
  'maternity_leave',
  'maternity_extended_leave',
  'business_leave',
  'hajj_leave',
  'unpaid_leave',
]);
const EVENT_EXPORT_CODES: Record<string, string> = {
  sick_leave: 'SL',
  emergency_leave: 'EL',
  annual_leave: 'V',
  death_leave: 'DL',
  accompany_leave: 'ACL',
  absence: 'A',
  eid_alfitr_leave: 'EF',
  eid_al_fitr_leave: 'EF',
  eid_fitr_leave: 'EF',
  eid_aladha_leave: 'EA',
  eid_al_adha_leave: 'EA',
  eid_adha_leave: 'EA',
  national_day_leave: 'ND',
  saudi_foundation_day_leave: 'FD',
  foundation_day_leave: 'FD',
  professional_leave: 'PL',
  marriage_leave: 'ML',
  paternity_leave: 'PTL',
  maternity_leave: 'MTL',
  maternity_extended_leave: 'MTEL',
  business_leave: 'BL',
  hajj_leave: 'HL',
  unpaid_leave: 'UL',
  time_owing: 'TO',
  overtime: 'OT',
};
const SUPPORT_EVENT_TYPES = new Set(['overtime', 'time_owing']);
const MAX_EXPORT_DAYS = 42;

export type OfficialExportArea = 'all' | 'admin' | 'cc' | 'gc' | 'ambulatory' | 'er' | 'education';
export type OfficialExportShift = 'both' | 'day' | 'night';
export type OfficialExportFormat = 'pdf' | 'excel' | 'both';

export type OfficialExportPerson = {
  employeeId: string;
  employeeName: string;
  role?: string;
};

export type OfficialScheduleExportOptions = {
  startDate: string;
  endDate: string;
  area: OfficialExportArea;
  shift: OfficialExportShift;
  format: OfficialExportFormat;
  preparedBy: OfficialExportPerson;
  approvedBy: OfficialExportPerson;
  includeEventAppendix: boolean;
  includeSummary: boolean;
  includeLogo: boolean;
  organizationLogoUri?: string;
  requestedBy?: OfficialExportPerson;
};

export type OfficialScheduleExportResult = {
  exportId: string;
  pdfUri?: string;
  excelUri?: string;
  pdfFileName?: string;
  excelFileName?: string;
  summary: OfficialExportSummary;
};

type CoverageDay = {
  date: string;
  activeShift: 'day' | 'night';
  onDutyStaffDay: OnDutyStaffMember[];
  onDutyStaffNight: OnDutyStaffMember[];
  coverageStaff: OnDutyStaffMember[];
  orienteeStaff: any[];
};

type OnDutyStaffMember = {
  employeeId?: string;
  employeeIdNormalized?: string;
  employeeName: string;
  rosterType?: string;
  area: string;
  areaLabel?: string;
  category?: string;
  categoryLabel?: string;
  shift: string;
  shiftCode: string;
  shiftLabel?: string;
  adjustmentStatus?: string;
};

type DashboardEventImpact = {
  id: string;
  employeeId?: string;
  employeeIdNormalized?: string;
  employeeName: string;
  eventType: string;
  eventTypeLabel: string;
  status: string;
  startDate: string;
  endDate: string;
  affectedDates: string[];
  shift: string;
  area: string;
  originalShiftCode?: string;
  newShiftCode?: string;
  code?: string;
  hours?: number;
  notes?: string;
  createdByName?: string;
  updatedAt?: any;
};

type ExportScheduleRow = {
  key: string;
  employeeId: string;
  employeeName: string;
  primaryArea: string;
  areas: string[];
  shift: 'day' | 'night';
  cells: Record<string, string[]>;
  cellAreas: Record<string, string[]>;
  cellShifts: Record<string, Array<'day' | 'night'>>;
};

type OfficialExportSummary = {
  dateCount: number;
  rowCount: number;
  eventCount: number;
  uniqueEmployeeCount: number;
  unmatchedOrienteeCount: number;
  pendingFollowUpCount: number;
  areaTotals: Record<string, number>;
  eventTypeTotals: Record<string, number>;
};

type ExportShiftSection = {
  key: string;
  title: string;
  rows: ExportScheduleRow[];
};

type OfficialScheduleExportData = {
  dates: string[];
  coverageDays: CoverageDay[];
  sections: ExportShiftSection[];
  rows: ExportScheduleRow[];
  events: DashboardEventImpact[];
  summary: OfficialExportSummary;
};

export function validateOfficialScheduleExport(options: Partial<OfficialScheduleExportOptions>) {
  const start = parseIsoDate(options.startDate);
  const end = parseIsoDate(options.endDate);
  if (!start || !end) return 'Please select a valid date range.';
  if (end < start) return 'End date must be after start date.';
  if (daysBetween(start, end) + 1 > MAX_EXPORT_DAYS) return 'Date range cannot exceed 6 weeks for A4 official export.';
  if (!options.preparedBy?.employeeId) return 'Please select Prepared By.';
  if (!options.approvedBy?.employeeId) return 'Please select Approved By.';
  if (normalizeEmployeeId(options.preparedBy.employeeId) === normalizeEmployeeId(options.approvedBy.employeeId)) {
    return 'Prepared By and Approved By should be different people.';
  }
  return '';
}

export async function generateOfficialScheduleExport(options: OfficialScheduleExportOptions): Promise<OfficialScheduleExportResult> {
  const { dates, sections, events, summary } = await buildOfficialScheduleExportData(options);
  const exportId = `official_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const generatedAt = new Date();
  const fileBase = buildExportFileBase(options, exportId);
  const result: OfficialScheduleExportResult = { exportId, summary };

  if (options.format === 'pdf' || options.format === 'both') {
    const html = await buildOfficialScheduleHtml({ options, dates, sections, events, summary, exportId, generatedAt });
    const file = await Print.printToFileAsync({ html, base64: false });
    const pdfFileName = `${fileBase}.pdf`;
    const pdfUri = `${FileSystem.documentDirectory}${pdfFileName}`;
    await FileSystem.copyAsync({ from: file.uri, to: pdfUri });
    result.pdfUri = pdfUri;
    result.pdfFileName = pdfFileName;
  }

  if (options.format === 'excel' || options.format === 'both') {
    const excelFileName = `${fileBase}.xlsx`;
    const excelUri = `${FileSystem.documentDirectory}${excelFileName}`;
    await writeOfficialScheduleWorkbook({ options, dates, sections, events, summary, uri: excelUri, exportId, generatedAt });
    result.excelUri = excelUri;
    result.excelFileName = excelFileName;
  }

  await recordOfficialScheduleExport(options, result).catch((error) => {
    console.log('Official export record skipped:', error);
  });

  return result;
}

async function buildOfficialScheduleExportData(options: OfficialScheduleExportOptions): Promise<OfficialScheduleExportData> {
  const validation = validateOfficialScheduleExport(options);
  if (validation) throw new Error(validation);

  const dates = enumerateDates(options.startDate, options.endDate);
  const [scheduleContextsByDate, eventImpactsByDate] = await Promise.all([
    loadImportedScheduleContextsByDates(dates),
    loadActiveEventImpactMap(dates),
  ]);

  const coverageDays = dates.map((date) => {
    const docs = scheduleContextsByDate[date] || ROSTER_CONTEXT_TYPES.map((type) => ({ rosterType: type, employees: [] }));
    return applyEventImpactsToCoverageDay(buildCoverageDay(date, docs), eventImpactsByDate[date] || []);
  });

  const sections = buildScheduleSections(coverageDays, options);
  const rows = sections.flatMap((section) => section.rows);
  if (!rows.length) throw new Error('No schedule data found for the selected period.');

  const events = uniqueEventsForAppendix(eventImpactsByDate, options);
  const summary = buildExportSummary(rows, events, dates, coverageDays);

  return {
    dates,
    coverageDays,
    sections,
    rows,
    events,
    summary,
  };
}

export async function previewOfficialPdf(uri?: string) {
  if (!uri) throw new Error('PDF is not available.');
  await Print.printAsync({ uri });
}

export async function shareOfficialExport(result: OfficialScheduleExportResult) {
  const uri = result.pdfUri || result.excelUri;
  if (!uri) throw new Error('No export file is available.');
  const available = await Sharing.isAvailableAsync();
  if (!available) throw new Error('Sharing is not available on this device.');
  await Sharing.shareAsync(uri);
}

export async function emailOfficialExport(result: OfficialScheduleExportResult, options: OfficialScheduleExportOptions) {
  const attachments = [result.pdfUri, result.excelUri].filter(Boolean) as string[];
  if (!attachments.length) throw new Error('No export file is available.');
  const subject = `Official Schedule Export ${formatDisplayDate(options.startDate)} - ${formatDisplayDate(options.endDate)}`;
  const generatedAt = new Date().toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
  const body = [
    'Dear team,',
    '',
    'Please find the official schedule export attached for review.',
    '',
    `Period: ${formatDisplayDate(options.startDate)} - ${formatDisplayDate(options.endDate)}`,
    `Shift: ${formatShiftLabel(options.shift)}`,
    `Prepared By: ${options.preparedBy.employeeName}`,
    `Approved By: ${options.approvedBy.employeeName}`,
    `Generated by DutySync: ${generatedAt}`,
    `Export ID: ${result.exportId}`,
    '',
    'Regards,',
  ].join('\n');
  const available = await MailComposer.isAvailableAsync();
  if (!available) {
    await shareOfficialExport(result);
    return;
  }
  await MailComposer.composeAsync({ recipients: [], subject, body, attachments });
}

async function loadImportedScheduleContextsByDates(dates: string[]) {
  const reads = await openScheduleReadForCurrentMode(db);
  const uniqueDates = Array.from(new Set(dates.filter(Boolean)));
  const snaps = await Promise.all(
    uniqueDates.flatMap((date) => ROSTER_CONTEXT_TYPES.map((type) => reads.readDocument('swapAvailabilityIndex', `${date}_${type}_context`))),
  );
  const docsByDate: Record<string, any[]> = {};
  uniqueDates.forEach((date, dateIndex) => {
    docsByDate[date] = ROSTER_CONTEXT_TYPES.map((type, typeIndex) => {
      const snap = snaps[(dateIndex * ROSTER_CONTEXT_TYPES.length) + typeIndex];
      return { rosterType: type, ...(snap.exists() ? snap.data() : {}), employees: snap.exists() && Array.isArray(snap.data()?.employees) ? snap.data()!.employees : [] };
    });
  });
  return docsByDate;
}

async function loadActiveEventImpactMap(dates: string[]) {
  const uniqueDates = Array.from(new Set(dates.filter(isIsoDate)));
  const result: Record<string, DashboardEventImpact[]> = {};
  uniqueDates.forEach((date) => { result[date] = []; });
  const bookingImpactsByDate = await loadConfirmedBookingLeaveImpactMap(uniqueDates);
  await Promise.all(uniqueDates.map(async (date) => {
    const snap = await getDocs(query(
      collection(db, 'shiftEvents'),
      where('affectedDates', 'array-contains', date),
      where('status', 'in', ACTIVE_EVENT_IMPACT_STATUSES),
      limit(120),
    ));
    result[date] = [
      ...snap.docs
        .map((docSnap) => normalizeEventImpact(docSnap.id, docSnap.data()))
        .filter((event) => eventAppliesOnDate(event, date)),
      ...((bookingImpactsByDate[date] || []) as DashboardEventImpact[]),
    ];
  }));
  return result;
}

function buildCoverageDay(date: string, docs: any[]): CoverageDay {
  const slots = getOperationalShiftSlots(new Date());
  const activeShift = date === slots.current.date ? (slots.current.shift === 'NIGHT' ? 'night' : 'day') : 'day';
  const dayStaff: OnDutyStaffMember[] = [];
  const nightStaff: OnDutyStaffMember[] = [];
  const coverageStaff: OnDutyStaffMember[] = [];
  const orienteeStaff: any[] = [];

  docs.forEach((docItem) => {
    const sourceRosterType = normalizeExportArea(docItem?.rosterType) || String(docItem?.rosterType || '').trim().toLowerCase();
    const employees = Array.isArray(docItem?.employees) ? docItem.employees : [];
    employees.forEach((item: any) => {
      const employeeName = String(item?.employeeName || '').trim();
      const shiftCode = compactShiftCode(item?.shiftCode || '');
      if (!employeeName || !shiftCode) return;

      // The daily import context keeps the employee's effective roster type
      // (for example Education inside an Admin source workbook) in addition to
      // the source workbook roster type. Preserve that context for imported
      // leave so a leave cell does not accidentally re-home the employee.
      const employeeRosterType = normalizeExportArea(item?.rosterType) || sourceRosterType;
      const analysis = classifyScheduleCode(shiftCode, {
        rosterType: employeeRosterType,
        sourceRosterType,
        sourceShift: normalizeShift(item?.shift),
      });
      if (!analysis.normalizedCode || analysis.classification === 'off' || analysis.isOutOfService) return;

      const employeeId = String(item?.employeeId || '').trim();
      const employeeIdNormalized = normalizeEmployeeId(item?.employeeIdNormalized || employeeId);
      if (analysis.isOrientee || isOrienteeShiftCode(shiftCode)) {
        orienteeStaff.push({
          ...item,
          employeeId,
          employeeIdNormalized,
          employeeName,
          orienteeCode: shiftCode,
          code: shiftCode,
          shiftCode,
          sourceRosterType,
          rosterType: employeeRosterType,
          targetArea: String(analysis.area || employeeRosterType || sourceRosterType || ''),
          targetShift: normalizeShift(analysis.shift || item?.shift),
          shift: normalizeShift(analysis.shift || item?.shift),
        });
        return;
      }

      const canonicalArea = String(analysis.area || '').trim().toLowerCase();
      const canonicalCategory = String(analysis.category || '').trim().toLowerCase();
      const isImportedLeave = !!analysis.isLeave;
      const memberArea = isImportedLeave
        ? (employeeRosterType || sourceRosterType)
        : (canonicalArea || inferExportAreaFromCode(shiftCode, employeeRosterType || sourceRosterType) || employeeRosterType || sourceRosterType || canonicalCategory || 'other');
      const memberCategory = isImportedLeave
        ? (employeeRosterType || sourceRosterType)
        : (canonicalCategory === 'coverage' || canonicalCategory === 'standard_shift' ? memberArea : (canonicalCategory || memberArea));
      const shift = normalizeShift(analysis.shift || item?.shift);
      const member: OnDutyStaffMember = {
        employeeId,
        employeeIdNormalized,
        employeeName,
        rosterType: employeeRosterType || sourceRosterType,
        area: memberArea,
        areaLabel: coverageStaffAreaLabel(memberArea),
        category: memberCategory,
        categoryLabel: coverageStaffAreaLabel(memberCategory),
        shift,
        shiftCode,
        shiftLabel: String(item?.shiftLabel || '').trim(),
        adjustmentStatus: isImportedLeave ? 'imported_leave' : undefined,
      };

      if (isImportedLeave || !analysis.isWorking) {
        coverageStaff.push(member);
        return;
      }

      const normalizedArea = normalizeExportArea(canonicalArea || memberArea);
      const isSupervisor = canonicalCategory.includes('supervisor');
      const belongsInCoverage = isSupervisor
        || usesCoverageStaff(canonicalArea || canonicalCategory || memberArea)
        || !['cc', 'gc', 'er'].includes(normalizedArea)
        || !shift;
      if (belongsInCoverage) {
        coverageStaff.push(member);
      } else if (shift === 'night') {
        nightStaff.push(member);
      } else {
        dayStaff.push(member);
      }
    });
  });

  return {
    date,
    activeShift,
    onDutyStaffDay: sortStaffMembers(deduplicateStaff(dayStaff)),
    onDutyStaffNight: sortStaffMembers(deduplicateStaff(nightStaff)),
    coverageStaff: sortStaffMembers(deduplicateStaff(coverageStaff)),
    orienteeStaff,
  };
}

function applyEventImpactsToCoverageDay(day: CoverageDay, events: DashboardEventImpact[]) {
  if (!events.length) return day;
  const dayStaff = [...day.onDutyStaffDay];
  const nightStaff = [...day.onDutyStaffNight];
  const coverageStaff = [...day.coverageStaff];
  const consumedUnavailableEvents = new Set<string>();

  events.forEach((event) => {
    if (!eventAppliesOnDate(event, day.date)) return;
    const shift = normalizeShift(event.shift);
    if (!shift && (SUPPORT_EVENT_TYPES.has(event.eventType) || event.eventType === 'code_change')) return;

    if (UNAVAILABLE_EVENT_TYPES.has(event.eventType)) {
      const eventKey = eventPersonKey(event, day.date, shift || 'any');
      if (consumedUnavailableEvents.has(eventKey)) return;
      consumedUnavailableEvents.add(eventKey);
      if (shift === 'night') markEventEmployeeUnavailable(nightStaff, event);
      else if (shift === 'day') markEventEmployeeUnavailable(dayStaff, event);
      else {
        markEventEmployeeUnavailable(dayStaff, event);
        markEventEmployeeUnavailable(nightStaff, event);
      }
      markEventEmployeeUnavailable(coverageStaff, event);
      return;
    }

    if (event.eventType === 'code_change') {
      const sourceList = shift === 'night' ? nightStaff : dayStaff;
      const member = takeEventEmployee(sourceList, event) || takeEventEmployee(coverageStaff, event);
      if (!member) return;
      const nextCode = event.newShiftCode || event.code || member.shiftCode;
      const nextArea = event.area || inferAreaFromShiftCode(nextCode, member.area);
      const classifiedTarget = classifyScheduleCode(nextCode, { rosterType: nextArea || member.rosterType || member.area });
      const nextCategory = classifiedTarget.classification === 'clinic' && classifiedTarget.category
        ? classifiedTarget.category
        : usesCoverageStaff(nextArea)
          ? nextArea
          : (member.category === 'cctt_bronch' ? undefined : member.category);
      const updated: OnDutyStaffMember = {
        ...member,
        area: nextArea,
        areaLabel: coverageStaffAreaLabel(nextArea),
        category: nextCategory,
        categoryLabel: nextCategory ? coverageStaffAreaLabel(nextCategory) : (member.category === 'cctt_bronch' ? undefined : member.categoryLabel),
        shift,
        shiftCode: nextCode,
        shiftLabel: `${member.shiftCode} -> ${nextCode}`,
      };
      (usesCoverageStaff(nextCategory || nextArea) ? coverageStaff : sourceList).push(updated);
      return;
    }

    if (event.eventType === 'early_leave' || event.eventType === 'late_coming') {
      const sourceList = shift === 'night' ? nightStaff : dayStaff;
      const member = findEventEmployee(sourceList, event) || findEventEmployee(coverageStaff, event);
      if (member) {
        const marker = event.eventType === 'early_leave' ? 'ELV' : 'LC';
        member.shiftLabel = `${member.shiftCode} / ${marker}`;
      }
      return;
    }

    if (SUPPORT_EVENT_TYPES.has(event.eventType)) {
      const nextArea = event.area || inferAreaFromShiftCode(event.code, '');
      if (!nextArea) return;
      const prefix = getEventExportCode(event);
      const member: OnDutyStaffMember = {
        employeeId: event.employeeId || event.employeeIdNormalized,
        employeeIdNormalized: event.employeeIdNormalized || normalizeEmployeeId(event.employeeId),
        employeeName: event.employeeName || 'Employee',
        rosterType: 'event',
        area: nextArea,
        areaLabel: coverageStaffAreaLabel(nextArea),
        category: usesCoverageStaff(nextArea) ? nextArea : undefined,
        categoryLabel: usesCoverageStaff(nextArea) ? coverageStaffAreaLabel(nextArea) : undefined,
        shift,
        shiftCode: prefix,
        shiftLabel: event.eventTypeLabel,
        adjustmentStatus: 'manual',
      };
      (usesCoverageStaff(nextArea) ? coverageStaff : (shift === 'night' ? nightStaff : dayStaff)).push(member);
    }
  });

  return {
    ...day,
    onDutyStaffDay: sortStaffMembers(deduplicateStaff(dayStaff)),
    onDutyStaffNight: sortStaffMembers(deduplicateStaff(nightStaff)),
    coverageStaff: sortStaffMembers(deduplicateStaff(coverageStaff)),
  };
}

function buildScheduleSections(days: CoverageDay[], options: OfficialScheduleExportOptions): ExportShiftSection[] {
  if (options.area === 'all') return buildAllAreaScheduleSections(days, options);
  if (options.shift === 'both') {
    const rows = mergeExportRows([
      ...buildScheduleRows(days, options, 'day'),
      ...buildScheduleRows(days, options, 'night'),
    ]);
    return rows.length ? [{ key: 'both', title: 'Day and Night Shifts', rows }] : [];
  }
  const shifts: Array<'day' | 'night'> = [options.shift as 'day' | 'night'];
  return shifts.map((shift) => ({
    key: shift,
    title: `${formatShiftLabel(shift)} Shift`,
    rows: buildScheduleRows(days, options, shift),
  })).filter((section) => section.rows.length);
}

function buildAllAreaScheduleSections(days: CoverageDay[], options: OfficialScheduleExportOptions): ExportShiftSection[] {
  const includeDay = options.shift === 'both' || options.shift === 'day';
  const includeNight = options.shift === 'both' || options.shift === 'night';
  const dayRows = includeDay ? buildScheduleRows(days, options, 'day') : [];
  const nightRows = includeNight ? buildScheduleRows(days, options, 'night') : [];
  const orienteeRows = buildOrienteeScheduleRows(days, options, { includeDay, includeNight });

  // Keep a single employee row across the full period. Daily cell metadata
  // carries area/shift movement instead of duplicating staff into sections.
  const rows = mergeExportRows([...dayRows, ...nightRows, ...orienteeRows]);
  if (!rows.length) return [];

  return [{
    key: 'all',
    title: options.shift === 'both' ? 'All Areas' : `All Areas - ${formatShiftLabel(options.shift)}`,
    rows,
  }];
}

function buildScheduleRows(days: CoverageDay[], options: OfficialScheduleExportOptions, shift: 'day' | 'night') {
  const map = new Map<string, ExportScheduleRow>();
  days.forEach((day) => {
      const staff = getStaffForExportDay(day, options, shift);
    staff.forEach((member, memberIndex) => {
      const area = options.area === 'all' ? normalizeExportGroup(member) : normalizeExportMemberArea(member);
      const key = exportEmployeeKey(
        member.employeeIdNormalized || member.employeeId,
        member.employeeName,
        `${day.date}_${shift}_${memberIndex}`,
      );
      if (!map.has(key)) {
        map.set(key, {
          key,
          employeeId: String(member.employeeId || member.employeeIdNormalized || '').trim(),
          employeeName: member.employeeName,
          primaryArea: area,
          areas: [area],
          shift,
          cells: {},
          cellAreas: {},
          cellShifts: {},
        });
      }
      const row = map.get(key)!;
      if (area && !row.areas.includes(area)) row.areas.push(area);
      if (!row.employeeId && (member.employeeId || member.employeeIdNormalized)) row.employeeId = String(member.employeeId || member.employeeIdNormalized || '').trim();
      row.cells[day.date] = row.cells[day.date] || [];
      row.cellAreas[day.date] = row.cellAreas[day.date] || [];
      row.cellShifts[day.date] = row.cellShifts[day.date] || [];
      if (area && !row.cellAreas[day.date].includes(area)) row.cellAreas[day.date].push(area);
      if (!row.cellShifts[day.date].includes(shift)) row.cellShifts[day.date].push(shift);
      const code = formatExportShiftCode(member);
      if (code && !row.cells[day.date].includes(code)) row.cells[day.date].push(code);
    });
  });
  return finalizeExportRows(Array.from(map.values()));
}

function buildOrienteeScheduleRows(days: CoverageDay[], _options: OfficialScheduleExportOptions, shifts: { includeDay: boolean; includeNight: boolean }) {
  const map = new Map<string, ExportScheduleRow>();
  days.forEach((day) => {
    day.orienteeStaff.forEach((item: any) => {
      const memberShift = normalizeOrienteeShift(item);
      if ((memberShift === 'day' && !shifts.includeDay) || (memberShift === 'night' && !shifts.includeNight)) return;
      const employeeName = String(item?.employeeName || item?.orienteeName || item?.name || '').trim();
      if (!employeeName) return;
      const employeeId = String(item?.employeeId || item?.employeeIdNormalized || '').trim();
      const key = exportEmployeeKey(employeeId, employeeName, `${normalizeNameKey(employeeName)}_${memberShift}`);
      if (!map.has(key)) {
        map.set(key, {
          key,
          employeeId,
          employeeName,
          primaryArea: 'orientee',
          areas: ['orientee'],
          shift: memberShift,
          cells: {},
          cellAreas: {},
          cellShifts: {},
        });
      }
      const row = map.get(key)!;
      row.cells[day.date] = row.cells[day.date] || [];
      row.cellAreas[day.date] = row.cellAreas[day.date] || [];
      row.cellShifts[day.date] = row.cellShifts[day.date] || [];
      if (!row.cellAreas[day.date].includes('orientee')) row.cellAreas[day.date].push('orientee');
      if (!row.cellShifts[day.date].includes(memberShift)) row.cellShifts[day.date].push(memberShift);
      const code = compactShiftCode(item?.shiftCode || item?.code || item?.orienteeCode || 'O');
      if (code && !row.cells[day.date].includes(code)) row.cells[day.date].push(code);
    });
  });
  return Array.from(map.values()).sort((a, b) => a.employeeName.localeCompare(b.employeeName, 'en'));
}

function mergeExportRows(rows: ExportScheduleRow[]) {
  const map = new Map<string, ExportScheduleRow>();
  rows.forEach((row) => {
    const key = exportEmployeeKey(row.employeeId, row.employeeName, row.key);
    if (!map.has(key)) {
      map.set(key, {
        ...row,
        areas: [...row.areas],
        cells: Object.fromEntries(Object.entries(row.cells).map(([date, codes]) => [date, [...codes]])),
        cellAreas: Object.fromEntries(Object.entries(row.cellAreas).map(([date, areas]) => [date, [...areas]])),
        cellShifts: Object.fromEntries(Object.entries(row.cellShifts).map(([date, shifts]) => [date, [...shifts]])),
      });
      return;
    }
    const target = map.get(key)!;
    row.areas.forEach((area) => {
      if (!target.areas.includes(area)) target.areas.push(area);
    });
    if (target.shift !== row.shift && target.shift !== 'day') target.shift = row.shift;
    Object.entries(row.cells).forEach(([date, codes]) => {
      target.cells[date] = target.cells[date] || [];
      codes.forEach((code) => {
        if (!target.cells[date].includes(code)) target.cells[date].push(code);
      });
    });
    Object.entries(row.cellAreas).forEach(([date, areas]) => {
      target.cellAreas[date] = target.cellAreas[date] || [];
      areas.forEach((area) => {
        if (!target.cellAreas[date].includes(area)) target.cellAreas[date].push(area);
      });
    });
    Object.entries(row.cellShifts).forEach(([date, shifts]) => {
      target.cellShifts[date] = target.cellShifts[date] || [];
      shifts.forEach((shift) => {
        if (!target.cellShifts[date].includes(shift)) target.cellShifts[date].push(shift);
      });
    });
  });
  return finalizeExportRows(Array.from(map.values()));
}

function exportEmployeeKey(employeeId: any, employeeName: any, fallback: any) {
  const id = normalizeEmployeeId(employeeId);
  if (id) return `id:${id}`;
  const name = normalizeNameKey(employeeName);
  if (name) return `name:${name}`;
  return `row:${String(fallback || '').trim()}`;
}

function finalizeExportRows(rows: ExportScheduleRow[]) {
  return rows
    .map((row) => ({
      ...row,
      primaryArea: chooseExportPrimaryArea(row),
    }))
    .sort((a, b) =>
      exportGroupSortWeight(a.primaryArea) - exportGroupSortWeight(b.primaryArea)
      || a.employeeName.localeCompare(b.employeeName, 'en')
    );
}

function chooseExportPrimaryArea(row: ExportScheduleRow) {
  const areaScores: Record<string, number> = {};
  const codeGroups: Record<string, number> = {};
  const addScore = (bucket: Record<string, number>, area: string, amount = 1) => {
    const group = normalizeExportAreaGroup(area);
    if (!group || group === 'other') return;
    bucket[group] = (bucket[group] || 0) + amount;
  };

  Object.values(row.cellAreas || {}).flat().forEach((area) => addScore(areaScores, area, 2));
  row.areas.forEach((area) => addScore(areaScores, area, 1));

  const rankedAreas = Object.keys(areaScores).filter((group) => areaScores[group] > 0);
  if (rankedAreas.length) {
    return rankedAreas.sort((a, b) =>
      (areaScores[b] || 0) - (areaScores[a] || 0)
      || exportGroupSortWeight(a) - exportGroupSortWeight(b)
      || a.localeCompare(b)
    )[0];
  }

  const codes = Object.values(row.cells || {}).flat().map((code) => compactShiftCode(code)).filter(Boolean);
  codes.forEach((code) => {
    const group = exportCodeGroup(code, row);
    if (group) codeGroups[group] = (codeGroups[group] || 0) + 1;
  });

  const operationalGroups = ['cc_er', 'gc', 'ambulatory', 'education', 'orientee'];
  const operationalByCode = operationalGroups.filter((group) => codeGroups[group]);
  if (operationalByCode.length) {
    return operationalByCode.sort((a, b) =>
      (codeGroups[b] || 0) - (codeGroups[a] || 0)
      || exportGroupSortWeight(a) - exportGroupSortWeight(b)
    )[0];
  }

  const nonEmptyCodes = codes.filter((code) => !isScheduleSourceLabel(code));
  if (nonEmptyCodes.length > 0 && nonEmptyCodes.every((code) => isStrictAdminExportCode(code))) return 'admin';
  return normalizeExportAreaGroup(row.primaryArea || row.areas[0]) || 'other';
}

function exportGroupSortWeight(area: string) {
  const group = normalizeExportAreaGroup(area);
  if (group === 'admin') return 1;
  if (group === 'ambulatory') return 2;
  if (group === 'education') return 3;
  if (group === 'orientee') return 4;
  if (group === 'cc_er') return 5;
  if (group === 'gc') return 6;
  return 99;
}

function getStaffForExportDay(day: CoverageDay, options: OfficialScheduleExportOptions, shift: 'day' | 'night') {
  const lists: OnDutyStaffMember[] = [];
  lists.push(...(shift === 'night' ? day.onDutyStaffNight : day.onDutyStaffDay));
  if (options.area === 'all' || options.area === 'admin' || options.area === 'ambulatory' || options.area === 'education') {
    lists.push(...day.coverageStaff.filter((member) => memberMatchesExportShift(member, shift)));
  } else {
    lists.push(...day.coverageStaff.filter((member) => member.adjustmentStatus === 'imported_leave' && memberMatchesExportShift(member, shift)));
  }
  return lists
    .filter((member) => memberMatchesExportShift(member, shift))
    .filter((member) => memberMatchesExportArea(member, options.area));
}

function memberMatchesExportArea(member: OnDutyStaffMember, area: OfficialExportArea) {
  if (area === 'all') return true;
  const memberArea = normalizeExportMemberArea(member);
  if (area === 'admin') return memberArea === 'admin' && isStrictAdminExportCode(member.shiftCode || member.shiftLabel);
  if (area === 'ambulatory') return isClinicArea(memberArea);
  return memberArea === area;
}

function normalizeExportMemberArea(member: OnDutyStaffMember) {
  const sourceArea = normalizeExportArea(member.category || member.area || member.rosterType);
  const codeArea = inferExportAreaFromCode(member.shiftCode || member.shiftLabel, sourceArea);
  if (codeArea) return codeArea;
  if (isAdminSourceMember(member)) return 'admin';
  return sourceArea || 'other';
}

function normalizeExportGroup(member: OnDutyStaffMember) {
  const area = normalizeExportMemberArea(member);
  return normalizeExportAreaGroup(area) || 'other';
}

function normalizeExportArea(value: any) {
  const area = String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
  if (!area) return '';
  if (area === 'criticalcare' || area === 'cc') return 'cc';
  if (area === 'generalcare' || area === 'gc') return 'gc';
  if (area === 'er' || area === 'emergency' || area === 'emergencyroom') return 'er';
  if (area === 'admin' || area === 'adminday' || area === 'adminnight' || area === 'supervisor' || area === 'supervisorday' || area === 'supervisornight') return 'admin';
  if (area === 'ambulatory' || area === 'clinic' || area === 'clinics') return 'ambulatory';
  if (area === 'bronchoscopy' || area === 'bronch') return 'bronch';
  if (area === 'pft') return 'pft';
  if (area === 'pr') return 'pr';
  if (area === 'rh') return 'rh';
  if (area === 'racd') return 'racd';
  if (area === 'educator9d' || area === 'education') return 'education';
  if (area === 'orientee') return 'orientee';
  return area;
}

function normalizeExportAreaGroup(value: any) {
  const area = normalizeExportArea(value);
  if (area === 'admin') return 'admin';
  if (area === 'gc') return 'gc';
  if (area === 'cc' || area === 'er' || area === 'ccer') return 'cc_er';
  if (isClinicArea(area) && area !== 'education') return 'ambulatory';
  if (area === 'education') return 'education';
  if (area === 'orientee') return 'orientee';
  return area || '';
}

function inferExportAreaFromCode(value: any, areaHint: any) {
  const code = compactShiftCode(value);
  const hint = normalizeExportArea(areaHint);
  if (!code) return '';
  const result = classifyScheduleCode(code, { rosterType: hint });
  if (result.isOrientee) return 'orientee';
  if (result.area === 'education' || result.category === 'education_shift') return 'education';
  if (result.area === 'ambulatory') return 'ambulatory';
  if (result.area === 'er' || result.area === 'cc' || result.area === 'gc') return result.area;
  if (result.category === 'admin_day' || result.classification === 'short_day') return 'admin';
  if (result.area === 'cctt_bronch' || result.area === 'respiratory_assistance') return hint || '';
  return '';
}

function memberMatchesExportShift(member: OnDutyStaffMember, shift: 'day' | 'night') {
  if (member.adjustmentStatus === 'imported_leave' || classifyScheduleCode(member.shiftCode).isLeave) return true;

  const adminShift = normalizeAdminSourceShift(member);
  if (adminShift) return adminShift === shift;

  const explicitShift = normalizeShift(member.shift);
  if (explicitShift) return explicitShift === shift;

  const codeShift = inferExportShiftFromCode(member.shiftCode);
  if (codeShift) return codeShift === shift;

  return shift === 'day';
}

function normalizeAdminSourceShift(member: any): 'day' | 'night' | '' {
  const tokens = getAdminSourceTokens(member);
  if (tokens.some((token) => token === 'adminnight' || token === 'supervisornight')) return 'night';
  if (tokens.some((token) => token === 'adminday' || token === 'supervisorday')) return 'day';
  return '';
}

function inferExportShiftFromCode(value: any): 'day' | 'night' | '' {
  return classifyScheduleCode(value).shift || '';
}

function formatExportShiftCode(member: OnDutyStaffMember) {
  const raw = String(member.shiftLabel || member.shiftCode || '').trim();
  if (!raw) return '';
  if (raw.includes('->')) return raw.split('->').map((part) => compactShiftCode(part)).filter(Boolean).join(' -> ');
  const marker = raw.match(/\b(ELV|LC)\b/i)?.[1];
  const code = compactShiftCode(member.shiftCode || raw);
  if (marker && code) return `${code} / ${marker.toUpperCase()}`;
  return code;
}


function isScheduleSourceLabel(value: any) {
  const text = String(value || '').trim().toUpperCase();
  return ['CC', 'GC', 'ER', 'AMB', 'AMBULATORY', 'DAY', 'NIGHT', 'ADMIN', 'EDUCATION', 'SUPERVISOR'].includes(text);
}

function isStrictAdminExportCode(value: any) {
  const result = classifyScheduleCode(compactShiftCode(value));
  return result.category === 'admin_day' || result.classification === 'short_day';
}

function exportCodeGroup(value: any, row?: ExportScheduleRow) {
  const raw = String(value || '').trim().toUpperCase();
  const code = compactShiftCode(value);
  if (!code) {
    if (raw === 'CC' || raw === 'ER') return 'cc_er';
    if (raw === 'GC') return 'gc';
    if (raw === 'AMB' || raw === 'AMBULATORY') return 'ambulatory';
    return '';
  }
  const hint = row?.areas?.some((area) => normalizeExportAreaGroup(area) === 'gc') ? 'gc' : 'cc';
  const result = classifyScheduleCode(code, { rosterType: hint });
  if (result.isOrientee) return 'orientee';
  if (result.area === 'education' || result.category === 'education_shift') return 'education';
  if (result.area === 'ambulatory') return 'ambulatory';
  if (result.area === 'gc') return 'gc';
  if (result.area === 'cc' || result.area === 'er') return 'cc_er';
  if (result.category === 'admin_day' || result.classification === 'short_day') return 'admin';
  return '';
}

function compactShiftCode(value: any) {
  let text = String(value || '').trim();
  if (!text) return '';
  if (text.includes('->')) return text.split('->').map((part) => compactShiftCode(part)).filter(Boolean).join(' -> ');
  if (isScheduleSourceLabel(text)) return '';
  text = text.replace(/^(critical care|general care|admin|ambulatory|education|bronchoscopy|supervisor|cc|gc|er|pft|pr|racd)\s*[:|-]\s*/i, '');
  if (text.includes(':')) text = text.split(':').pop() || text;
  if (isScheduleSourceLabel(text)) return '';
  text = text.replace(/\s+/g, ' ').trim();
  const codeMatch = text.match(/\b(OCN\d+|OGN\d+|OC\d+|OG\d+|[DN]\d{1,2}|9D\d+|9PE|9B|9|6\w*|ED|AMB|BR\d+|RH\d+|P\d+|PR\d+|DS|AD|PD|NS|AN|PN|EF|EA|HL|ND|FD|PL|BL|STL|EXL|UL|DL|ML|PTL|MTL|MTEL|V|OT|TO|ELV|LC|O\d*)\b/i);
  return (codeMatch?.[1] || text).toUpperCase();
}

function gridDisplayCode(value: any) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (raw.includes('->')) {
    const parts = raw.split('->').map((part) => compactShiftCode(part)).filter(Boolean);
    return parts[parts.length - 1] || '';
  }
  return compactShiftCode(raw);
}

function gridCellTokens(codes: string[]) {
  return Array.from(new Set((codes || []).map(gridDisplayCode).filter(Boolean)));
}

function formatGridCellText(codes: string[]) {
  return gridCellTokens(codes).join('\n');
}

function buildGridCellCodeHtml(codes: string[]) {
  return gridCellTokens(codes).map((code) => {
    const lengthClass = code.length > 6 ? ' code-xlong' : code.length > 4 ? ' code-long' : '';
    return `<span class="code-token${lengthClass}">${escapeHtml(code)}</span>`;
  }).join('');
}

function rawCellText(codes: string[]) {
  return (codes || []).map((code) => String(code || '').trim()).filter(Boolean).join(' / ');
}

function exportCellVisualKind(codes: string[]) {
  const text = rawCellText(codes).toUpperCase();
  if (!text) return '';
  if (text.includes('->')) return 'change';
  if (/\b(OT|TO)(?:-|\b)/.test(text)) return 'support';
  if (/\b(ELV|LC)\b/.test(text)) return 'attendance';
  if (/\b(SL|EL|DL|A|ABS)\b/.test(text)) return 'leave-alert';
  const tokens = (codes || []).map((code) => compactShiftCode(code)).filter(Boolean);
  if (tokens.some((code) => classifyScheduleCode(code).isLeave)) return 'leave-planned';
  return '';
}

function exportCellAreaClass(areas: string[]) {
  const groups = Array.from(new Set((areas || []).map((area) => normalizeExportAreaGroup(area)).filter(Boolean)));
  if (groups.length !== 1) return groups.length > 1 ? 'area-mixed' : '';
  if (groups[0] === 'cc_er') return 'area-ccer';
  if (groups[0] === 'gc') return 'area-gc';
  if (groups[0] === 'ambulatory') return 'area-ambulatory';
  if (groups[0] === 'education') return 'area-education';
  if (groups[0] === 'orientee') return 'area-orientee';
  if (groups[0] === 'admin') return 'area-admin';
  return '';
}

function exportCellShiftClass(shifts: Array<'day' | 'night'>) {
  const unique = Array.from(new Set(shifts || []));
  if (unique.length > 1) return 'shift-mixed';
  if (unique[0] === 'night') return 'shift-night';
  if (unique[0] === 'day') return 'shift-day';
  return '';
}

function normalizeOrienteeShift(item: any): 'day' | 'night' {
  const explicit = normalizeShift(item?.targetShift || item?.shift || item?.sourceShift);
  if (explicit) return explicit;
  const code = String(item?.shiftCode || item?.code || item?.orienteeCode || '').toUpperCase();
  return code.includes('N') ? 'night' : 'day';
}

function uniqueEventsForAppendix(eventImpactsByDate: Record<string, DashboardEventImpact[]>, options: OfficialScheduleExportOptions) {
  const map = new Map<string, DashboardEventImpact>();
  Object.values(eventImpactsByDate).flat().forEach((event) => {
    if (!eventMatchesOptions(event, options)) return;
    map.set(event.id, event);
  });
  return Array.from(map.values()).sort((a, b) => `${a.startDate}${a.employeeName}`.localeCompare(`${b.startDate}${b.employeeName}`));
}

function eventMatchesOptions(event: DashboardEventImpact, options: OfficialScheduleExportOptions) {
  const shift = normalizeShift(event.shift);
  if (options.shift !== 'both' && shift && shift !== options.shift) return false;
  if (options.area === 'all') return true;
  if (options.area === 'ambulatory') return isClinicArea(event.area);
  return normalizeEventArea(event.area) === options.area;
}

async function buildOfficialScheduleHtml({
  options,
  dates,
  sections,
  events,
  summary,
  exportId,
  generatedAt,
}: {
  options: OfficialScheduleExportOptions;
  dates: string[];
  sections: ExportShiftSection[];
  events: DashboardEventImpact[];
  summary: OfficialExportSummary;
  exportId: string;
  generatedAt: Date;
}) {
  const logo = options.includeLogo && options.organizationLogoUri ? await loadImageDataUri(options.organizationLogoUri) : '';
  const title = 'Official Schedule';
  const areaLabel = formatAreaLabel(options.area);
  const shiftLabel = formatShiftLabel(options.shift);
  const generatedText = generatedAt.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
  const periodLabel = `${formatDisplayDate(options.startDate)} - ${formatDisplayDate(options.endDate)}`;
  const appendix = options.includeEventAppendix ? buildEventAppendixHtml(events) : '';
  const summaryHtml = options.includeSummary ? buildSummaryHtml(summary, options) : '';
  const sectionHtml = sections.map((section) => buildScheduleSectionHtml(section, dates, options)).join('');
  const scheduleFontSize = dates.length >= 38 ? '6.25pt' : dates.length >= 32 ? '6.55pt' : dates.length >= 24 ? '7pt' : dates.length >= 16 ? '7.6pt' : '8.4pt';
  const employeeWidth = dates.length >= 36 ? '34mm' : dates.length >= 28 ? '37mm' : '41mm';

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  @page {
    size: A4 landscape;
    margin: 5.5mm 5.5mm 8mm;
    @bottom-center {
      content: "DutySync | ${escapeHtml(periodLabel)} | Page " counter(page) " of " counter(pages);
      font-size: 6.5pt;
      color: #7D8798;
    }
  }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif; color: #10213D; margin: 0; background: #FFFFFF; }
  .masthead { display: grid; grid-template-columns: 92px 1fr 150px; align-items: center; gap: 10px; padding: 0 0 5px; border-bottom: 2px solid #061B35; }
  .brandBox { min-height: 37px; display: flex; align-items: center; }
  .brandText { font-size: 11pt; font-weight: 950; letter-spacing: 0.7px; color: #061B35; }
  .brandText span { color: #FF6F61; }
  .logo { max-width: 86px; max-height: 37px; object-fit: contain; display: block; }
  .header { text-align: center; }
  .header h1 { margin: 0; font-size: 14pt; line-height: 16pt; font-weight: 900; letter-spacing: -0.15px; color: #061B35; }
  .header .meta { margin-top: 2px; color: #5F6C80; font-size: 7.2pt; line-height: 9pt; font-weight: 750; }
  .generated { text-align: right; color: #6E7788; font-size: 6.5pt; line-height: 9pt; font-weight: 750; }
  .generated strong { color: #10213D; font-weight: 900; }

  .summary { margin: 4px 0 5px; padding: 4px 5px; border-radius: 6px; background: #FFF9F2; border: 1px solid #F0E4D8; break-inside: avoid; }
  .summary-core { display: flex; align-items: center; gap: 11px; }
  .summary-item { min-width: 55px; }
  .summary-label { color: #7D8798; font-size: 5.8pt; font-weight: 900; text-transform: uppercase; letter-spacing: 0.2px; }
  .summary-value { margin-top: 1px; color: #10213D; font-size: 8pt; font-weight: 950; }
  .summary-tags { display: flex; flex-wrap: wrap; gap: 2px 4px; margin-top: 3px; padding-top: 3px; border-top: 1px solid #F0E4D8; color: #687488; font-size: 5.8pt; line-height: 7.2pt; font-weight: 750; }
  .summary-tags span { display: inline-flex; align-items: center; gap: 2px; padding: 1px 4px; border: 0.5px solid #E8E0D7; border-radius: 8px; background: rgba(255,255,255,0.72); }
  .summary-tags b { color: #10213D; font-weight: 900; }

  .schedule-section { margin-top: 5px; }
  .schedule-band { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 22px; padding: 4px 7px; background: #061B35; color: #FFFFFF; border-radius: 5px 5px 0 0; break-after: avoid; }
  .schedule-band-title { font-size: 8.2pt; font-weight: 950; letter-spacing: 0.1px; }
  .schedule-band-meta { font-size: 5.9pt; font-weight: 750; color: #DCE6F2; }
  .legend { display: flex; flex-wrap: wrap; align-items: center; gap: 3px 8px; padding: 3px 6px; border: 1px solid #E3E7EC; border-top: 0; background: #FBFCFD; color: #667286; font-size: 5.6pt; line-height: 7pt; }
  .legend-item { display: inline-flex; align-items: center; gap: 3px; white-space: nowrap; }
  .legend-swatch { width: 8px; height: 6px; border-radius: 2px; border: 1px solid rgba(16,33,61,0.12); }
  .swatch-planned { background: #EAF5EE; }
  .swatch-alert { background: #FDECEA; }
  .swatch-change { background: #EAF3FB; }
  .swatch-support { background: #F2EEFB; }
  .swatch-attendance { background: #FFF4D9; }
  .area-line { width: 10px; height: 0; border-top: 2px solid #9AA6B5; }
  .line-ccer { border-color: #6CA6D9; }
  .line-gc { border-color: #9A87C8; }
  .line-amb { border-color: #76A98A; }
  .line-edu { border-color: #D6A95C; }
  .line-ori { border-color: #DB8A7F; }

  .schedule-table { border-collapse: collapse; width: 100%; table-layout: fixed; font-size: ${scheduleFontSize}; border: 1px solid #D8DEE6; border-top: 0; }
  .schedule-table col.employee-col { width: ${employeeWidth}; }
  .schedule-table thead { display: table-header-group; }
  .schedule-table tr { page-break-inside: avoid; }
  .schedule-table th { height: 22px; padding: 2px 1px; text-align: center; vertical-align: middle; background: #102F56; color: #FFFFFF; border-right: 1px solid rgba(255,255,255,0.14); border-bottom: 1px solid #061B35; font-weight: 900; }
  .schedule-table th.employee-head { text-align: left; padding-left: 5px; vertical-align: bottom; }
  .schedule-table .month-row th { height: 12px; padding: 1px 2px; background: #E9EEF5; color: #536174; border-right: 1px solid #D5DDE7; border-bottom: 1px solid #C7D1DE; font-size: 5.4pt; line-height: 6.4pt; letter-spacing: 0.35px; text-transform: uppercase; }
  .schedule-table .month-row th.employee-head { background: #102F56; color: #FFFFFF; border-bottom: 1px solid #061B35; font-size: 6pt; letter-spacing: 0; text-transform: none; }
  .schedule-table th.weekend { background: #315B55; }
  .schedule-table th.week-alt { background: #173A63; }
  .schedule-table th.weekend.week-alt { background: #355F59; }
  .schedule-table th.month-start { border-left: 1.5px solid #FFB4A9; }
  .schedule-table th.week-start { border-left: 1.4px solid #7F91A7; }
  .date-dow { display: block; font-size: 5.1pt; line-height: 5.8pt; letter-spacing: 0.2px; opacity: 0.84; }
  .date-day { display: block; margin-top: 1px; font-size: 7.2pt; line-height: 7.5pt; font-weight: 950; }

  .schedule-table td { position: relative; height: 19px; padding: 1px 0.6px; text-align: center; vertical-align: middle; background: #FFFFFF; border-right: 0.6px solid #E1E5EA; border-bottom: 0.6px solid #E1E5EA; color: #10213D; overflow: hidden; }
  .schedule-table td.week-alt { background: #FBFCFE; }
  .schedule-table td.weekend { background: #F4F8F5; }
  .schedule-table td.weekend.week-alt { background: #F1F6F3; }
  .schedule-table td.month-start { border-left: 1.4px solid #E9B6AF; }
  .schedule-table td.week-start { border-left: 1.3px solid #C4CEDA; }
  .employee-cell { text-align: left !important; padding: 2px 4px !important; background: #F8FAFC !important; overflow: visible !important; }
  .employee-name { font-size: 7.1pt; line-height: 7.8pt; font-weight: 900; color: #10213D; white-space: normal; overflow-wrap: anywhere; }
  .employee-meta { display: flex; align-items: center; gap: 4px; margin-top: 1px; color: #7A8494; font-size: 5.3pt; line-height: 6pt; font-weight: 750; }
  .employee-area { display: inline-block; padding: 0.5px 3px; border-radius: 5px; background: #EEF2F6; color: #536174; font-weight: 900; }

  .group-row td { height: 16px; padding: 2px 6px; text-align: left; background: #F1F4F7 !important; border-top: 1px solid #C9D1DB; border-bottom: 1px solid #D8DEE6; color: #4E5D71; font-size: 5.9pt; line-height: 6.6pt; font-weight: 950; letter-spacing: 0.28px; text-transform: uppercase; }
  .group-row .group-dot { display: inline-block; width: 5px; height: 5px; border-radius: 50%; margin-right: 4px; background: #7D8798; vertical-align: 0.4px; }
  .group-row.group-ccer td { background: #EEF6FC !important; color: #315E82; border-left: 3px solid #6CA6D9; }
  .group-row.group-gc td { background: #F2EFF8 !important; color: #5F5385; border-left: 3px solid #9A87C8; }
  .group-row.group-ambulatory td { background: #EEF7F1 !important; color: #426F56; border-left: 3px solid #76A98A; }
  .group-row.group-education td { background: #FFF7E8 !important; color: #806125; border-left: 3px solid #D6A95C; }
  .group-row.group-orientee td { background: #FFF1EF !important; color: #8B514A; border-left: 3px solid #DB8A7F; }
  .group-row.group-respiratory td { background: #ECF7F7 !important; color: #376D70; border-left: 3px solid #6AA3A6; }
  .group-row.group-ccer .group-dot { background: #6CA6D9; }
  .group-row.group-gc .group-dot { background: #9A87C8; }
  .group-row.group-ambulatory .group-dot { background: #76A98A; }
  .group-row.group-education .group-dot { background: #D6A95C; }
  .group-row.group-orientee .group-dot { background: #DB8A7F; }
  .group-row.group-respiratory .group-dot { background: #6AA3A6; }

  .schedule-cell { font-weight: 900; }
  .code-token { display: block; width: 100%; font-size: 1em; line-height: 1.05; white-space: nowrap; letter-spacing: -0.08px; }
  .code-token + .code-token { margin-top: 0.6px; padding-top: 0.5px; border-top: 0.5px dotted rgba(16,33,61,0.18); }
  .code-token.code-long { font-size: 0.88em; letter-spacing: -0.18px; }
  .code-token.code-xlong { font-size: 0.75em; letter-spacing: -0.24px; }

  .area-admin { box-shadow: inset 0 1.1px 0 #AAB3BF; }
  .area-ccer { box-shadow: inset 0 1.1px 0 #6CA6D9; }
  .area-gc { box-shadow: inset 0 1.1px 0 #9A87C8; }
  .area-ambulatory { box-shadow: inset 0 1.1px 0 #76A98A; }
  .area-education { box-shadow: inset 0 1.1px 0 #D6A95C; }
  .area-orientee { box-shadow: inset 0 1.1px 0 #DB8A7F; }
  .area-mixed { box-shadow: inset 0 1.1px 0 #536174; }
  .shift-night .code-token { color: #3F4772; }
  .shift-mixed .code-token { color: #263D63; }

  .cell-leave-planned { background: #DDEEE4 !important; color: #205E45 !important; box-shadow: inset 0 -1.6px 0 #72A98A; }
  .cell-leave-alert { background: #F9DFDC !important; color: #963D37 !important; box-shadow: inset 0 -1.6px 0 #D57970; }
  .cell-support { background: #F2EEFB !important; color: #6651C7 !important; }
  .cell-attendance { background: #FFF4D9 !important; color: #8A6515 !important; }
  .cell-change { background: #EAF3FB !important; color: #245B96 !important; }
  .cell-change::after { content: ""; position: absolute; top: 0; right: 0; width: 0; height: 0; border-top: 4px solid #4B84BD; border-left: 4px solid transparent; }

  .signatures { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 7px; break-inside: avoid; }
  .signature { min-height: 41px; padding: 5px 7px 4px; border: 1px solid #DCE2E8; border-radius: 6px; background: #FCFDFE; }
  .signature-label { color: #7D8798; font-size: 5.8pt; font-weight: 900; text-transform: uppercase; }
  .signature-line { border-bottom: 1px solid #617086; margin-top: 13px; height: 1px; }
  .signature-name { margin-top: 3px; color: #10213D; font-size: 7pt; font-weight: 850; }
  .export-id { margin-top: 4px; text-align: center; color: #8B94A2; font-size: 5.4pt; font-weight: 700; }

  .appendix { page-break-before: always; }
  .appendix-head { display: flex; justify-content: space-between; align-items: end; gap: 12px; margin-bottom: 5px; padding-bottom: 4px; border-bottom: 2px solid #061B35; }
  .appendix-title { margin: 0; color: #061B35; font-size: 12pt; line-height: 14pt; font-weight: 950; }
  .appendix-sub { color: #6E7788; font-size: 6.2pt; font-weight: 750; }
  .appendix-table { border-collapse: collapse; width: 100%; table-layout: fixed; font-size: 6.3pt; }
  .appendix-table thead { display: table-header-group; }
  .appendix-table tr { page-break-inside: avoid; }
  .appendix-table th { padding: 3px 3px; background: #102F56; color: #FFFFFF; border: 0.5px solid #D8DEE6; font-size: 5.8pt; font-weight: 900; }
  .appendix-table td { padding: 3px 3px; vertical-align: top; border: 0.5px solid #E1E5EA; color: #26364E; line-height: 8pt; overflow-wrap: anywhere; }
  .appendix-table tbody tr:nth-child(even) td { background: #FAFBFC; }
  .appendix-table tr.event-planned td:first-child { border-left: 2px solid #72A98A; }
  .appendix-table tr.event-alert td:first-child { border-left: 2px solid #D57970; }
  .appendix-table tr.event-change td:first-child { border-left: 2px solid #6CA6D9; }
  .appendix-table tr.event-attendance td:first-child { border-left: 2px solid #D6A95C; }
  .appendix-table tr.event-support td:first-child { border-left: 2px solid #9A87C8; }
  .appendix-table .code-change { font-weight: 900; color: #245B96; }
</style>
</head>
<body>
  <div class="masthead">
    <div class="brandBox">${logo ? `<img class="logo" src="${logo}" />` : '<div class="brandText">DUTY<span>SYNC</span></div>'}</div>
    <div class="header">
      <h1>${escapeHtml(title)}</h1>
      <div class="meta">${escapeHtml(periodLabel)} | ${escapeHtml(areaLabel)} | ${escapeHtml(shiftLabel)}</div>
    </div>
    <div class="generated"><strong>Generated</strong><br/>${escapeHtml(generatedText)}</div>
  </div>
  ${summaryHtml}
  ${sectionHtml}
  <div class="signatures">
    <div class="signature"><div class="signature-label">Prepared By</div><div class="signature-line"></div><div class="signature-name">${escapeHtml(options.preparedBy.employeeName)}</div></div>
    <div class="signature"><div class="signature-label">Approved By</div><div class="signature-line"></div><div class="signature-name">${escapeHtml(options.approvedBy.employeeName)}</div></div>
  </div>
  <div class="export-id">DutySync Official Schedule | Export ID: ${escapeHtml(exportId)}</div>
  ${appendix}
</body>
</html>`;
}

function buildScheduleSectionHtml(section: ExportShiftSection, dates: string[], options: OfficialScheduleExportOptions) {
  const monthHeaders = buildMonthBandHtml(dates);
  const dateHeaders = dates.map((date, index) => buildPdfDateHeaderHtml(date, index, dates)).join('');
  const groups = options.area === 'all'
    ? groupRowsByPrimaryArea(section.rows)
    : [{ area: normalizeExportAreaGroup(options.area) || options.area, rows: section.rows }];

  const bodyRows = groups.map((group) => {
    const groupClass = exportGroupCssClass(group.area);
    const groupHeader = options.area === 'all'
      ? `<tr class="group-row ${groupClass}"><td colspan="${dates.length + 1}"><span class="group-dot"></span>${escapeHtml(formatAreaLabel(group.area))}</td></tr>`
      : '';
    const employeeRows = group.rows.map((row) => {
      const cells = dates.map((date, index) => {
        const codes = row.cells[date] || [];
        const visualKind = exportCellVisualKind(codes);
        const classes = [
          'schedule-cell',
          isWeekendDate(date) ? 'weekend' : '',
          isAlternateWeekColumn(index) ? 'week-alt' : '',
          isWeekStartColumn(date, index) ? 'week-start' : '',
          isMonthStartColumn(date, index, dates) ? 'month-start' : '',
          visualKind ? `cell-${visualKind}` : '',
          exportCellAreaClass(row.cellAreas[date] || []),
          exportCellShiftClass(row.cellShifts[date] || []),
        ].filter(Boolean).join(' ');
        const content = buildGridCellCodeHtml(codes) || '&nbsp;';
        return `<td class="${classes}">${content}</td>`;
      }).join('');
      return `<tr><td class="employee-cell"><div class="employee-name">${escapeHtml(row.employeeName)}</div><div class="employee-meta"><span>${escapeHtml(row.employeeId || '-')}</span><span class="employee-area">${escapeHtml(formatAreaShortLabel(row.primaryArea))}</span></div></td>${cells}</tr>`;
    }).join('');
    return `${groupHeader}${employeeRows}`;
  }).join('');

  const dateCols = dates.map(() => '<col />').join('');
  return `<section class="schedule-section">
    <div class="schedule-band"><div class="schedule-band-title">${escapeHtml(section.title)}</div><div class="schedule-band-meta">${dates.length} days | ${escapeHtml(formatShiftLabel(options.shift))}</div></div>
    ${buildScheduleLegendHtml(options)}
    <table class="schedule-table">
      <colgroup><col class="employee-col" />${dateCols}</colgroup>
      <thead><tr class="month-row"><th class="employee-head" rowspan="2">Employee / ID</th>${monthHeaders}</tr><tr>${dateHeaders}</tr></thead>
      <tbody>${bodyRows}</tbody>
    </table>
  </section>`;
}

function buildSummaryHtml(summary: OfficialExportSummary, options: OfficialScheduleExportOptions) {
  const areaTags = Object.keys(summary.areaTotals)
    .sort((a, b) => areaSortRank(a) - areaSortRank(b) || a.localeCompare(b))
    .map((key) => `<span>${escapeHtml(formatAreaLabel(key as OfficialExportArea))} <b>${summary.areaTotals[key]}</b></span>`)
    .join('');
  const eventTags = Object.keys(summary.eventTypeTotals)
    .sort()
    .map((key) => `<span>${escapeHtml(formatEventTypeLabel(key))} <b>${summary.eventTypeTotals[key]}</b></span>`)
    .join('');
  const scopeLabel = options.area === 'all' ? 'One row / employee' : `${formatAreaLabel(options.area)} rows`;
  return `<div class="summary">
    <div class="summary-core">
      <div class="summary-item"><div class="summary-label">Period</div><div class="summary-value">${summary.dateCount} days</div></div>
      <div class="summary-item"><div class="summary-label">Staff</div><div class="summary-value">${summary.uniqueEmployeeCount}</div></div>
      <div class="summary-item"><div class="summary-label">Events</div><div class="summary-value">${summary.eventCount}</div></div>
      <div class="summary-item"><div class="summary-label">Layout</div><div class="summary-value">${escapeHtml(scopeLabel)}</div></div>
    </div>
    ${(areaTags || eventTags) ? `<div class="summary-tags">${areaTags}${eventTags}</div>` : ''}
  </div>`;
}

function buildScheduleLegendHtml(options: OfficialScheduleExportOptions) {
  const areaLegend = options.area === 'all'
    ? `<span class="legend-item"><span class="area-line line-ccer"></span>CC/ER</span>
       <span class="legend-item"><span class="area-line line-gc"></span>GC</span>
       <span class="legend-item"><span class="area-line line-amb"></span>AMB</span>
       <span class="legend-item"><span class="area-line line-edu"></span>EDU</span>
       <span class="legend-item"><span class="area-line line-ori"></span>Orientee</span>`
    : '';
  return `<div class="legend">
    <span class="legend-item"><span class="legend-swatch swatch-planned"></span>Planned leave</span>
    <span class="legend-item"><span class="legend-swatch swatch-alert"></span>Sick / exception</span>
    <span class="legend-item"><span class="legend-swatch swatch-change"></span>Changed code</span>
    <span class="legend-item"><span class="legend-swatch swatch-attendance"></span>Attendance</span>
    <span class="legend-item"><span class="legend-swatch swatch-support"></span>Support</span>
    ${areaLegend}
  </div>`;
}

function buildMonthBandHtml(dates: string[]) {
  const segments: Array<{ key: string; label: string; count: number }> = [];
  dates.forEach((date) => {
    const parsed = parseIsoDate(date);
    if (!parsed) return;
    const key = `${parsed.getFullYear()}-${parsed.getMonth()}`;
    const current = segments[segments.length - 1];
    if (current?.key === key) {
      current.count += 1;
      return;
    }
    const month = parsed.toLocaleDateString('en-US', { month: 'short' }).toUpperCase();
    segments.push({ key, label: `${month} ${parsed.getFullYear()}`, count: 1 });
  });
  return segments.map((segment) => `<th colspan="${segment.count}">${escapeHtml(segment.count <= 2 ? segment.label.split(' ')[0] : segment.label)}</th>`).join('');
}

function buildPdfDateHeaderHtml(date: string, index: number, dates: string[]) {
  const parsed = parseIsoDate(date);
  if (!parsed) return `<th>${escapeHtml(date)}</th>`;
  const weekday = parsed.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase();
  const classes = [
    isWeekendDate(date) ? 'weekend' : '',
    isAlternateWeekColumn(index) ? 'week-alt' : '',
    isWeekStartColumn(date, index) ? 'week-start' : '',
    isMonthStartColumn(date, index, dates) ? 'month-start' : '',
  ].filter(Boolean).join(' ');
  return `<th class="${classes}"><span class="date-dow">${escapeHtml(weekday)}</span><span class="date-day">${parsed.getDate()}</span></th>`;
}

function isAlternateWeekColumn(index: number) {
  return Math.floor(index / 7) % 2 === 1;
}

function isWeekStartColumn(date: string, index: number) {
  if (index <= 0) return false;
  const parsed = parseIsoDate(date);
  return !!parsed && parsed.getDay() === 0;
}

function isMonthStartColumn(date: string, index: number, dates: string[]) {
  if (index <= 0) return false;
  const current = parseIsoDate(date);
  const previous = parseIsoDate(dates[index - 1]);
  if (!current || !previous) return false;
  return current.getMonth() !== previous.getMonth() || current.getFullYear() !== previous.getFullYear();
}

function formatAreaShortLabel(area: string) {
  const group = normalizeExportAreaGroup(area);
  if (group === 'cc_er') return 'CC+ER';
  if (group === 'ambulatory') return 'AMB';
  if (group === 'education') return 'EDU';
  if (group === 'orientee') return 'ORI';
  if (group === 'admin') return 'ADM';
  if (group === 'gc') return 'GC';
  return formatAreaLabel(group || area).slice(0, 6).toUpperCase();
}

function exportGroupCssClass(area: string) {
  const group = normalizeExportAreaGroup(area);
  if (group === 'cc_er') return 'group-ccer';
  if (group === 'gc') return 'group-gc';
  if (group === 'ambulatory') return 'group-ambulatory';
  if (group === 'education') return 'group-education';
  if (group === 'orientee') return 'group-orientee';
  if (group === 'respiratoryassistance') return 'group-respiratory';
  return 'group-admin';
}

function eventAppendixClass(event: DashboardEventImpact) {
  const key = normalizeEventExportKey(event.eventType || event.eventTypeLabel || '');
  if (key === 'code_change') return 'event-change';
  if (key === 'early_leave' || key === 'late_coming') return 'event-attendance';
  if (key === 'overtime' || key === 'time_owing') return 'event-support';
  if (key === 'sick_leave' || key === 'emergency_leave' || key === 'absence') return 'event-alert';
  if (UNAVAILABLE_EVENT_TYPES.has(key) || key.includes('leave')) return 'event-planned';
  return '';
}

function buildEventAppendixHtml(events: DashboardEventImpact[]) {
  if (!events.length) return '';
  const rows = events.map((event) => {
    const original = compactShiftCode(event.originalShiftCode || '');
    const next = compactShiftCode(event.newShiftCode || event.code || '');
    const codeChange = original && next ? `${original} -> ${next}` : (next || original || '-');
    return `<tr class="${eventAppendixClass(event)}">
      <td>${escapeHtml(formatDisplayDate(event.startDate))}</td>
      <td>${escapeHtml(formatShiftLabel((normalizeShift(event.shift) || 'both') as OfficialExportShift))}</td>
      <td>${escapeHtml(event.employeeName)}</td>
      <td>${escapeHtml(formatEventTypeLabel(event.eventType || event.eventTypeLabel))}</td>
      <td class="code-change">${escapeHtml(codeChange)}</td>
      <td>${escapeHtml(formatStatusLabel(event.status))}</td>
      <td>${escapeHtml(event.notes || '-')}</td>
      <td>${escapeHtml(event.createdByName || '-')}</td>
      <td>${escapeHtml(formatEventUpdatedAt(event.updatedAt))}</td>
    </tr>`;
  }).join('');
  return `<section class="appendix">
    <div class="appendix-head"><h1 class="appendix-title">Event Appendix</h1><div class="appendix-sub">Operational audit trail | ${events.length} events</div></div>
    <table class="appendix-table">
      <colgroup><col style="width:10%"><col style="width:7%"><col style="width:15%"><col style="width:11%"><col style="width:9%"><col style="width:13%"><col style="width:18%"><col style="width:10%"><col style="width:7%"></colgroup>
      <thead><tr><th>Date</th><th>Shift</th><th>Employee</th><th>Event</th><th>Code</th><th>Status</th><th>Notes</th><th>Created By</th><th>Updated</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </section>`;
}

function groupRowsByPrimaryArea(rows: ExportScheduleRow[]) {
  const map = new Map<string, ExportScheduleRow[]>();
  rows.forEach((row) => {
    const area = row.primaryArea || 'other';
    if (!map.has(area)) map.set(area, []);
    map.get(area)!.push(row);
  });
  return Array.from(map.entries())
    .map(([area, areaRows]) => ({ area, rows: areaRows.sort((a, b) => a.employeeName.localeCompare(b.employeeName, 'en')) }))
    .sort((a, b) => areaSortRank(a.area) - areaSortRank(b.area) || a.area.localeCompare(b.area));
}

function areaSortRank(area: string) {
  const rank: Record<string, number> = {
    admin: 1,
    ambulatory: 2,
    education: 3,
    orientee: 4,
    cc_er: 5,
    cc: 5,
    er: 5,
    gc: 6,
    pft: 4,
    pr: 5,
    bronch: 6,
    bronchoscopy: 6,
    educator9d: 3,
  };
  return rank[String(area || '').toLowerCase()] || 99;
}

function countUnmatchedOrientees(days: CoverageDay[]) {
  const seen = new Set<string>();
  days.forEach((day) => {
    day.orienteeStaff.forEach((item: any) => {
      const status = String(item?.status || item?.assignmentStatus || item?.matchStatus || '').toLowerCase();
      const trainerId = String(item?.trainerEmployeeId || item?.trainerId || '').trim();
      const trainerName = String(item?.trainerName || item?.matchedTrainerName || '').trim();
      const unmatched = status.includes('unmatched') || status.includes('unassigned') || (!trainerId && !trainerName);
      if (!unmatched) return;
      const key = `${day.date}|${String(item?.employeeId || item?.employeeIdNormalized || item?.employeeName || '').trim()}|${String(item?.shiftCode || item?.code || '').trim()}`;
      seen.add(key);
    });
  });
  return seen.size;
}

async function writeOfficialScheduleWorkbook({
  options,
  dates,
  sections,
  events,
  summary,
  uri,
  exportId,
  generatedAt,
}: {
  options: OfficialScheduleExportOptions;
  dates: string[];
  sections: ExportShiftSection[];
  events: DashboardEventImpact[];
  summary: OfficialExportSummary;
  uri: string;
  exportId: string;
  generatedAt: Date;
}) {
  const wb = XLSX.utils.book_new();

  sections.forEach((section) => {
    const sheetRows: any[][] = [
      ['Official Schedule Export'],
      [`${formatDisplayDate(options.startDate)} - ${formatDisplayDate(options.endDate)}`, formatAreaLabel(options.area), section.title],
      ['Prepared By', options.preparedBy.employeeName, 'Approved By', options.approvedBy.employeeName],
      ['Generated by DutySync', generatedAt.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }), 'Export ID', exportId],
      [],
    ];
    const styleKinds = new Map<string, string>();
    groupRowsByPrimaryArea(section.rows).forEach((group) => {
      if (options.area === 'all') sheetRows.push([formatAreaLabel(group.area)]);
      sheetRows.push(['Employee', 'ID', ...dates.map(formatPdfDate)]);
      group.rows.forEach((row) => {
        const rowIndex = sheetRows.length;
        sheetRows.push([
          row.employeeName,
          row.employeeId || '',
          ...dates.map((date) => formatGridCellText(row.cells[date] || [])),
        ]);
        dates.forEach((date, dateIndex) => {
          const kind = exportCellVisualKind(row.cells[date] || []);
          if (kind) styleKinds.set(`${rowIndex}:${dateIndex + 2}`, kind);
        });
      });
      sheetRows.push([]);
    });
    sheetRows.push([]);
    sheetRows.push(['Prepared By Signature', '', 'Approved By Signature']);

    const ws = XLSX.utils.aoa_to_sheet(sheetRows);
    const dateWidth = dates.length >= 38 ? 5.2 : dates.length >= 32 ? 5.8 : dates.length >= 24 ? 6.6 : 8;
    ws['!cols'] = [{ wch: 26 }, { wch: 10 }, ...dates.map(() => ({ wch: dateWidth }))];
    (ws as any)['!margins'] = { left: 0.2, right: 0.2, top: 0.3, bottom: 0.3 };
    (ws as any)['!pageSetup'] = { orientation: 'landscape', paperSize: 9, fitToWidth: 1, fitToHeight: 0 };
    (ws as any)['!freeze'] = { xSplit: 2, ySplit: 5 };
    applyOfficialScheduleWorksheetStyles(ws, sheetRows, dates.length, styleKinds);
    XLSX.utils.book_append_sheet(wb, ws, safeSheetName(section.title));
  });

  if (options.includeEventAppendix) {
    const eventWs = XLSX.utils.aoa_to_sheet([
      ['Date', 'Shift', 'Employee', 'Event Type', 'Original Code', 'New Code', 'Status', 'Notes', 'Created By', 'Updated At'],
      ...events.map((event) => [
        event.startDate,
        formatShiftLabel((normalizeShift(event.shift) || 'both') as OfficialExportShift),
        event.employeeName,
        formatEventTypeLabel(event.eventType || event.eventTypeLabel),
        event.originalShiftCode || '',
        event.newShiftCode || event.code || '',
        formatStatusLabel(event.status),
        event.notes || '',
        event.createdByName || '',
        formatEventUpdatedAt(event.updatedAt),
      ]),
    ]);
    eventWs['!cols'] = [{ wch: 12 }, { wch: 10 }, { wch: 26 }, { wch: 18 }, { wch: 14 }, { wch: 14 }, { wch: 18 }, { wch: 28 }, { wch: 22 }, { wch: 16 }];
    (eventWs as any)['!pageSetup'] = { orientation: 'landscape', paperSize: 9, fitToWidth: 1, fitToHeight: 0 };
    XLSX.utils.book_append_sheet(wb, eventWs, 'Event Appendix');
  }

  if (options.includeSummary) {
    const summaryWs = XLSX.utils.aoa_to_sheet([
      ['Metric', 'Value'],
      ['Period Days', summary.dateCount],
      ['Schedule Changes', summary.eventCount],
      [],
      ['Area', 'Rows'],
      ...Object.keys(summary.areaTotals).sort((a, b) => areaSortRank(a) - areaSortRank(b) || a.localeCompare(b)).map((area) => [formatAreaLabel(area as OfficialExportArea), summary.areaTotals[area]]),
      [],
      ['Event Type', 'Count'],
      ...Object.keys(summary.eventTypeTotals).sort().map((eventType) => [formatEventTypeLabel(eventType), summary.eventTypeTotals[eventType]]),
    ]);
    summaryWs['!cols'] = [{ wch: 26 }, { wch: 14 }];
    (summaryWs as any)['!pageSetup'] = { orientation: 'landscape', paperSize: 9, fitToWidth: 1, fitToHeight: 0 };
    XLSX.utils.book_append_sheet(wb, summaryWs, 'Summary');
  }

  const base64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx', cellStyles: true } as any);
  await FileSystem.writeAsStringAsync(uri, base64, { encoding: FileSystem.EncodingType.Base64 });
}

function applyOfficialScheduleWorksheetStyles(ws: XLSX.WorkSheet, sheetRows: any[][], dateCount: number, styleKinds: Map<string, string>) {
  const range = XLSX.utils.decode_range(ws['!ref'] || 'A1:A1');
  for (let rowIndex = range.s.r; rowIndex <= range.e.r; rowIndex += 1) {
    for (let colIndex = range.s.c; colIndex <= range.e.c; colIndex += 1) {
      const address = XLSX.utils.encode_cell({ r: rowIndex, c: colIndex });
      const cell = ws[address] as any;
      if (!cell) continue;
      const value = String(cell.v || '').trim();
      const isTitleRow = rowIndex <= 3;
      const isTableHeader = value === 'Employee' || value === 'ID' || (rowIndex >= 5 && colIndex >= 2 && colIndex < 2 + dateCount && /^\d{1,2}\s[A-Z][a-z]{2}$/.test(value));
      const rowValues = sheetRows[rowIndex] || [];
      const isGroupRow = rowIndex >= 5 && rowValues.filter((item: any) => String(item || '').trim()).length === 1 && colIndex === 0;
      const styleKind = styleKinds.get(`${rowIndex}:${colIndex}`) || (colIndex >= 2 ? exportCellStyleKind(value) : '');
      cell.s = buildOfficialExportCellStyle({ isTitleRow, isTableHeader, isGroupRow, styleKind, isNameColumn: colIndex === 0, isIdColumn: colIndex === 1 });
    }
  }
}

type OfficialExportCellStyleOptions = {
  isTitleRow?: boolean;
  isTableHeader?: boolean;
  isGroupRow?: boolean;
  styleKind?: string;
  isNameColumn?: boolean;
  isIdColumn?: boolean;
};

function buildOfficialExportCellStyle(options: OfficialExportCellStyleOptions) {
  const base: any = {
    alignment: {
      horizontal: options.isNameColumn ? 'left' : 'center',
      vertical: 'center',
      wrapText: true,
    },
    border: {
      top: { style: 'thin', color: { rgb: 'DDE3EA' } },
      bottom: { style: 'thin', color: { rgb: 'DDE3EA' } },
      left: { style: 'thin', color: { rgb: 'DDE3EA' } },
      right: { style: 'thin', color: { rgb: 'DDE3EA' } },
    },
    font: { name: 'Arial', sz: 9, color: { rgb: '10213D' } },
  };
  if (options.isTitleRow) {
    return {
      ...base,
      font: { name: 'Arial', sz: options.isNameColumn ? 14 : 10, bold: true, color: { rgb: '10213D' } },
      fill: { patternType: 'solid', fgColor: { rgb: 'EEF3F9' } },
    };
  }
  if (options.isGroupRow) {
    return {
      ...base,
      font: { name: 'Arial', sz: 8, bold: true, color: { rgb: '536174' } },
      fill: { patternType: 'solid', fgColor: { rgb: 'F1F4F7' } },
      border: {
        top: { style: 'medium', color: { rgb: 'C9D1DB' } },
        bottom: { style: 'thin', color: { rgb: 'DDE3EA' } },
        left: { style: 'thin', color: { rgb: 'DDE3EA' } },
        right: { style: 'thin', color: { rgb: 'DDE3EA' } },
      },
    };
  }
  if (options.isTableHeader) {
    return {
      ...base,
      font: { name: 'Arial', sz: 8, bold: true, color: { rgb: 'FFFFFF' } },
      fill: { patternType: 'solid', fgColor: { rgb: '061B35' } },
    };
  }
  if (options.styleKind === 'leave-alert') {
    return {
      ...base,
      font: { name: 'Arial', sz: 9, bold: true, color: { rgb: 'A6423B' } },
      fill: { patternType: 'solid', fgColor: { rgb: 'FDECEA' } },
    };
  }
  if (options.styleKind === 'leave-planned') {
    return {
      ...base,
      font: { name: 'Arial', sz: 9, bold: true, color: { rgb: '25694D' } },
      fill: { patternType: 'solid', fgColor: { rgb: 'EAF5EE' } },
    };
  }
  if (options.styleKind === 'support') {
    return {
      ...base,
      font: { name: 'Arial', sz: 9, bold: true, color: { rgb: '6651C7' } },
      fill: { patternType: 'solid', fgColor: { rgb: 'F2EEFB' } },
    };
  }
  if (options.styleKind === 'change') {
    return {
      ...base,
      font: { name: 'Arial', sz: 9, bold: true, color: { rgb: '245B96' } },
      fill: { patternType: 'solid', fgColor: { rgb: 'EAF4FF' } },
    };
  }
  if (options.styleKind === 'attendance') {
    return {
      ...base,
      font: { name: 'Arial', sz: 9, bold: true, color: { rgb: '87631A' } },
      fill: { patternType: 'solid', fgColor: { rgb: 'FFF9E9' } },
    };
  }
  if (options.isNameColumn || options.isIdColumn) {
    return {
      ...base,
      font: { name: 'Arial', sz: 9, bold: options.isNameColumn, color: { rgb: '10213D' } },
      fill: { patternType: 'solid', fgColor: { rgb: 'F8FAFC' } },
    };
  }
  return base;
}

function exportCellStyleKind(value: string) {
  const text = String(value || '').toUpperCase();
  if (!text) return '';
  if (text.includes('->')) return 'change';
  if (/\b(OT|TO)(?:-|\b)/.test(text)) return 'support';
  if (/\b(ELV|LC)\b/.test(text)) return 'attendance';
  if (/\b(SL|EL|DL|A|ABS)\b/.test(text)) return 'leave-alert';
  if (/\b(V|AL|ACL|EF|EA|HL|ND|FD|PL|BL|STL|EXL|UL|ML|PTL|MTL|MTEL)\b/.test(text)) return 'leave-planned';
  return '';
}

function safeSheetName(value: string) {
  const cleaned = String(value || 'Schedule').replace(/[\\/?*\[\]:]/g, ' ').replace(/\s+/g, ' ').trim();
  return (cleaned || 'Schedule').slice(0, 31);
}

async function recordOfficialScheduleExport(options: OfficialScheduleExportOptions, result: OfficialScheduleExportResult) {
  await setDoc(doc(db, 'officialScheduleExports', result.exportId), {
    exportId: result.exportId,
    startDate: options.startDate,
    endDate: options.endDate,
    area: options.area,
    shift: options.shift,
    format: options.format,
    preparedBy: options.preparedBy,
    approvedBy: options.approvedBy,
    requestedBy: options.requestedBy || null,
    pdfFileName: result.pdfFileName || '',
    excelFileName: result.excelFileName || '',
    rowCount: result.summary.rowCount,
    eventCount: result.summary.eventCount,
    createdAt: serverTimestamp(),
  });
}

function buildExportSummary(rows: ExportScheduleRow[], events: DashboardEventImpact[], dates: string[], days: CoverageDay[]) {
  const areaTotals: Record<string, number> = {};
  const eventTypeTotals: Record<string, number> = {};
  const uniqueEmployees = new Set<string>();
  rows.forEach((row) => {
    areaTotals[row.primaryArea] = (areaTotals[row.primaryArea] || 0) + 1;
    uniqueEmployees.add(normalizeEmployeeId(row.employeeId) || normalizeNameKey(row.employeeName));
  });
  events.forEach((event) => {
    const key = event.eventType || event.eventTypeLabel || 'event';
    eventTypeTotals[key] = (eventTypeTotals[key] || 0) + 1;
  });
  return {
    dateCount: dates.length,
    rowCount: rows.length,
    eventCount: events.length,
    uniqueEmployeeCount: uniqueEmployees.size,
    unmatchedOrienteeCount: 0,
    pendingFollowUpCount: 0,
    areaTotals,
    eventTypeTotals,
  };
}

function normalizeEventImpact(id: string, raw: any): DashboardEventImpact {
  const startDate = String(raw?.startDate || '').trim();
  const endDate = String(raw?.endDate || startDate).trim();
  return {
    id,
    employeeId: String(raw?.employeeId || '').trim(),
    employeeIdNormalized: normalizeEmployeeId(raw?.employeeIdNormalized || raw?.employeeId),
    employeeName: String(raw?.employeeName || 'Employee').trim(),
    eventType: String(raw?.eventType || '').trim(),
    eventTypeLabel: String(raw?.eventTypeLabel || raw?.eventType || 'Event').trim(),
    status: String(raw?.status || '').trim(),
    startDate,
    endDate,
    affectedDates: Array.isArray(raw?.affectedDates) ? raw.affectedDates.map((item: any) => String(item || '').trim()).filter(Boolean) : [],
    shift: String(raw?.shift || '').trim().toLowerCase(),
    area: normalizeEventArea(raw?.area),
    originalShiftCode: String(raw?.originalShiftCode || '').trim(),
    newShiftCode: String(raw?.newShiftCode || '').trim(),
    code: String(raw?.code || '').trim(),
    hours: Number(raw?.hours) || 0,
    notes: String(raw?.notes || raw?.comment || raw?.reason || '').trim(),
    createdByName: String(raw?.createdByName || raw?.createdBy || raw?.submittedByName || '').trim(),
    updatedAt: raw?.updatedAt || raw?.closedAt || raw?.createdAt || null,
  };
}

function isAdminSourceMember(member: any) {
  const tokens = getAdminSourceTokens(member);

  return tokens.some((token) => (
    token === 'admin'
    || token === 'adminday'
    || token === 'adminnight'
    || token === 'supervisor'
    || token === 'supervisorday'
    || token === 'supervisornight'
  ));
}

function getAdminSourceTokens(member: any) {
  return [
    member?.rosterType,
    member?.sourceRosterType,
    member?.coverageType,
    member?.coverageGroup,
    member?.sourceGroup,
    member?.source,
    member?.section,
    member?.group,
    member?.category,
    member?.categoryLabel,
    member?.area,
    member?.areaLabel,
  ].map(normalizeAdminSourceToken).filter(Boolean);
}

function normalizeAdminSourceToken(value: any) {
  return String(value || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

function eventAppliesOnDate(event: DashboardEventImpact, date: string) {
  if (!ACTIVE_EVENT_IMPACT_STATUSES.includes(event.status)) return false;
  if (event.affectedDates.includes(date)) return true;
  return !!event.startDate && !!event.endDate && event.startDate <= date && event.endDate >= date;
}

function collectOnDutyStaff(docs: any[], shift: 'day' | 'night') {
  const field = shift === 'night' ? 'onDutyStaffNight' : 'onDutyStaffDay';
  const seen = new Set<string>();
  const staff: OnDutyStaffMember[] = [];
  docs.forEach((docItem) => {
    const list = Array.isArray(docItem?.[field]) ? docItem[field] : [];
    list.forEach((item: any) => {
      const employeeId = String(item?.employeeIdNormalized || item?.employeeId || '').trim();
      const employeeName = String(item?.employeeName || '').trim();
      const area = String(item?.area || item?.category || docItem?.rosterType || '').trim().toLowerCase();
      const shiftCode = String(item?.shiftCode || '').trim();
      if (!employeeName || !area || !shiftCode || isOrienteeShiftCode(shiftCode)) return;
      const key = `${area}|${employeeId || employeeName}|${shiftCode}|${shift}`;
      if (seen.has(key)) return;
      seen.add(key);
      staff.push({
        employeeId: String(item?.employeeId || '').trim(),
        employeeIdNormalized: employeeId,
        employeeName,
        rosterType: String(item?.rosterType || docItem?.rosterType || '').trim(),
        area,
        areaLabel: area.toUpperCase(),
        shift,
        shiftCode,
        shiftLabel: String(item?.shiftLabel || '').trim(),
      });
    });
  });
  return sortStaffMembers(staff);
}

function collectCoverageStaff(docs: any[]) {
  const seen = new Set<string>();
  const staff: OnDutyStaffMember[] = [];
  docs.forEach((docItem) => {
    const list = Array.isArray(docItem?.coverageStaff) ? docItem.coverageStaff : [];
    list.forEach((item: any) => {
      const employeeId = String(item?.employeeIdNormalized || item?.employeeId || '').trim();
      const employeeName = String(item?.employeeName || '').trim();
      const category = String(item?.category || item?.area || docItem?.rosterType || '').trim().toLowerCase();
      const shiftCode = String(item?.shiftCode || '').trim();
      if (!employeeName || !category || !shiftCode || isOrienteeShiftCode(shiftCode)) return;
      const key = `${category}|${employeeId || employeeName}|${shiftCode}`;
      if (seen.has(key)) return;
      seen.add(key);
      staff.push({
        employeeId: String(item?.employeeId || '').trim(),
        employeeIdNormalized: employeeId,
        employeeName,
        rosterType: String(item?.rosterType || docItem?.rosterType || '').trim(),
        area: String(item?.area || category).trim().toLowerCase(),
        areaLabel: String(item?.areaLabel || item?.area || category).trim().toUpperCase(),
        category,
        categoryLabel: String(item?.categoryLabel || category).trim(),
        shift: String(item?.shift || '').trim(),
        shiftCode,
        shiftLabel: String(item?.shiftLabel || '').trim(),
      });
    });
  });
  return sortStaffMembers(staff);
}

function collectOrienteeStaff(docs: any[]) {
  return docs.flatMap((docItem) => (Array.isArray(docItem?.orienteeStaff) ? docItem.orienteeStaff : []));
}

function eventMatchesMember(member: OnDutyStaffMember, event: DashboardEventImpact) {
  const eventId = event.employeeIdNormalized || normalizeEmployeeId(event.employeeId);
  const memberId = normalizeEmployeeId(member.employeeIdNormalized || member.employeeId);
  if (eventId && memberId && eventId === memberId) return true;
  if (eventId) return false;
  const eventCode = String(event.originalShiftCode || '').trim().toUpperCase();
  if (eventCode && String(member.shiftCode || '').trim().toUpperCase() === eventCode) return true;
  return false;
}

function findEventEmployee(list: OnDutyStaffMember[], event: DashboardEventImpact) {
  return list.find((member) => eventMatchesMember(member, event)) || null;
}

function removeEventEmployee(list: OnDutyStaffMember[], event: DashboardEventImpact) {
  const index = list.findIndex((member) => eventMatchesMember(member, event));
  if (index >= 0) list.splice(index, 1);
}

function markEventEmployeeUnavailable(list: OnDutyStaffMember[], event: DashboardEventImpact) {
  const member = findEventEmployee(list, event);
  if (!member) return;
  const code = getEventExportCode(event);
  member.shiftCode = code;
  member.shiftLabel = code;
  member.adjustmentStatus = event.eventType || 'unavailable_event';
}

function getEventExportCode(event: DashboardEventImpact) {
  const eventKey = normalizeEventExportKey(event.eventType || '');
  const explicit = compactShiftCode(event.code || event.newShiftCode || '');
  const explicitUpper = explicit.toUpperCase();

  if (event.eventType === 'booking_leave') {
    const labelMapped = EVENT_EXPORT_CODES[normalizeEventExportKey(event.eventTypeLabel || '')];
    if (explicit && !['LV', 'LEAVE'].includes(explicitUpper)) return explicit;
    if (labelMapped) return labelMapped;
  } else if (explicit && !['LV', 'LEAVE'].includes(explicitUpper)) {
    return explicit;
  }

  const mapped = EVENT_EXPORT_CODES[eventKey] || EVENT_EXPORT_CODES[normalizeEventExportKey(event.eventTypeLabel || '')];
  if (mapped) return mapped;
  return compactShiftCode(event.eventTypeLabel || 'EVT') || 'EVT';
}

function normalizeEventExportKey(value: any) {
  const key = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

  const aliases: Record<string, string> = {
    annual: 'annual_leave',
    vacation: 'annual_leave',
    vacation_leave: 'annual_leave',
    annual_leave: 'annual_leave',
    sick: 'sick_leave',
    sick_leave: 'sick_leave',
    emergency: 'emergency_leave',
    emergency_leave: 'emergency_leave',
    death: 'death_leave',
    death_leave: 'death_leave',
    accompany: 'accompany_leave',
    accompany_leave: 'accompany_leave',
    absence: 'absence',
    absent: 'absence',
    eid_al_fiter: 'eid_alfitr_leave',
    eid_alfiter: 'eid_alfitr_leave',
    eid_al_fitr: 'eid_alfitr_leave',
    eid_alfitr: 'eid_alfitr_leave',
    eid_fitr: 'eid_alfitr_leave',
    eid_al_adha: 'eid_aladha_leave',
    eid_aladha: 'eid_aladha_leave',
    eid_adha: 'eid_aladha_leave',
    national_day: 'national_day_leave',
    saudi_national_day: 'national_day_leave',
    saudi_foundation_day: 'saudi_foundation_day_leave',
    foundation_day: 'saudi_foundation_day_leave',
    professional: 'professional_leave',
    professional_leave: 'professional_leave',
    marriage: 'marriage_leave',
    marriage_leave: 'marriage_leave',
    paternity: 'paternity_leave',
    paternity_leave: 'paternity_leave',
    maternity: 'maternity_leave',
    maternity_leave: 'maternity_leave',
    maternity_extended: 'maternity_extended_leave',
    maternity_extended_leave: 'maternity_extended_leave',
    business: 'business_leave',
    business_leave: 'business_leave',
    hajj: 'hajj_leave',
    hajj_leave: 'hajj_leave',
    unpaid: 'unpaid_leave',
    unpaid_leave: 'unpaid_leave',
    time_owing: 'time_owing',
    overtime: 'overtime',
  };

  return aliases[key] || key;
}

function takeEventEmployee(list: OnDutyStaffMember[], event: DashboardEventImpact) {
  const index = list.findIndex((member) => eventMatchesMember(member, event));
  if (index < 0) return null;
  const [member] = list.splice(index, 1);
  return member;
}

function eventPersonKey(event: DashboardEventImpact, date: string, shift: string) {
  const id = event.employeeIdNormalized || normalizeEmployeeId(event.employeeId);
  const code = String(event.originalShiftCode || event.code || '').trim().toUpperCase();
  return `${date}|${shift}|${id || code || event.id}`;
}

function inferAreaFromShiftCode(code: any, fallback: string) {
  const base = normalizeEventArea(fallback) || '';
  const result = classifyScheduleCode(code, { rosterType: base });
  if (['cc', 'gc', 'er', 'cctt_bronch', 'ambulatory', 'education'].includes(String(result.area || ''))) return result.area || base;
  return base;
}

function normalizeEventArea(value: any) {
  const area = String(value || '').trim().toLowerCase();
  if (area === 'critical_care') return 'cc';
  if (area === 'general_care') return 'gc';
  if (area === 'clinic') return 'ambulatory';
  if (area === 'bronch') return 'bronchoscopy';
  return area;
}

function isClinicArea(area: string) {
  return ['pft', 'pr', 'bronchoscopy', 'bronch', 'racd', 'ambulatory', 'educator9d', 'education'].includes(String(area || '').toLowerCase());
}

function usesCoverageStaff(area: string) {
  return isClinicArea(area) || String(area || '').toLowerCase() === 'cctt_bronch';
}

function coverageStaffAreaLabel(area: string) {
  return String(area || '').toLowerCase() === 'cctt_bronch' ? 'CCTT + Bronch' : String(area || '').toUpperCase();
}

function normalizeShift(value: any): 'day' | 'night' | '' {
  const shift = String(value || '').trim().toLowerCase();
  if (shift === 'night' || shift === 'n') return 'night';
  if (shift === 'day' || shift === 'd') return 'day';
  return '';
}

function deduplicateStaff(staff: OnDutyStaffMember[]) {
  const seen = new Set<string>();
  return staff.filter((member) => {
    const key = staffKey(member);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function staffKey(member: OnDutyStaffMember) {
  const id = normalizeEmployeeId(member.employeeIdNormalized || member.employeeId);
  const name = String(member.employeeName || '').trim().toLowerCase().replace(/\s+/g, '_');
  const code = String(member.shiftCode || '').trim().toUpperCase();
  return [id || name || 'staff', code || 'code'].join('|');
}

function sortStaffMembers(staff: OnDutyStaffMember[]) {
  return [...staff].sort((a, b) => a.employeeName.localeCompare(b.employeeName, 'en'));
}

function normalizeEmployeeId(value: any) {
  const cleaned = String(value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!cleaned) return '';
  return /^\d+$/.test(cleaned) ? cleaned.replace(/^0+/, '') : cleaned;
}

function enumerateDates(startDate: string, endDate: string) {
  const start = parseIsoDate(startDate);
  const end = parseIsoDate(endDate);
  if (!start || !end) return [];
  const dates: string[] = [];
  const cursor = new Date(start);
  while (cursor <= end) {
    dates.push(toIsoDate(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return dates;
}

function parseIsoDate(value: any) {
  if (!isIsoDate(value)) return null;
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function isIsoDate(value: any) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));
}

function toIsoDate(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function daysBetween(start: Date, end: Date) {
  const a = new Date(start.getFullYear(), start.getMonth(), start.getDate()).getTime();
  const b = new Date(end.getFullYear(), end.getMonth(), end.getDate()).getTime();
  return Math.round((b - a) / 86400000);
}

function buildExportFileBase(options: OfficialScheduleExportOptions, exportId: string) {
  return [
    'DutySync',
    'Official-Schedule',
    options.startDate,
    options.endDate,
    options.area,
    options.shift,
    exportId.slice(-6),
  ].join('_').replace(/[^A-Za-z0-9_-]+/g, '-');
}

async function loadImageDataUri(uri: string) {
  try {
    if (!uri) return '';
    if (uri.startsWith('data:image/')) return uri;
    const base64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
    return `data:${guessImageMime(uri)};base64,${base64}`;
  } catch (error) {
    console.log('Official export organization logo skipped:', error);
    return '';
  }
}

function guessImageMime(uri: string) {
  const lower = String(uri || '').toLowerCase();
  if (lower.includes('.jpg') || lower.includes('.jpeg')) return 'image/jpeg';
  return 'image/png';
}

function formatAreaLabel(area: OfficialExportArea | string) {
  const value = String(area || '').toLowerCase();
  if (value === 'all') return 'All Areas';
  if (value === 'admin') return 'Admin';
  if (value === 'cc_er') return 'CC + ER';
  if (value === 'orientee') return 'Orientee';
  if (value === 'cc') return 'CC';
  if (value === 'gc') return 'GC';
  if (value === 'er') return 'ER';
  if (value === 'pft') return 'PFT';
  if (value === 'pr') return 'PR';
  if (value === 'bronch' || value === 'bronchoscopy') return 'Bronchoscopy';
  if (value === 'ambulatory') return 'Ambulatory';
  if (value === 'education' || value === 'educator9d') return 'Education';
  if (value === 'respiratoryassistance' || value === 'respiratory_assistance') return 'Respiratory Assistance';
  return value ? value.toUpperCase() : 'Area';
}

function formatShiftLabel(shift: OfficialExportShift | string) {
  const value = String(shift || '').toLowerCase();
  if (value === 'both') return 'Day and Night';
  if (value === 'day') return 'Day';
  if (value === 'night') return 'Night';
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : 'Shift';
}

function formatEventTypeLabel(value: string) {
  const key = String(value || '').trim().toLowerCase();
  const labels: Record<string, string> = {
    sick_leave: 'Sick Leave',
    annual_leave: 'Annual Leave',
    emergency_leave: 'Emergency Leave',
    death_leave: 'Death Leave',
    accompany_leave: 'Accompany Leave',
    absence: 'Absence',
    eid_alfitr_leave: 'Eid AlFitr',
    eid_al_fitr_leave: 'Eid AlFitr',
    eid_fitr_leave: 'Eid AlFitr',
    eid_aladha_leave: 'Eid AlAdha',
    eid_al_adha_leave: 'Eid AlAdha',
    eid_adha_leave: 'Eid AlAdha',
    national_day_leave: 'National Day',
    saudi_foundation_day_leave: 'Saudi Foundation Day',
    foundation_day_leave: 'Saudi Foundation Day',
    professional_leave: 'Professional Leave',
    marriage_leave: 'Marriage Leave',
    paternity_leave: 'Paternity Leave',
    maternity_leave: 'Maternity Leave',
    maternity_extended_leave: 'Maternity Extended Leave',
    business_leave: 'Business Leave',
    hajj_leave: 'Hajj Leave',
    unpaid_leave: 'Unpaid Leave',
    booking_leave: 'Leave Booking',
    overtime: 'Overtime',
    time_owing: 'Time Owing',
    code_change: 'Code Change',
    early_leave: 'Early Leave',
    late_coming: 'Late Coming',
  };
  if (labels[key]) return labels[key];
  return key ? key.replace(/_/g, ' ').replace(/\b\w/g, (match) => match.toUpperCase()) : 'Event';
}

function formatStatusLabel(value: string) {
  const key = String(value || '').trim().toLowerCase();
  if (!key) return '-';
  return key.replace(/_/g, ' ').replace(/\b\w/g, (match) => match.toUpperCase());
}

function formatEventUpdatedAt(value: any) {
  try {
    const date = typeof value?.toDate === 'function' ? value.toDate() : value instanceof Date ? value : value?.seconds ? new Date(value.seconds * 1000) : null;
    if (!date || Number.isNaN(date.getTime())) return '-';
    return date.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    return '-';
  }
}

function isWeekendDate(value: string) {
  const date = parseIsoDate(value);
  if (!date) return false;
  const day = date.getDay();
  return day === 5 || day === 6;
}

function formatDisplayDate(value: string) {
  const date = parseIsoDate(value);
  return date ? date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : value;
}

function formatPdfDate(value: string) {
  const date = parseIsoDate(value);
  if (!date) return value;
  const day = date.toLocaleDateString('en-US', { weekday: 'short' });
  return `${date.getDate()} ${day}`;
}

function normalizeNameKey(value: any) {
  return String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

function escapeHtml(value: any) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
