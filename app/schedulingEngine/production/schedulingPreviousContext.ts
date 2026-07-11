import type {
  CodeCatalogEntry,
  PreviousEmployeeContext,
  PreviousScheduleConflict,
  PreviousScheduleContext,
  PreviousScheduleSheetSummary,
  PreviousScheduleTokenCategory,
  PreviousScheduleTokenDefinition,
  ScheduleAssignment,
  SchedulingShift,
} from './schedulingBusinessTypes';

export type PreviousScheduleWorkbookSheet = {
  name: string;
  rows: unknown[][];
};

type ParsedActivity = {
  employeeId: string;
  date: string;
  token: string;
  sheetShift: SchedulingShift | null;
  definition: PreviousScheduleTokenDefinition;
};

const EVENT_TOKENS = ['V', 'SL', 'EF', 'EA', 'TO', 'MTL'];
const DAY_SPECIAL_TOKENS = ['DS', 'MS', 'AD', 'PD', '9A', '9A1', '9A2', '9C1', '9P', '9P1', '9PE', '9EM', 'DGC'];
const NIGHT_SPECIAL_TOKENS = ['NS', 'AN', 'PN', '9N1', 'NGC'];

function definition(
  token: string,
  category: PreviousScheduleTokenCategory,
  shift: SchedulingShift | null,
  countsAsWork: boolean,
  countsAsRest: boolean,
  description: string,
): PreviousScheduleTokenDefinition {
  return {
    token,
    category,
    shift,
    countsAsWork,
    countsAsRest,
    contributesToWorkBlock: countsAsWork,
    contributesToOffBlock: countsAsRest,
    affectsRotation: countsAsWork && Boolean(shift),
    supportedForGeneration: category === 'DAY_WORK' || category === 'NIGHT_WORK',
    supportedForPreviousContextOnly: category !== 'DAY_WORK' && category !== 'NIGHT_WORK' && category !== 'OFF',
    description,
  };
}

export const DEFAULT_PREVIOUS_SCHEDULE_TOKEN_DEFINITIONS: PreviousScheduleTokenDefinition[] = [
  definition('O', 'OFF', null, false, true, 'Off duty'),
  definition('OFF', 'OFF', null, false, true, 'Off duty'),
  definition('R', 'OFF', null, false, true, 'Rostered rest'),
  ...EVENT_TOKENS.map((token) => definition(token, 'NON_WORK_EVENT', null, false, false, 'Non-working event requiring policy-aware rest review')),
  ...DAY_SPECIAL_TOKENS.map((token) => definition(token, 'DAY_SPECIAL_ROLE', 'Day', true, false, 'Day special role')),
  ...NIGHT_SPECIAL_TOKENS.map((token) => definition(token, 'NIGHT_SPECIAL_ROLE', 'Night', true, false, 'Night special role')),
];

function cleanToken(value: unknown): string {
  return String(value ?? '').trim().toUpperCase().replace(/\s+/g, '');
}

function exactEmployeeId(value: unknown): string {
  return String(value ?? '').trim();
}

function numericAlias(value: string): string {
  return /^\d+$/.test(value) ? value.replace(/^0+(?=\d)/, '') : '';
}

function dateHeader(value: string): string {
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString().slice(0, 10) : '';
}

