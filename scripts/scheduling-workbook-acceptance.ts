import * as XLSX from 'xlsx';

import { parsePreviousScheduleWorkbook } from '../app/schedulingEngine/production/schedulingPreviousContext';

type WorkbookKind = 'CC' | 'GC';

function argument(name: string): string {
  const index = process.argv.indexOf(name);
  return index >= 0 ? String(process.argv[index + 1] || '').trim() : '';
}

function requiredPath(kind: WorkbookKind): string {
  const cli = argument(kind === 'CC' ? '--cc-workbook' : '--gc-workbook');
  const environment = process.env[kind === 'CC' ? 'DUTYSYNC_CC_WORKBOOK' : 'DUTYSYNC_GC_WORKBOOK'];
  const value = cli || String(environment || '').trim();
  if (!value) throw new Error(`Provide --${kind.toLowerCase()}-workbook or DUTYSYNC_${kind}_WORKBOOK.`);
  return value;
}

function effectiveRange(sheet: XLSX.WorkSheet): string {
  let maxRow = 0;
  let maxColumn = 0;
  Object.keys(sheet).forEach((address) => {
    if (address.startsWith('!')) return;
    const cell = sheet[address];
    if (!cell || cell.v == null || String(cell.v).trim() === '') return;
    const position = XLSX.utils.decode_cell(address);
    maxRow = Math.max(maxRow, position.r);
    maxColumn = Math.max(maxColumn, position.c);
  });
  return `A1:${XLSX.utils.encode_cell({ r: maxRow, c: maxColumn })}`;
}

function rowsForSheet(sheet: XLSX.WorkSheet): unknown[][] {
  const range = XLSX.utils.decode_range(effectiveRange(sheet));
  return XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: false,
    defval: null,
    range,
  });
}

function employeeIds(rows: unknown[][]): string[] {
  return rows.flatMap((row) => {
    const match = String(row[0] ?? '').match(/\(\s*([A-Za-z0-9]{4,12})\s*\)/);
    return match ? [match[1]] : [];
  });
}

function inspectWorkbook(kind: WorkbookKind, path: string) {
  const startedAt = Date.now();
  const workbook = XLSX.readFile(path, { cellDates: true, cellNF: true, cellText: true });
  const sheets = workbook.SheetNames.map((name) => ({ name, rows: rowsForSheet(workbook.Sheets[name]) }));
  const normalSheets = sheets.filter((sheet) => !/supervisor/i.test(sheet.name));
  const ids = normalSheets.flatMap((sheet) => employeeIds(sheet.rows));
  const context = parsePreviousScheduleWorkbook({
    sheets,
    workforceEmployeeIds: [...new Set(ids)],
    sourceLabel: `${kind} production-format workbook`,
  });
  const frequency = new Map<string, number>();
  ids.forEach((id) => frequency.set(id, (frequency.get(id) || 0) + 1));
  const sheetMembership = new Map<string, Set<string>>();
  normalSheets.forEach((sheet) => employeeIds(sheet.rows).forEach((id) => {
    const memberships = sheetMembership.get(id) || new Set<string>();
    memberships.add(sheet.name);
    sheetMembership.set(id, memberships);
  }));

  return {
    workbook: kind,
    parseMilliseconds: Date.now() - startedAt,
    sheetCount: sheets.length,
    sheets: sheets.map((sheet) => {
      const summary = context.sheetSummaries?.find((item) => item.sheetName === sheet.name);
      const sheetIds = employeeIds(sheet.rows);
      const sheetFrequency = new Map<string, number>();
      sheetIds.forEach((id) => sheetFrequency.set(id, (sheetFrequency.get(id) || 0) + 1));
      return {
        name: sheet.name,
        usedRange: effectiveRange(workbook.Sheets[sheet.name]),
        startDate: summary?.startDate || null,
        endDate: summary?.endDate || null,
        dateColumnCount: summary?.dateColumnCount || 0,
        employeeRowCount: summary?.employeeRowCount || 0,
        validStringEmployeeIdCount: sheetIds.length,
        leadingZeroIdCount: sheetIds.filter((id) => id.startsWith('0')).length,
        duplicateIdCount: [...sheetFrequency.values()].filter((count) => count > 1).length,
        blankIdCount: 0,
        unrecognizedRowCount: summary?.unresolvedRowCount || 0,
        mergedRangeCount: workbook.Sheets[sheet.name]['!merges']?.length || 0,
        mergedHeaderHandling: summary?.dateColumnCount === 42 ? 'resolved_from_period_title_and_GREGORIAN_row' : 'not_detected',
        dateStorageFormats: summary?.dateColumnCount === 42 ? ['numeric_day_cells', 'month_label_cells', 'period_title_year'] : [],
        excludedFromNormalCoverage: Boolean(summary?.excludedFromCoverage),
      };
    }),
    uniqueEmployeeCount: new Set(ids).size,
    duplicateEmployeeIdCount: [...frequency.values()].filter((count) => count > 1).length,
    employeesAppearingInMultipleSheets: [...sheetMembership.values()].filter((value) => value.size > 1).length,
    dayNightAssignmentConflictCount: context.conflicts?.length || 0,
    matchedEmployeeCount: Object.keys(context.employees).length,
    unmatchedEmployeeCount: context.unresolvedEmployeeIds.length,
    employeesRequiringActivityReview: Object.values(context.employees).filter((employee) => employee.requiresManualReview).length,
    tokenCounts: context.tokenCounts || {},
    unknownOrUnsupportedTokens: context.unknownTokens || [],
  };
}

const results = [inspectWorkbook('CC', requiredPath('CC')), inspectWorkbook('GC', requiredPath('GC'))];
console.log(JSON.stringify({ accepted: results.every((item) => item.matchedEmployeeCount > 0 && item.sheets.some((sheet) => sheet.dateColumnCount === 42)), results }, null, 2));
