import * as XLSX from 'xlsx';

import { buildApprovedScheduleExportModel, type ApprovedScheduleExportScope } from './schedulingApprovedExportModel';

function scheduleSheet(section: ReturnType<typeof buildApprovedScheduleExportModel>['scheduleSections'][number], draft: any): XLSX.WorkSheet {
  const rows: unknown[][] = [
    [`DutySync Approved Schedule - ${section.title}`],
    [`Period ${section.dates[0]} to ${section.dates[section.dates.length - 1]}`, `Revision ${draft.revisionNumber || 1}`],
    [`Approved by ${draft.approvedByName || draft.approvedBy || 'Owner'}`, 'Approved version'],
    [],
    ['Employee Name', 'Employee ID', 'Home Area', 'Cross Coverage Shifts', ...section.dates.map((date) => date.slice(5))],
    ...section.rows.map((row) => [row.employeeName, row.employeeId, row.homeArea, row.crossCoverageShifts, ...row.assignments]),
  ];
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  sheet['!cols'] = [{ wch: 28 }, { wch: 14 }, { wch: 11 }, { wch: 15 }, ...section.dates.map(() => ({ wch: 7 }))];
  sheet['!merges'] = [XLSX.utils.decode_range(`A1:${XLSX.utils.encode_col(section.dates.length + 3)}1`)];
  (sheet as any)['!margins'] = { left: 0.2, right: 0.2, top: 0.35, bottom: 0.35 };
  (sheet as any)['!pageSetup'] = { orientation: 'landscape', paperSize: 9, fitToWidth: 1, fitToHeight: 0 };
  (sheet as any)['!freeze'] = { xSplit: 4, ySplit: 5 };
  section.rows.forEach((_, rowIndex) => {
    const address = `B${rowIndex + 6}`;
    if (sheet[address]) { sheet[address].t = 's'; sheet[address].z = '@'; }
  });
  return sheet;
}

function appendJsonSheet(workbook: XLSX.WorkBook, name: string, rows: Array<Record<string, unknown>>, widths: number[]) {
  if (!rows.length) return;
  const sheet = XLSX.utils.json_to_sheet(rows);
  sheet['!cols'] = widths.map((wch) => ({ wch }));
  (sheet as any)['!pageSetup'] = { orientation: widths.length > 4 ? 'landscape' : 'portrait', paperSize: 9, fitToWidth: 1, fitToHeight: 0 };
  (sheet as any)['!freeze'] = { xSplit: 0, ySplit: 1 };
  XLSX.utils.book_append_sheet(workbook, sheet, name);
}

export function buildApprovedScheduleWorkbook(draft: any, scope: ApprovedScheduleExportScope): XLSX.WorkBook {
  const model = buildApprovedScheduleExportModel(draft, scope);
  const workbook = XLSX.utils.book_new();
  if (model.summaryRows.length) {
    const summary = XLSX.utils.aoa_to_sheet([['DutySync Owner Approval Summary'], ...model.summaryRows]);
    summary['!cols'] = [{ wch: 30 }, { wch: 32 }];
    summary['!merges'] = [XLSX.utils.decode_range('A1:B1')];
    (summary as any)['!pageSetup'] = { orientation: 'portrait', paperSize: 9, fitToWidth: 1, fitToHeight: 1 };
    XLSX.utils.book_append_sheet(workbook, summary, 'Approval Summary');
  }
  model.scheduleSections.forEach((section) => XLSX.utils.book_append_sheet(workbook, scheduleSheet(section, draft), section.title));
  if (scope === 'full') {
    appendJsonSheet(workbook, 'Employee Hours', (draft.productionReport?.employeeSummaries || []).map((item: any) => ({ Employee: item.employeeName, 'Employee ID': String(item.employeeId || ''), 'Home Area': item.homeArea || item.workforceGroup, 'Active Start': item.activeStart, 'Active End': item.activeEnd, 'Exact Target Hours': item.exactTargetHours, 'Target Source': item.weeklyTargetSetting?.source || item.weeklyTargetSource || '', 'Period Exclusion Hours': item.periodExclusionHours || 0, 'Full Exclusion Hours': item.fullExclusionHours || 0, 'Leave Requested': item.plannedLeaveRequestedHours || 0, 'Leave Applied': item.plannedLeaveAppliedHours || 0, 'Reduction Requested': item.capacityReductionRequestedHours || 0, 'Reduction Applied': item.capacityReductionAppliedHours || 0, 'Overlap Suppressed': item.overlapSuppressedHours || 0, 'Assigned Hours': item.scheduledHours, 'Target Shifts': item.roundedTargetShifts, 'Scheduled Shifts': item.scheduledShifts, 'Cross Coverage Shifts': item.crossCoverageShifts || 0, 'Hour Balance': item.remainingHours, 'Weekend Score': item.weekendScore, 'Weekend Opportunities': item.weekendOpportunities || 0, 'Neutral Weekends': item.neutralWeekends || 0 })), [28, 14, 11, 13, 13, 18, 18, 20, 19, 17, 15, 20, 18, 19, 16, 14, 16, 18, 14, 14, 20, 18]);
    appendJsonSheet(workbook, 'Coverage Summary', (draft.productionReport?.coverage || []).map((item: any) => ({ Date: item.date, Shift: item.shift, Unit: item.unit, Minimum: item.minimum, Maximum: item.maximum, Assigned: item.assigned, 'Shortage Before Cross Coverage': item.shortageBeforeCrossCoverage || 0, 'Shortage After Cross Coverage': item.minimumShortage, Opportunity: item.maximumOpportunity })), [13, 10, 24, 11, 11, 11, 24, 23, 12]);
    appendJsonSheet(workbook, 'Issues and Overrides', model.issues.map((item) => ({ Category: item.category, Issue: item.issue, Explanation: item.explanation })), [22, 38, 70]);
    appendJsonSheet(workbook, 'Other Plans', model.otherPlans.map((item) => ({ 'Employee ID': item.employeeId, Plan: item.title, Reason: item.reason, 'Segment ID': item.segmentId, Start: item.startDate, End: item.endDate, Shift: item.shift, Effect: item.effectType, Scope: item.effectScope, Active: item.active ? 'Yes' : 'No' })), [14, 24, 24, 24, 13, 13, 10, 22, 36, 10]);
    appendJsonSheet(workbook, 'Code Legend', (draft.inputSnapshot?.codeCatalog || []).filter((item: any) => item.active && item.roleType === 'normal_coverage').map((item: any) => ({ Group: item.workforceGroup, 'Day Code': item.dayCode, 'Night Code': item.nightCode, Unit: item.unit, 'Patient Age Group': item.patientAgeGroup, Hospital: item.hospital })), [10, 12, 12, 28, 20, 28]);
  }
  if (!workbook.SheetNames.length) throw new Error('The approved schedule has no printable content.');
  return workbook;
}
