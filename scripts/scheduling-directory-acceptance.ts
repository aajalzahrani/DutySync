import * as XLSX from 'xlsx';

import { buildEmployeeIdMatcher, employeeIdText } from '../app/schedulingEngine/production/schedulingEmployeeIdentity';

function argument(name: string): string {
  const index = process.argv.indexOf(name);
  return index >= 0 ? String(process.argv[index + 1] || '').trim() : '';
}

function requiredPath(name: string, environmentName: string): string {
  const value = argument(name) || String(process.env[environmentName] || '').trim();
  if (!value) throw new Error(`Provide ${name} or ${environmentName}.`);
  return value;
}

function normalizedHeader(value: unknown): string {
  return String(value ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function workbookRows(path: string): { workbook: XLSX.WorkBook; sheetName: string; rows: unknown[][]; headerIndex: number; headings: string[] } {
  const workbook = XLSX.readFile(path, { cellDates: true, cellNF: true, cellText: true });
  for (const sheetName of workbook.SheetNames) {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[sheetName], { header: 1, raw: true, defval: null });
    const headerIndex = rows.slice(0, 20).findIndex((row) => row.some((cell) => normalizedHeader(cell) === 'employeeid') && row.some((cell) => normalizedHeader(cell) === 'status'));
    if (headerIndex >= 0) return { workbook, sheetName, rows, headerIndex, headings: rows[headerIndex].map((value) => String(value ?? '').trim()) };
  }
  throw new Error('Staff Data workbook does not contain the expected Employee ID and Status headings.');
}

function countValues(rows: unknown[][], index: number): Record<string, number> {
  if (index < 0) return {};
  return Object.fromEntries([...rows.reduce((map, row) => { const value = String(row[index] ?? '').trim() || '(blank)'; map.set(value, (map.get(value) || 0) + 1); return map; }, new Map<string, number>())].sort((a, b) => b[1] - a[1]));
}

function scheduleIds(path: string): string[] {
  const workbook = XLSX.readFile(path, { cellText: true, cellNF: true });
  return workbook.SheetNames.filter((name) => !/supervisor/i.test(name)).flatMap((name) => XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[name], { header: 1, raw: false, defval: '' }).flatMap((row) => {
    const identity = row.map((value) => String(value ?? '')).find((value) => /\([A-Za-z0-9]{4,12}\)/.test(value));
    const match = identity?.match(/\(\s*([A-Za-z0-9]{4,12})\s*\)/);
    return match ? [match[1]] : [];
  }));
}

function inspectStaffData(path: string, ccPath: string, gcPath: string) {
  const started = performance.now();
  const source = workbookRows(path);
  const dataRows = source.rows.slice(source.headerIndex + 1).filter((row) => row.some((value) => String(value ?? '').trim()));
  const column = (name: string) => source.headings.findIndex((heading) => normalizedHeader(heading) === normalizedHeader(name));
  const idIndex = column('Employee ID');
  const ids = dataRows.map((row) => employeeIdText(row[idIndex])).filter((value): value is string => Boolean(value));
  const exactCounts = ids.reduce((map, id) => { map.set(id, (map.get(id) || 0) + 1); return map; }, new Map<string, number>());
  const comparison = ids.reduce((map, id) => { const key = /^\d+$/.test(id) ? id.replace(/^0+(?=\d)/, '') || '0' : id.toUpperCase(); const values = map.get(key) || new Set<string>(); values.add(id); map.set(key, values); return map; }, new Map<string, Set<string>>());
  const match = buildEmployeeIdMatcher(ids);
  const workbookMatches = (values: string[]) => values.reduce((summary, value) => { const result = match(value); summary[result.status] += 1; return summary; }, { matched_exact: 0, matched_numeric_alias: 0, ambiguous: 0, unmatched: 0, invalid: 0 });
  const hiringIndex = column('Respiratory Hiring Date');
  const lastIndex = column('Last Working Date');
  const hiringValues = dataRows.map((row) => row[hiringIndex]).filter((value) => value != null && String(value).trim());
  const lastValues = dataRows.map((row) => row[lastIndex]).filter((value) => value != null && String(value).trim());
  const dateValid = (value: unknown) => value instanceof Date ? !Number.isNaN(value.valueOf()) : typeof value === 'number' ? Number.isFinite(value) : !Number.isNaN(Date.parse(String(value)));
  const workingAreasIndex = column('Working Areas');
  const leadershipIndex = column('Job Category/ Leadership Position');
  const departmentIndex = column('Department');
  const statusIndex = column('Status');
  const multiWorkingAreaCount = dataRows.filter((row) => /;#/.test(String(row[workingAreasIndex] ?? ''))).length;
  const leadershipSuggestionCount = dataRows.filter((row) => /supervisor|head|chair|director/i.test(String(row[leadershipIndex] ?? ''))).length;
  const departmentSuggestionCounts = { CC: 0, GC: 0, Other: 0 };
  dataRows.forEach((row) => { const department = String(row[departmentIndex] ?? ''); if (/Critical Care Department/i.test(department)) departmentSuggestionCounts.CC += 1; else if (/General Care Department/i.test(department)) departmentSuggestionCounts.GC += 1; else departmentSuggestionCounts.Other += 1; });
  return {
    accepted: ids.length === dataRows.length && [...exactCounts.values()].every((count) => count === 1) && [...comparison.values()].every((values) => values.size === 1) && hiringValues.every(dateValid),
    parseMilliseconds: Math.round(performance.now() - started),
    sheetNames: source.workbook.SheetNames,
    selectedSheet: source.sheetName,
    usedRange: source.workbook.Sheets[source.sheetName]['!ref'] || null,
    headerRow: source.headerIndex + 1,
    headings: source.headings,
    rowCount: dataRows.length,
    employeeIds: { populated: ids.length, missing: dataRows.length - ids.length, strings: dataRows.filter((row) => typeof row[idIndex] === 'string').length, numericCells: dataRows.filter((row) => typeof row[idIndex] === 'number').length, leadingZeroCount: ids.filter((id) => /^0\d+$/.test(id)).length, exactDuplicateCount: [...exactCounts.values()].filter((count) => count > 1).length, normalizedCollisionCount: [...comparison.values()].filter((values) => values.size > 1).length },
    dates: { respiratoryHiringDate: { populated: hiringValues.length, invalid: hiringValues.filter((value) => !dateValid(value)).length }, lastWorkingDate: { populated: lastValues.length, invalid: lastValues.filter((value) => !dateValid(value)).length } },
    statusValues: countValues(dataRows, statusIndex),
    departmentValues: countValues(dataRows, departmentIndex),
    sectionValues: countValues(dataRows, column('Section')),
    workingAreasMultiValueCount: multiWorkingAreaCount,
    departmentSuggestionCounts,
    leadershipOrSpecialRoleSuggestionCount: leadershipSuggestionCount,
    recordsRequiringExplicitHomeAreaReview: dataRows.length,
    ccWorkbookIdMatches: workbookMatches(scheduleIds(ccPath)),
    gcWorkbookIdMatches: workbookMatches(scheduleIds(gcPath)),
  };
}

const result = inspectStaffData(requiredPath('--staff-workbook', 'DUTYSYNC_STAFF_WORKBOOK'), requiredPath('--cc-workbook', 'DUTYSYNC_CC_WORKBOOK'), requiredPath('--gc-workbook', 'DUTYSYNC_GC_WORKBOOK'));
console.log(JSON.stringify(result, null, 2));
if (!result.accepted) process.exitCode = 1;
