import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as XLSX from 'xlsx';

import type { TraineeEventOverviewReport, TraineeEventReport } from './educatorHubTypes';

function safeFileToken(value: string) {
  return String(value || 'trainee').trim().replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 70) || 'trainee';
}

function eventRows(report: TraineeEventReport) {
  return report.items.map((item) => ({
    Trainee: report.trainee.displayName,
    'Orientee ID': report.trainee.orienteeId,
    'Event Type': item.eventTypeLabel,
    Status: item.status === 'cancelled' ? 'Cancelled' : 'Active',
    From: item.startDate,
    To: item.endDate,
    Days: item.durationDays,
    'Schedule Impact': item.impactKind,
    'Original Code': item.originalShiftCode,
    'New Code': item.newShiftCode,
    Hours: item.hours || '',
    Area: item.area,
    Shift: item.shift,
    Reason: item.reason,
    Notes: item.notes,
    'Created By': item.createdByName,
    'Last Updated By': item.updatedByName,
  }));
}

export async function exportTraineeEventReportWorkbook(report: TraineeEventReport) {
  const workbook = XLSX.utils.book_new();
  const summaryRows = [
    ['Orientee Event Report'],
    ['Orientee', report.trainee.displayName],
    ['Orientee ID', report.trainee.orienteeId],
    ['Generated', new Date(report.generatedAtMs || Date.now()).toLocaleString()],
    [],
    ['Events', report.summary.eventCount],
    ['Active', report.summary.activeCount],
    ['Cancelled', report.summary.cancelledCount],
    ['Affected Days', report.summary.totalAffectedDays],
    ['Unavailable Days', report.summary.unavailableDays],
  ];
  const summarySheet = XLSX.utils.aoa_to_sheet(summaryRows);
  summarySheet['!cols'] = [{ wch: 22 }, { wch: 34 }];
  XLSX.utils.book_append_sheet(workbook, summarySheet, 'Summary');

  const periodSheet = XLSX.utils.json_to_sheet(report.periodSummaries.map((period, index) => ({
    Period: index + 1,
    From: period.startDate,
    To: period.endDate,
    Events: period.eventCount,
    'Affected Days': period.affectedDayCount,
    'Unavailable Days': period.unavailableDayCount,
  })));
  periodSheet['!cols'] = [{ wch: 10 }, { wch: 14 }, { wch: 14 }, { wch: 10 }, { wch: 16 }, { wch: 18 }];
  XLSX.utils.book_append_sheet(workbook, periodSheet, 'Periods');

  const eventsSheet = XLSX.utils.json_to_sheet(eventRows(report));
  eventsSheet['!cols'] = [
    { wch: 26 }, { wch: 14 }, { wch: 22 }, { wch: 12 }, { wch: 14 }, { wch: 14 }, { wch: 8 },
    { wch: 18 }, { wch: 14 }, { wch: 14 }, { wch: 9 }, { wch: 14 }, { wch: 12 }, { wch: 34 }, { wch: 42 }, { wch: 22 }, { wch: 22 },
  ];
  XLSX.utils.book_append_sheet(workbook, eventsSheet, 'Events');

  const binary = XLSX.write(workbook, { type: 'base64', bookType: 'xlsx' });
  const name = `DutySync_TraineeEvents_${safeFileToken(report.trainee.orienteeId || report.trainee.displayName)}_${Date.now()}.xlsx`;
  const uri = `${FileSystem.cacheDirectory}${name}`;
  await FileSystem.writeAsStringAsync(uri, binary, { encoding: FileSystem.EncodingType.Base64 });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, {
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      dialogTitle: 'Export Orientee Event Report',
    });
  }
  return { uri, fileName: name };
}

const OVERVIEW_TYPES = [
  ['sick_leave', 'Sick Leave'],
  ['emergency_leave', 'Emergency Leave'],
  ['death_leave', 'Death Leave'],
  ['absence', 'Absence'],
  ['code_change', 'Code Change'],
  ['early_leave', 'Early Leave'],
  ['late_coming', 'Late Coming'],
] as const;

export async function exportTraineeEventOverviewWorkbook(report: TraineeEventOverviewReport) {
  const workbook = XLSX.utils.book_new();
  const overviewRows = report.rows.map((row) => {
    const values: Record<string, string | number> = {
      Trainee: row.trainee.displayName,
      'Orientee ID': row.trainee.orienteeId,
      'Training Start': row.trainee.startDate,
      'Training Months': row.trainingMonths,
    };
    OVERVIEW_TYPES.forEach(([key, label]) => { values[label] = Number(row.typeTotals?.[key] || 0); });
    values.Total = row.eventCount;
    return values;
  });
  const overviewSheet = XLSX.utils.json_to_sheet(overviewRows);
  overviewSheet['!cols'] = [
    { wch: 28 }, { wch: 14 }, { wch: 15 }, { wch: 16 },
    { wch: 12 }, { wch: 17 }, { wch: 13 }, { wch: 11 }, { wch: 14 }, { wch: 13 }, { wch: 13 }, { wch: 10 },
  ];
  XLSX.utils.book_append_sheet(workbook, overviewSheet, 'Orientees');

  const summaryRows = [
    ['Orientee Events Overview'],
    ['Generated', new Date(report.generatedAtMs || Date.now()).toLocaleString()],
    ['Active Orientees', report.summary.traineeCount],
    ['Events', report.summary.eventCount],
    [],
    ['Event Type', 'Count'],
    ...OVERVIEW_TYPES.map(([key, label]) => [label, Number(report.summary.typeTotals?.[key] || 0)]),
  ];
  const summarySheet = XLSX.utils.aoa_to_sheet(summaryRows);
  summarySheet['!cols'] = [{ wch: 24 }, { wch: 18 }];
  XLSX.utils.book_append_sheet(workbook, summarySheet, 'Summary');

  const periodSheet = XLSX.utils.json_to_sheet(report.periods.map((period, index) => ({
    Period: index + 1,
    From: period.startDate,
    To: period.endDate,
  })));
  periodSheet['!cols'] = [{ wch: 10 }, { wch: 14 }, { wch: 14 }];
  XLSX.utils.book_append_sheet(workbook, periodSheet, 'Periods');

  const binary = XLSX.write(workbook, { type: 'base64', bookType: 'xlsx' });
  const name = `DutySync_TraineeEvents_Overview_${Date.now()}.xlsx`;
  const uri = `${FileSystem.cacheDirectory}${name}`;
  await FileSystem.writeAsStringAsync(uri, binary, { encoding: FileSystem.EncodingType.Base64 });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, {
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      dialogTitle: 'Export Orientee Events Overview',
    });
  }
  return { uri, fileName: name };
}

