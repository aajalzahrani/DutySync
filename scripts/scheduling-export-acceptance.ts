import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as XLSX from 'xlsx';

import { buildRecommendedCodeCatalog } from '../app/schedulingEngine/production/schedulingCodeCatalog';
import { buildApprovedScheduleExportModel, buildApprovedSchedulePdfHtml } from '../app/schedulingEngine/production/schedulingApprovedExportModel';
import { buildApprovedScheduleWorkbook } from '../app/schedulingEngine/production/schedulingApprovedWorkbook';

const startDate = '2026-06-28';
const dates = Array.from({ length: 42 }, (_, index) => new Date(Date.parse(`${startDate}T12:00:00Z`) + index * 86_400_000).toISOString().slice(0, 10));
const employees = Array.from({ length: 173 }, (_, index) => ({ employeeId: `${index < 105 ? 'CC' : 'GC'}${String(index + 1).padStart(5, '0')}`, employeeName: `Invented Employee ${index + 1}`, workforceGroup: index < 105 ? 'CC' : 'GC', shift: index % 2 ? 'Night' : 'Day' }));
const assignments = employees.flatMap((employee, employeeIndex) => dates.filter((_, dateIndex) => (dateIndex + employeeIndex) % 7 < 4).map((date, assignmentIndex) => ({ assignmentId: `a-${employeeIndex}-${assignmentIndex}`, employeeId: employee.employeeId, employeeName: employee.employeeName, workforceGroup: employee.workforceGroup, shift: employee.shift, date, code: `${employee.shift === 'Night' ? 'N' : 'D'}${(employeeIndex % 25) + 1}`, unit: employee.workforceGroup === 'CC' ? 'AICU' : 'Main Hospital', source: 'generated', locked: false })));
assignments[0] = { ...assignments[0], workforceGroup: 'GC', homeArea: 'CC', assignedArea: 'GC', isCrossCoverage: true, crossCoverageDirection: 'CC to GC', crossCoverageReason: 'Anonymized minimum coverage fixture', unit: 'Main Hospital' } as any;
const draft: any = {
  status: 'approvedNotPublished', approvedVersionId: 'version-anonymized', approvedSnapshotHash: 'hash-anonymized', revisionNumber: 3, approvedByName: 'Invented Owner',
  inputSnapshot: { period: { startDate, endDate: dates[41] }, codeCatalog: buildRecommendedCodeCatalog() }, assignments, manualEdits: [],
  productionReport: { workforce: { cc: 105, gc: 68 }, capacity: { exactHours: 49_824, roundedShifts: 4_152, roundingBalanceHours: 0 }, minimumRequiredShifts: 1_344, maximumDesiredShifts: 6_132, coverage: [{ date: startDate, shift: 'Day', unit: 'AICU', minimum: 1, maximum: 12, assigned: 10, shortageBeforeCrossCoverage: 1, minimumShortage: 0, maximumOpportunity: 2 }], crossCoverage: { mode: 'Minimum Coverage Only', shortageBefore: 1, shortageAfter: 0, ccToGcAssignments: 1, gcToCcAssignments: 0 }, employeeSummaries: employees.map((employee) => ({ employeeName: employee.employeeName, employeeId: employee.employeeId, workforceGroup: employee.workforceGroup, homeArea: employee.workforceGroup, activeStart: startDate, activeEnd: dates[41], exactTargetHours: 288, scheduledHours: 288, roundedTargetShifts: 24, scheduledShifts: 24, crossCoverageShifts: employee.employeeId === employees[0].employeeId ? 1 : 0, remainingHours: 0, weekendScore: 3 })), issues: [{ severity: 'warning', title: 'Invented review item', explanation: 'Anonymized export acceptance warning.' }] },
};

async function main() {
  const excelStarted = performance.now();
  const workbook = buildApprovedScheduleWorkbook(draft, 'full');
  const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx', cellStyles: true });
  const temporaryPath = path.join(os.tmpdir(), `dutysync-scheduling-export-${Date.now()}.xlsx`);
  await fs.writeFile(temporaryPath, buffer);
  const reloaded = XLSX.readFile(temporaryPath, { cellText: true, cellNF: true });
  await fs.unlink(temporaryPath);
  const excelMilliseconds = performance.now() - excelStarted;

  const requiredSheets = ['Approval Summary', 'CC Day', 'CC Night', 'GC Day', 'GC Night', 'Employee Hours', 'Coverage Summary', 'Issues and Overrides', 'Code Legend'];
  const missingSheets = requiredSheets.filter((name) => !reloaded.SheetNames.includes(name));
  const leadingZeroCell = reloaded.Sheets['CC Day']?.B6;
  const pdfStarted = performance.now();
  const html = buildApprovedSchedulePdfHtml(buildApprovedScheduleExportModel(draft, 'full'));
  const pdfModelMilliseconds = performance.now() - pdfStarted;
  const gcDayValues = XLSX.utils.sheet_to_json<unknown[]>(reloaded.Sheets['GC Day'], { header: 1, defval: '' }).flat().map(String);
  const crossCoverageVisible = gcDayValues.includes('CC') && gcDayValues.some((value) => value.endsWith('*'));
  const accepted = missingSheets.length === 0 && leadingZeroCell?.t === 's' && String(leadingZeroCell.v).startsWith('CC0') && crossCoverageVisible && html.includes('DutySync Approved Schedule') && html.includes('Cross Coverage');
  console.log(JSON.stringify({ accepted, assignmentCount: assignments.length, excelBytes: buffer.length, excelMilliseconds: Math.round(excelMilliseconds), pdfHtmlBytes: Buffer.byteLength(html, 'utf8'), pdfModelMilliseconds: Math.round(pdfModelMilliseconds), sheetCount: reloaded.SheetNames.length, missingSheets, leadingZeroIdStoredAsText: leadingZeroCell?.t === 's', crossCoverageVisible }, null, 2));
  if (!accepted) process.exitCode = 1;
}

void main();
