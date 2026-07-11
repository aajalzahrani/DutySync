import * as FileSystem from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as XLSX from 'xlsx';

import {
  loadSchedulingDraft,
  recordSchedulingApprovedExport,
  type SchedulingDraftRecord,
  type SchedulingOwnerActor,
} from './schedulingOwnerWorkflowRuntime';
import { buildApprovedScheduleExportModel, buildApprovedSchedulePdfHtml } from './schedulingEngine/production/schedulingApprovedExportModel';
import { buildApprovedScheduleWorkbook } from './schedulingEngine/production/schedulingApprovedWorkbook';

export type SchedulingExportScope = 'schedule' | 'summary' | 'full';
export type SchedulingExportFormat = 'excel' | 'pdf';

function datesForDraft(draft: SchedulingDraftRecord): string[] {
  const start = String(draft.inputSnapshot?.period?.startDate || '');
  const end = String(draft.inputSnapshot?.period?.endDate || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) return [];
  const dates: string[] = [];
  for (let time = Date.parse(`${start}T12:00:00Z`); time <= Date.parse(`${end}T12:00:00Z`); time += 86_400_000) dates.push(new Date(time).toISOString().slice(0, 10));
  return dates;
}

function approvedDraft(draft: SchedulingDraftRecord | null): SchedulingDraftRecord {
  if (!draft || !['approvedNotPublished', 'published'].includes(draft.status) || !draft.approvedVersionId || !draft.approvedSnapshotHash) {
    throw new Error('Only the exact approved schedule can be exported as final.');
  }
  return draft;
}

function safeFilePart(value: unknown): string {
  return String(value || '').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
}

function employeeRows(draft: SchedulingDraftRecord, group: 'CC' | 'GC', shift: 'Day' | 'Night', dates: string[]): unknown[][] {
  const assignments = draft.assignments.filter((item: any) => item.workforceGroup === group && item.shift === shift && item.status !== 'removed');
  const employees = new Map<string, { employeeId: string; employeeName: string; values: Record<string, string> }>();
  assignments.forEach((item: any) => {
    const employeeId = String(item.employeeId || '').trim();
    const current = employees.get(employeeId) || { employeeId, employeeName: String(item.employeeName || item.displayName || '').trim(), values: {} };
    current.values[String(item.date)] = String(item.code || '');
    employees.set(employeeId, current);
  });
  return [...employees.values()]
    .sort((a, b) => a.employeeName.localeCompare(b.employeeName, 'en'))
    .map((employee) => [employee.employeeName, employee.employeeId, ...dates.map((date) => employee.values[date] || 'O')]);
}

function appendScheduleSheet(workbook: XLSX.WorkBook, draft: SchedulingDraftRecord, group: 'CC' | 'GC', shift: 'Day' | 'Night', dates: string[]) {
  const rows = employeeRows(draft, group, shift, dates);
  if (!rows.length) return;
  const title = `${group} ${shift}`;
  const data: unknown[][] = [
    [`DutySync Approved Schedule - ${title}`],
    [`Period ${dates[0]} to ${dates[dates.length - 1]}`, `Revision ${draft.revisionNumber || 1}`],
    [`Approved by ${draft.approvedByName || draft.approvedBy || 'Owner'}`, 'Approved version'],
    [],
    ['Employee Name', 'Employee ID', ...dates.map((date) => date.slice(5))],
    ...rows,
  ];
  const sheet = XLSX.utils.aoa_to_sheet(data);
  sheet['!cols'] = [{ wch: 28 }, { wch: 14 }, ...dates.map(() => ({ wch: 7 }))];
  sheet['!merges'] = [XLSX.utils.decode_range(`A1:${XLSX.utils.encode_col(dates.length + 1)}1`)];
  (sheet as any)['!margins'] = { left: 0.2, right: 0.2, top: 0.35, bottom: 0.35 };
  (sheet as any)['!pageSetup'] = { orientation: 'landscape', paperSize: 9, fitToWidth: 1, fitToHeight: 0 };
  (sheet as any)['!freeze'] = { xSplit: 2, ySplit: 5 };
  rows.forEach((_, rowIndex) => {
    const address = `B${rowIndex + 6}`;
    if (sheet[address]) { sheet[address].t = 's'; sheet[address].z = '@'; }
  });
  XLSX.utils.book_append_sheet(workbook, sheet, title);
}

function approvalRows(draft: SchedulingDraftRecord): unknown[][] {
  const report: any = draft.productionReport || {};
  return [
    ['DutySync Owner Approval Summary'],
    ['Status', draft.status === 'published' ? 'Published' : 'Approved - Not Published'],
    ['Schedule period', `${draft.inputSnapshot?.period?.startDate || ''} to ${draft.inputSnapshot?.period?.endDate || ''}`],
    ['Revision', draft.revisionNumber || 1],
    ['Approved by', draft.approvedByName || draft.approvedBy || 'Owner'],
    ['Approved version', 'Exact reviewed revision'],
    ['CC employees', report.workforce?.cc || 0],
    ['GC employees', report.workforce?.gc || 0],
    ['Exact capacity hours', report.capacity?.exactHours || 0],
    ['Rounded target shifts', report.capacity?.roundedShifts || 0],
    ['Rounding balance hours', report.capacity?.roundingBalanceHours || 0],
    ['Minimum coverage shifts', report.minimumRequiredShifts || 0],
    ['Maximum desired shifts', report.maximumDesiredShifts || 0],
    ['Assignments', draft.assignments.length],
    ['Minimum coverage gaps', Array.isArray(report.coverage) ? report.coverage.filter((item: any) => item.minimumShortage > 0).length : 0],
    ['Manual overrides', Array.isArray(draft.manualEdits) ? draft.manualEdits.length : 0],
    ['Must Fix issues', Array.isArray(report.issues) ? report.issues.filter((item: any) => item.severity === 'blocker').length : 0],
    ['Review Recommended', Array.isArray(report.issues) ? report.issues.filter((item: any) => item.severity === 'warning').length : 0],
  ];
}

async function createExcel(draft: SchedulingDraftRecord, scope: SchedulingExportScope): Promise<string> {
  const workbook = buildApprovedScheduleWorkbook(draft, scope);
  const fileName = `DutySync_Approved_${safeFilePart(draft.inputSnapshot?.period?.startDate)}_${safeFilePart(draft.inputSnapshot?.period?.endDate)}_R${draft.revisionNumber || 1}.xlsx`;
  const uri = `${FileSystem.documentDirectory || FileSystem.cacheDirectory}${fileName}`;
  const base64 = XLSX.write(workbook, { type: 'base64', bookType: 'xlsx', cellStyles: true } as any);
  await FileSystem.writeAsStringAsync(uri, base64, { encoding: FileSystem.EncodingType.Base64 });
  return uri;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

async function createPdf(draft: SchedulingDraftRecord, scope: SchedulingExportScope): Promise<string> {
  const model = buildApprovedScheduleExportModel(draft, scope);
  const html = buildApprovedSchedulePdfHtml(model);
  const file = await Print.printToFileAsync({ html, base64: false });
  return file.uri;
}

export async function exportApprovedSchedule(input: { draftId: string; actor: SchedulingOwnerActor; format: SchedulingExportFormat; scope: SchedulingExportScope }): Promise<string> {
  const draft = approvedDraft(await loadSchedulingDraft(input.draftId));
  const uri = input.format === 'excel' ? await createExcel(draft, input.scope) : await createPdf(draft, input.scope);
  await recordSchedulingApprovedExport({ draftId: input.draftId, actor: input.actor, format: input.format, scope: input.scope });
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri);
  return uri;
}