function addDays(startDate: string, days: number): string {
  const value = new Date(`${startDate}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function classifyPreviousScheduleToken(
  value: unknown,
  sheetShift: SchedulingShift | null = null,
  customDefinitions: PreviousScheduleTokenDefinition[] = [],
): PreviousScheduleTokenDefinition {
  const token = cleanToken(value);
  const configured = [...customDefinitions, ...DEFAULT_PREVIOUS_SCHEDULE_TOKEN_DEFINITIONS].find((item) => item.token === token);
  if (configured) return configured;
  if (/^D(?:[1-9]|[1-3]\d|4[0-7])$/.test(token)) return definition(token, 'DAY_WORK', 'Day', true, false, 'Normal Day assignment');
  if (/^N(?:[1-9]|[1-3]\d|4[0-7])$/.test(token)) return definition(token, 'NIGHT_WORK', 'Night', true, false, 'Normal Night assignment');

  const inferredShift = token.startsWith('D') ? 'Day' : token.startsWith('N') ? 'Night' : sheetShift;
  if (inferredShift) return definition(token, 'OTHER_WORK', inferredShift, true, false, 'Unsupported work activity requiring review');
  return definition(token, 'UNKNOWN', null, false, false, 'Unknown activity requiring review');
}

function buildWorkforceLookup(workforceEmployeeIds: string[]) {
  const exact = new Map<string, string>();
  const aliases = new Map<string, string[]>();
  workforceEmployeeIds.forEach((employeeId) => {
    const id = exactEmployeeId(employeeId);
    if (!id) return;
    exact.set(id, id);
    const alias = numericAlias(id);
    if (alias) aliases.set(alias, [...(aliases.get(alias) || []), id]);
  });
  return (rawValue: unknown): string | null => {
    const raw = exactEmployeeId(rawValue);
    if (!raw) return null;
    if (exact.has(raw)) return exact.get(raw)!;
    const candidates = aliases.get(numericAlias(raw)) || [];
    return candidates.length === 1 ? candidates[0] : null;
  };
}

function buildEmployeeContext(employeeId: string, activities: ParsedActivity[]): PreviousEmployeeContext {
  const sorted = [...activities].filter((item) => item.date).sort((a, b) => a.date.localeCompare(b.date));
  const finalRelevant = sorted[sorted.length - 1] || null;
  const work = sorted.filter((item) => item.definition.countsAsWork);
  const finalWork = work[work.length - 1] || null;
  let trailingWorkDays = 0;
  let trailingOffDays = 0;
  let trailingQualifyingRestDays = 0;
  let mode: 'work' | 'rest' | 'other' | null = null;
  const unresolvedTrailingActivities: string[] = [];

  for (let index = sorted.length - 1; index >= 0; index -= 1) {
    const item = sorted[index];
    const current = item.definition.countsAsWork ? 'work' : item.definition.countsAsRest ? 'rest' : 'other';
    if (mode === null) mode = current;
    if (current !== mode) break;
    if (current === 'work') trailingWorkDays += 1;
    if (current === 'rest') {
      trailingOffDays += 1;
      trailingQualifyingRestDays += 1;
    }
    if (current === 'other') unresolvedTrailingActivities.push(item.token);
  }

  const lastShift = finalWork?.definition.shift || null;
  const requiresManualReview = unresolvedTrailingActivities.length > 0
    || finalWork?.definition.category === 'UNKNOWN'
    || finalWork?.definition.category === 'OTHER_WORK';
  return {
    employeeId,
    lastShift,
    lastCode: finalWork ? finalWork.token : null,
    trailingWorkDays,
    trailingOffDays,
    consecutiveDayPeriods: lastShift === 'Day' ? 1 : 0,
    consecutiveNightPeriods: lastShift === 'Night' ? 1 : 0,
    previousWeekendScore: 0,
    expectedNextShift: lastShift,
    finalRelevantDate: finalRelevant?.date || null,
    finalWorkingDate: finalWork?.date || null,
    trailingQualifyingRestDays,
    unresolvedTrailingActivities: [...new Set(unresolvedTrailingActivities)],
    transitionRestSatisfied: null,
    requiresManualReview,
    historyConfidence: 'workbook_period_only',
    userConfirmedShift: false,
  };
}

function parseRows(input: {
  rows: Array<Record<string, unknown>>;
  workforceEmployeeIds: string[];
  sourceLabel: string;
  customDefinitions?: PreviousScheduleTokenDefinition[];
}): PreviousScheduleContext {
  const matchEmployee = buildWorkforceLookup(input.workforceEmployeeIds);
  const byEmployee = new Map<string, ParsedActivity[]>();
  const unresolved = new Set<string>();
  const unresolvedRecords: NonNullable<PreviousScheduleContext['unresolvedRecords']> = [];
  const tokenCounts: Record<string, number> = {};
  const unknownTokens = new Set<string>();

  input.rows.forEach((row) => {
    const rawId = row.employeeId ?? row['Employee ID'] ?? row.EmployeeId ?? row['Staff ID'];
    const matchedId = matchEmployee(rawId);
    const sheetShift = row.__sheetShift === 'Night' ? 'Night' : row.__sheetShift === 'Day' ? 'Day' : null;
    const rawActivities: Array<{ date: string; token: string; sheetShift: SchedulingShift | null }> = [];
    const target = matchedId ? byEmployee.get(matchedId) || [] : [];
    const add = (date: string, value: unknown) => {
      const token = cleanToken(value);
      if (!date || !token) return;
      rawActivities.push({ date, token, sheetShift });
      const tokenDefinition = classifyPreviousScheduleToken(token, sheetShift, input.customDefinitions);
      tokenCounts[token] = (tokenCounts[token] || 0) + 1;
      if (tokenDefinition.category === 'UNKNOWN' || tokenDefinition.category === 'OTHER_WORK') unknownTokens.add(token);
      if (matchedId) target.push({ employeeId: matchedId, date, token, sheetShift, definition: tokenDefinition });
    };
    const verticalDate = dateHeader(String(row.date ?? row.Date ?? ''));
    add(verticalDate, row.code ?? row.Code ?? row.assignment);
    Object.entries(row).forEach(([key, value]) => add(dateHeader(key), value));
    if (matchedId) byEmployee.set(matchedId, target);
    else if (exactEmployeeId(rawId)) {
      const sourceEmployeeId = exactEmployeeId(rawId);
      unresolved.add(sourceEmployeeId);
      unresolvedRecords.push({ sourceEmployeeId, employeeName: String(row.__employeeName || '').trim(), activities: rawActivities });
    }
  });

  const employees: Record<string, PreviousEmployeeContext> = {};
  byEmployee.forEach((activities, employeeId) => { employees[employeeId] = buildEmployeeContext(employeeId, activities); });
  const conflicts: PreviousScheduleConflict[] = [];
  byEmployee.forEach((activities, employeeId) => {
    const byDate = new Map<string, ParsedActivity[]>();
    activities.filter((item) => item.definition.countsAsWork).forEach((item) => byDate.set(item.date, [...(byDate.get(item.date) || []), item]));
    byDate.forEach((items, date) => {
      const shifts = [...new Set(items.map((item) => item.definition.shift).filter(Boolean))] as SchedulingShift[];
      if (shifts.length > 1) conflicts.push({ employeeId, date, shifts, tokens: [...new Set(items.map((item) => item.token))] });
    });
  });
  return {
    source: 'excel',
    sourceLabel: input.sourceLabel,
    employees,
    unresolvedEmployeeIds: [...unresolved],
    connectedAt: new Date().toISOString(),
    tokenCounts,
    unknownTokens: [...unknownTokens].sort(),
    conflicts,
    sheetSummaries: [],
    unresolvedRecords,
  };
}

export function parsePreviousScheduleRows(input: {
  rows: Array<Record<string, unknown>>;
  workforceEmployeeIds: string[];
  sourceLabel: string;
  customDefinitions?: PreviousScheduleTokenDefinition[];
}): PreviousScheduleContext {
  return parseRows(input);
}

function schedulePeriodStart(rows: unknown[][]): string | null {
  for (const row of rows.slice(0, 12)) {
    for (const value of row) {
      const text = String(value ?? '');
      const match = text.match(/([A-Za-z]+)\s+(\d{1,2})\s*-.*?(20\d{2})/i);
      if (!match) continue;
      const parsed = Date.parse(`${match[1]} ${match[2]}, ${match[3]} UTC`);
      if (Number.isFinite(parsed)) return new Date(parsed).toISOString().slice(0, 10);
    }
  }
  return null;
}

function workbookRows(sheet: PreviousScheduleWorkbookSheet): { rows: Array<Record<string, unknown>>; summary: PreviousScheduleSheetSummary } {
  const excludedFromCoverage = /supervisor/i.test(sheet.name);
  const startDate = schedulePeriodStart(sheet.rows);
  const gregorianRowIndex = sheet.rows.findIndex((row) => row.some((value) => /^GREGORIAN$/i.test(String(value ?? '').trim())));
  const gregorianRow = gregorianRowIndex >= 0 ? sheet.rows[gregorianRowIndex] : [];
  const labelIndex = gregorianRow.findIndex((value) => /^GREGORIAN$/i.test(String(value ?? '').trim()));
  const dateColumnCount = startDate && labelIndex >= 0 ? Math.min(42, Math.max(0, gregorianRow.length - labelIndex - 1)) : 0;
  const shift: SchedulingShift | null = /night/i.test(sheet.name) ? 'Night' : /day/i.test(sheet.name) ? 'Day' : null;
  const normalized: Array<Record<string, unknown>> = [];
  let unresolvedRowCount = 0;

  if (!excludedFromCoverage && startDate && labelIndex >= 0) {
    sheet.rows.slice(gregorianRowIndex + 1).forEach((row) => {
      const identity = String(row[labelIndex] ?? '').trim();
      const match = identity.match(/\(\s*([A-Za-z0-9]{4,12})\s*\)/);
      const hasScheduleValues = row.slice(labelIndex + 1, labelIndex + 43).some((value) => cleanToken(value));
      if (!match) {
        if (hasScheduleValues && identity) unresolvedRowCount += 1;
        return;
      }
      const record: Record<string, unknown> = { employeeId: match[1], __employeeName: identity.replace(match[0], '').trim(), __sheetShift: shift };
      for (let offset = 0; offset < 42; offset += 1) {
        const value = row[labelIndex + 1 + offset];
        if (cleanToken(value)) record[addDays(startDate, offset)] = value;
      }
      normalized.push(record);
    });
  }
  return {
    rows: normalized,
    summary: {
      sheetName: sheet.name,
      startDate,
      endDate: startDate ? addDays(startDate, 41) : null,
      dateColumnCount,
      employeeRowCount: normalized.length,
      unresolvedRowCount,
      excludedFromCoverage,
    },
  };
}

export function parsePreviousScheduleWorkbook(input: {
  sheets: PreviousScheduleWorkbookSheet[];
  workforceEmployeeIds: string[];
  sourceLabel: string;
  customDefinitions?: PreviousScheduleTokenDefinition[];
}): PreviousScheduleContext {
  const parsedSheets = input.sheets.map(workbookRows);
  const context = parseRows({
    rows: parsedSheets.flatMap((item) => item.rows),
    workforceEmployeeIds: input.workforceEmployeeIds,
    sourceLabel: input.sourceLabel,
    customDefinitions: input.customDefinitions,
  });
  return { ...context, sheetSummaries: parsedSheets.map((item) => item.summary) };
}

export function mergePreviousScheduleContexts(contexts: PreviousScheduleContext[], sourceLabel: string): PreviousScheduleContext {
  const employees: Record<string, PreviousEmployeeContext> = {};
  const unresolvedEmployeeIds = new Set<string>();
  const tokenCounts: Record<string, number> = {};
  const unknownTokens = new Set<string>();
  const conflicts: PreviousScheduleConflict[] = [];
  const sheetSummaries: PreviousScheduleSheetSummary[] = [];
  const unresolvedRecords: NonNullable<PreviousScheduleContext['unresolvedRecords']> = [];
  contexts.forEach((context) => {
    Object.assign(employees, context.employees);
    context.unresolvedEmployeeIds.forEach((id) => unresolvedEmployeeIds.add(id));
    Object.entries(context.tokenCounts || {}).forEach(([token, count]) => { tokenCounts[token] = (tokenCounts[token] || 0) + count; });
    context.unknownTokens?.forEach((token) => unknownTokens.add(token));
    conflicts.push(...(context.conflicts || []));
    sheetSummaries.push(...(context.sheetSummaries || []));
    unresolvedRecords.push(...(context.unresolvedRecords || []));
  });
  return { source: 'excel', sourceLabel, employees, unresolvedEmployeeIds: [...unresolvedEmployeeIds], connectedAt: new Date().toISOString(), tokenCounts, unknownTokens: [...unknownTokens].sort(), conflicts, sheetSummaries, unresolvedRecords };
}

export function previousContextFromActiveSchedule(assignments: ScheduleAssignment[], workforceEmployeeIds: string[], sourceLabel: string): PreviousScheduleContext {
  const rows = assignments.map((item) => ({ employeeId: item.employeeId, date: item.date, code: item.code, __sheetShift: item.shift }));
  const context = parseRows({ rows, workforceEmployeeIds, sourceLabel });
  Object.values(context.employees).forEach((employee) => { employee.historyConfidence = 'active_schedule'; });
  return { ...context, source: 'active_schedule' };
}

export function emptyPreviousScheduleContext(): PreviousScheduleContext {
  return { source: 'none', sourceLabel: 'Not connected', employees: {}, unresolvedEmployeeIds: [], connectedAt: null, tokenCounts: {}, unknownTokens: [], conflicts: [], sheetSummaries: [], unresolvedRecords: [] };
}

export function codeEntryForCode(catalog: CodeCatalogEntry[], code: string): CodeCatalogEntry | null {
  const normalized = String(code || '').toUpperCase();
  return catalog.find((item) => item.dayCode === normalized || item.nightCode === normalized) || null;
}
