import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as XLSX from 'xlsx';

import { formatEducationalDateTime } from './educationalActivityDateTime';
import {
  educationalReportWorkbook,
  safeEducationalReportFilename,
} from './educationalActivityReportWorkbook';
import { EducationalActivityReport } from './educationalActivityTypes';

export { educationalReportWorkbook, safeEducationalReportFilename };

export async function shareEducationalActivityReport(report: EducationalActivityReport): Promise<string> {
  if (!FileSystem.documentDirectory) throw new Error('Report storage is unavailable.');
  const uri = `${FileSystem.documentDirectory}${safeEducationalReportFilename(
    report.activity.title,
    report.generatedAt,
  )}`;
  const base64 = XLSX.write(educationalReportWorkbook(report), { type: 'base64', bookType: 'xlsx' });
  await FileSystem.writeAsStringAsync(uri, base64, { encoding: FileSystem.EncodingType.Base64 });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, {
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      dialogTitle: `Export ${report.final ? 'Final' : 'Live'} Report`,
    });
  }
  return uri;
}

export function educationalReportGeneratedLabel(report: EducationalActivityReport): string {
  return `${report.final ? 'Final' : 'In Progress'} · ${formatEducationalDateTime(report.generatedAt)}`;
}
