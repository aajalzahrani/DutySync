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

const COVERAGE_TYPES = [
  'cc',
  'gc',
  'admin',
  'adminDay',
  'adminNight',
  'adminday',
  'adminnight',
  'supervisorDay',
  'supervisorNight',
  'supervisorday',
  'supervisornight',
  'ambulatory',
  'er',
  'education',
];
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
  skipAreaGrouping?: boolean;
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
  const [coverageDocsByDate, eventImpactsByDate] = await Promise.all([
    loadCoverageDocsByDates(dates),
    loadActiveEventImpactMap(dates),
  ]);

  const coverageDays = dates.map((date) => {
    const docs = coverageDocsByDate[date] || COVERAGE_TYPES.map((type) => ({ rosterType: type }));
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

async function loadCoverageDocsByDates(dates: string[]) {
  const uniqueDates = Array.from(new Set(dates.filter(Boolean)));
  const snaps = await Promise.all(
    uniqueDates.flatMap((date) => COVERAGE_TYPES.map((type) => getDoc(doc(db, 'rosterDailyCoverage', `${date}_${type}`)))),
  );
  const docsByDate: Record<string, any[]> = {};
  uniqueDates.forEach((date, dateIndex) => {
    docsByDate[date] = COVERAGE_TYPES.map((type, typeIndex) => {
      const snap = snaps[(dateIndex * COVERAGE_TYPES.length) + typeIndex];
      return { rosterType: type, ...(snap.exists() ? snap.data() : {}) };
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
  return {
    date,
    activeShift,
    onDutyStaffDay: collectOnDutyStaff(docs, 'day'),
    onDutyStaffNight: collectOnDutyStaff(docs, 'night'),
    coverageStaff: collectCoverageStaff(docs),
    orienteeStaff: collectOrienteeStaff(docs),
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
      const updated: OnDutyStaffMember = {
        ...member,
        area: nextArea,
        areaLabel: coverageStaffAreaLabel(nextArea),
        category: usesCoverageStaff(nextArea) ? nextArea : (member.category === 'cctt_bronch' ? undefined : member.category),
        categoryLabel: usesCoverageStaff(nextArea) ? coverageStaffAreaLabel(nextArea) : (member.category === 'cctt_bronch' ? undefined : member.categoryLabel),
        shift,
        shiftCode: nextCode,
        shiftLabel: `${member.shiftCode} -> ${nextCode}`,
      };
      (usesCoverageStaff(nextArea) ? coverageStaff : sourceList).push(updated);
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
  const sharedRows = mergeExportRows([...dayRows, ...nightRows]);
  const sections: ExportShiftSection[] = [];

  const addSection = (key: string, title: string, rows: ExportScheduleRow[]) => {
    if (!rows.length) return;
    sections.push({ key, title, rows: mergeExportRows(rows), skipAreaGrouping: true });
  };

  addSection('admin', 'Admin', sharedRows.filter((row) => row.primaryArea === 'admin'));
  addSection('ambulatory', 'Ambulatory', sharedRows.filter((row) => row.primaryArea === 'ambulatory'));
  addSection('education', 'Education', sharedRows.filter((row) => row.primaryArea === 'education'));
  addSection('orientee', 'Orientee', buildOrienteeScheduleRows(days, options, { includeDay, includeNight }));
  if (includeDay) addSection('cc_er_day', 'CC + ER Day', sharedRows.filter((row) => row.primaryArea === 'cc_er' && row.shift === 'day'));
  if (includeNight) addSection('cc_er_night', 'CC + ER Night', sharedRows.filter((row) => row.primaryArea === 'cc_er' && row.shift === 'night'));
  if (includeDay) addSection('gc_day', 'GC Day', sharedRows.filter((row) => row.primaryArea === 'gc' && row.shift === 'day'));
  if (includeNight) addSection('gc_night', 'GC Night', sharedRows.filter((row) => row.primaryArea === 'gc' && row.shift === 'night'));

  return sections;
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
        });
      }
      const row = map.get(key)!;
      if (area && !row.areas.includes(area)) row.areas.push(area);
      if (!row.employeeId && (member.employeeId || member.employeeIdNormalized)) row.employeeId = String(member.employeeId || member.employeeIdNormalized || '').trim();
      row.cells[day.date] = row.cells[day.date] || [];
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
        });
      }
      const row = map.get(key)!;
      row.cells[day.date] = row.cells[day.date] || [];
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
      map.set(key, { ...row, areas: [...row.areas], cells: { ...row.cells } });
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

  row.areas.forEach((area) => addScore(areaScores, area, 1));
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
      || (areaScores[b] || 0) - (areaScores[a] || 0)
      || exportGroupSortWeight(a) - exportGroupSortWeight(b)
    )[0];
  }

  const nonEmptyCodes = codes.filter((code) => !isScheduleSourceLabel(code));
  const adminOnlyByCode = nonEmptyCodes.length > 0 && nonEmptyCodes.every((code) => isStrictAdminExportCode(code));
  if (adminOnlyByCode) return 'admin';

  const operationalByArea = operationalGroups.filter((group) => areaScores[group]);
  if (operationalByArea.length) {
    return operationalByArea.sort((a, b) =>
      (areaScores[b] || 0) - (areaScores[a] || 0)
      || exportGroupSortWeight(a) - exportGroupSortWeight(b)
    )[0];
  }

  if (areaScores.admin && !nonEmptyCodes.length) return 'admin';
  return normalizeExportAreaGroup(row.primaryArea || row.areas[0]) === 'admin' ? 'education' : normalizeExportAreaGroup(row.primaryArea || row.areas[0]) || 'other';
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
  if (area === 'rh' || area === 'racd') return 'rh';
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

function formatCellCodes(codes: string[]) {
  const unique = Array.from(new Set((codes || []).map((code) => compactShiftCode(code)).filter(Boolean)));
  const visible = unique.slice(0, 3);
  const extra = unique.length - visible.length;
  return `${visible.join(' / ')}${extra > 0 ? ` / +${extra}` : ''}`;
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
  const title = 'Official Schedule Export';
  const areaLabel = formatAreaLabel(options.area);
  const shiftLabel = formatShiftLabel(options.shift);
  const generatedText = generatedAt.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
  const appendix = options.includeEventAppendix ? buildEventAppendixHtml(events) : '';
  const summaryHtml = options.includeSummary ? buildSummaryHtml(summary, options) : '';
  const sectionHtml = sections.map((section, sectionIndex) => buildScheduleSectionHtml(section, dates, options, sectionIndex === 0)).join('');

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  @page {
    size: A4 landscape;
    margin: 8mm;
    @bottom-center {
      content: "Generated by DutySync | Page " counter(page) " of " counter(pages);
      font-size: 7px;
      color: #7D8798;
    }
  }
  * { box-sizing: border-box; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif; color: #10213D; margin: 0; }
  .topbar { display: grid; grid-template-columns: 120px 1fr 150px; align-items: center; gap: 12px; margin-bottom: 8px; }
  .logoBox { min-height: 48px; display: flex; align-items: center; justify-content: flex-start; }
  .logo { max-width: 104px; max-height: 48px; object-fit: contain; display: block; }
  .generated { text-align: right; color: #6E7788; font-size: 8px; line-height: 13px; font-weight: 800; }
  .header { text-align: center; }
  h1 { margin: 0; font-size: 18px; letter-spacing: 0; }
  h2 { margin: 0 0 7px; font-size: 14px; }
  .meta { margin-top: 5px; color: #6E7788; font-size: 9px; font-weight: 700; }
  .panel { border: 1px solid #DDE3EA; border-radius: 10px; padding: 8px; margin: 7px 0; }
  .meta-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; text-align: left; }
  .label { color: #7D8798; font-size: 8px; font-weight: 800; text-transform: uppercase; }
  .value { color: #10213D; font-size: 10px; font-weight: 800; margin-top: 2px; }
  table { border-collapse: collapse; width: 100%; table-layout: fixed; font-size: ${dates.length > 32 ? '6.2px' : '7px'}; }
  thead { display: table-header-group; }
  tr { page-break-inside: avoid; }
  th, td { border: 1px solid #DDE3EA; padding: 3px 2px; text-align: center; vertical-align: middle; }
  th { background: #061B35; color: #fff; font-weight: 800; }
  .name { width: 132px; text-align: left; font-weight: 800; }
  .id { width: 48px; }
  .date-col { width: ${dates.length > 32 ? '18px' : '22px'}; }
  .weekend { background: #EEF9F2; }
  .cell-unavailable { background: #FBE7E4; color: #B14B44; font-weight: 900; }
  .cell-support { background: #FFF2D8; color: #9B6B10; font-weight: 900; }
  .cell-change { background: #EAF4FF; color: #245B96; font-weight: 900; }
  .cell-attendance { background: #FFF9E9; color: #87631A; font-weight: 900; }
  .area-title { margin: 9px 0 5px; font-size: 10px; color: #6E7788; font-weight: 900; text-transform: uppercase; }
  .legend { display: flex; gap: 10px; font-size: 8px; color: #6E7788; margin-top: 6px; }
  .signatures { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-top: 10px; break-inside: avoid; }
  .signature { border: 1px solid #DDE3EA; border-radius: 10px; padding: 10px; min-height: 62px; }
  .line { border-bottom: 1px solid #10213D; margin-top: 18px; height: 1px; }
  .page-break { page-break-before: always; }
  .summary-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
  .summary-box { background: #FFF9F2; border: 1px solid #F0E4D8; border-radius: 10px; padding: 8px; }
  .appendix-table { font-size: 8px; }
</style>
</head>
<body>
  <div class="topbar">
    <div class="logoBox">${logo ? `<img class="logo" src="${logo}" />` : ''}</div>
    <div class="header">
      <h1>${escapeHtml(title)}</h1>
      <div class="meta">${escapeHtml(formatDisplayDate(options.startDate))} - ${escapeHtml(formatDisplayDate(options.endDate))} | ${escapeHtml(areaLabel)} | ${escapeHtml(shiftLabel)}</div>
    </div>
    <div class="generated">${escapeHtml(generatedText)}</div>
  </div>
  ${summaryHtml}
  ${sectionHtml}
  ${appendix}
  <div class="signatures">
    <div class="signature"><div class="label">Prepared By Signature</div><div class="line"></div><div class="value">${escapeHtml(options.preparedBy.employeeName)}</div></div>
    <div class="signature"><div class="label">Approved By Signature</div><div class="line"></div><div class="value">${escapeHtml(options.approvedBy.employeeName)}</div></div>
  </div>
  <div class="label" style="margin-top:8px; text-align:center;">Generated by DutySync | Export ID: ${escapeHtml(exportId)}</div>
</body>
</html>`;
}

function buildScheduleSectionHtml(section: ExportShiftSection, dates: string[], options: OfficialScheduleExportOptions, pageBreak: boolean) {
  const dateHeaders = dates.map((date) => `<th class="date-col ${isWeekendDate(date) ? 'weekend' : ''}"><span>${escapeHtml(formatPdfDate(date))}</span></th>`).join('');
  const groups = section.skipAreaGrouping ? [{ area: section.key, rows: section.rows }] : groupRowsByPrimaryArea(section.rows);
  const groupedHtml = groups.map((group) => {
    const bodyRows = group.rows.map((row) => {
      const cells = dates.map((date) => {
        const value = formatCellCodes(row.cells[date] || []);
        return `<td class="${isWeekendDate(date) ? 'weekend ' : ''}${eventCellClass(value)}">${escapeHtml(value)}</td>`;
      }).join('');
      return `<tr><td class="name">${escapeHtml(row.employeeName)}</td><td class="id">${escapeHtml(row.employeeId || '-')}</td>${cells}</tr>`;
    }).join('');
    const title = options.area === 'all' && !section.skipAreaGrouping ? `<div class="area-title">${escapeHtml(formatAreaLabel(group.area))}</div>` : '';
    return `${title}<table><thead><tr><th class="name">Employee</th><th class="id">ID</th>${dateHeaders}</tr></thead><tbody>${bodyRows}</tbody></table>`;
  }).join('');
  return `<div class="${pageBreak ? 'page-break ' : ''}panel"><h2>${escapeHtml(section.title)}</h2>${groupedHtml}</div>`;
}

function buildSummaryHtml(summary: OfficialExportSummary, options: OfficialScheduleExportOptions) {
  const areaItems = Object.keys(summary.areaTotals).sort((a, b) => areaSortRank(a) - areaSortRank(b) || a.localeCompare(b)).map((key) => (
    `<div class="summary-box"><div class="label">${escapeHtml(formatAreaLabel(key as OfficialExportArea))}</div><div class="value">${summary.areaTotals[key]}</div></div>`
  )).join('');
  const eventItems = Object.keys(summary.eventTypeTotals).sort().slice(0, 8).map((key) => (
    `<div class="summary-box"><div class="label">${escapeHtml(formatEventTypeLabel(key))}</div><div class="value">${summary.eventTypeTotals[key]}</div></div>`
  )).join('');
  const executiveTitle = options.area === 'all' ? 'Schedule Summary' : 'Summary';
  return `<div class="panel" style="margin-top: 10px;"><div class="label">${escapeHtml(executiveTitle)}</div><div class="summary-grid" style="margin-top: 6px;">
    <div class="summary-box"><div class="label">Period</div><div class="value">${summary.dateCount} days</div></div>
    <div class="summary-box"><div class="label">Schedule Changes</div><div class="value">${summary.eventCount}</div></div>
    ${areaItems}
    ${eventItems}
  </div></div>`;
}

function buildEventAppendixHtml(events: DashboardEventImpact[]) {
  if (!events.length) return '';
  const rows = events.map((event) => `<tr>
    <td>${escapeHtml(formatDisplayDate(event.startDate))}</td>
    <td>${escapeHtml(formatShiftLabel((normalizeShift(event.shift) || 'both') as OfficialExportShift))}</td>
    <td>${escapeHtml(event.employeeName)}</td>
    <td>${escapeHtml(formatEventTypeLabel(event.eventType || event.eventTypeLabel))}</td>
    <td>${escapeHtml(event.originalShiftCode || '-')}</td>
    <td>${escapeHtml(event.newShiftCode || event.code || '-')}</td>
    <td>${escapeHtml(formatStatusLabel(event.status))}</td>
    <td>${escapeHtml(event.notes || '-')}</td>
    <td>${escapeHtml(event.createdByName || '-')}</td>
    <td>${escapeHtml(formatEventUpdatedAt(event.updatedAt))}</td>
  </tr>`).join('');
  return `<div class="panel"><div class="header"><h1>Event Appendix</h1></div><table class="appendix-table">
    <thead><tr><th>Date</th><th>Shift</th><th>Employee</th><th>Event Type</th><th>Original Code</th><th>New Code</th><th>Status</th><th>Notes</th><th>Created By</th><th>Updated At</th></tr></thead>
    <tbody>${rows}</tbody>
  </table></div>`;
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

function eventCellClass(value: string) {
  const text = String(value || '').toUpperCase();
  if (!text) return '';
  if (text.includes('->')) return 'cell-change';
  if (/\b(OT|TO)-/.test(text) || text === 'OT' || text === 'TO') return 'cell-support';
  if (/\b(ELV|LC)\b/.test(text)) return 'cell-attendance';
  if (/\b(SL|AL|EL|DL|ACL|ABS|EF|EA|V|HL|ND|FD|PL|BL|STL|EXL|UL|ML|PTL|MTL|MTEL)\b/.test(text)) return 'cell-unavailable';
  return '';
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
    groupRowsByPrimaryArea(section.rows).forEach((group) => {
      if (options.area === 'all' && !section.skipAreaGrouping) sheetRows.push([formatAreaLabel(group.area)]);
      sheetRows.push(['Employee', 'ID', ...dates.map(formatPdfDate)]);
      group.rows.forEach((row) => {
        sheetRows.push([
          row.employeeName,
          row.employeeId || '',
          ...dates.map((date) => formatCellCodes(row.cells[date] || [])),
        ]);
      });
      sheetRows.push([]);
    });
    sheetRows.push([]);
    sheetRows.push(['Prepared By Signature', '', 'Approved By Signature']);

    const ws = XLSX.utils.aoa_to_sheet(sheetRows);
    ws['!cols'] = [{ wch: 28 }, { wch: 12 }, ...dates.map(() => ({ wch: 9 }))];
    (ws as any)['!margins'] = { left: 0.25, right: 0.25, top: 0.35, bottom: 0.35 };
    (ws as any)['!pageSetup'] = { orientation: 'landscape', paperSize: 9, fitToWidth: 1, fitToHeight: 0 };
    (ws as any)['!freeze'] = { xSplit: 1, ySplit: 5 };
    applyOfficialScheduleWorksheetStyles(ws, sheetRows, dates.length);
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

function applyOfficialScheduleWorksheetStyles(ws: XLSX.WorkSheet, _sheetRows: any[][], dateCount: number) {
  const range = XLSX.utils.decode_range(ws['!ref'] || 'A1:A1');
  for (let rowIndex = range.s.r; rowIndex <= range.e.r; rowIndex += 1) {
    for (let colIndex = range.s.c; colIndex <= range.e.c; colIndex += 1) {
      const address = XLSX.utils.encode_cell({ r: rowIndex, c: colIndex });
      const cell = ws[address] as any;
      if (!cell) continue;
      const value = String(cell.v || '').trim();
      const isTitleRow = rowIndex <= 3;
      const isTableHeader = value === 'Employee' || value === 'ID' || (rowIndex >= 5 && colIndex >= 2 && colIndex < 2 + dateCount && /^\d{1,2}\s[A-Z][a-z]{2}$/.test(value));
      const styleKind = colIndex >= 2 ? exportCellStyleKind(value) : '';
      cell.s = buildOfficialExportCellStyle({ isTitleRow, isTableHeader, styleKind, isNameColumn: colIndex === 0, isIdColumn: colIndex === 1 });
    }
  }
}

type OfficialExportCellStyleOptions = {
  isTitleRow?: boolean;
  isTableHeader?: boolean;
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
  if (options.isTableHeader) {
    return {
      ...base,
      font: { name: 'Arial', sz: 8, bold: true, color: { rgb: 'FFFFFF' } },
      fill: { patternType: 'solid', fgColor: { rgb: '061B35' } },
    };
  }
  if (options.styleKind === 'unavailable') {
    return {
      ...base,
      font: { name: 'Arial', sz: 9, bold: true, color: { rgb: 'B14B44' } },
      fill: { patternType: 'solid', fgColor: { rgb: 'FBE7E4' } },
    };
  }
  if (options.styleKind === 'support') {
    return {
      ...base,
      font: { name: 'Arial', sz: 9, bold: true, color: { rgb: '9B6B10' } },
      fill: { patternType: 'solid', fgColor: { rgb: 'FFF2D8' } },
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
  if (/\b(OT|TO)-/.test(text) || text === 'OT' || text === 'TO') return 'support';
  if (/\b(ELV|LC)\b/.test(text)) return 'attendance';
  if (/\b(SL|EL|DL|ACL|ABS|V|BL|AL|EF|EA|HL|ND|FD|PL|STL|EXL|UL|ML|PTL|MTL|MTEL)\b/.test(text)) return 'unavailable';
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
  return ['pft', 'pr', 'bronchoscopy', 'bronch', 'ambulatory', 'educator9d', 'education'].includes(String(area || '').toLowerCase());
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
