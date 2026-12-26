import fs from 'node:fs';
import path from 'node:path';

import * as XLSX from 'xlsx';

const repoRoot = path.resolve(__dirname, '..');
const rosterSync = require(path.join(repoRoot, 'functions', 'rosterSync.js'));
const debug = rosterSync.__debug;

type RosterType = 'cc' | 'gc' | 'ambulatory' | 'admin';
type EvidenceKind = 'roster-workbook' | 'audit-csv' | 'roster-json' | 'source-definition';

type Evidence = {
  kind: EvidenceKind;
  file: string;
  raw: string;
  sheet?: string;
  column?: string;
  cell?: string;
  line?: number;
  rosterType?: RosterType;
};

type CodeBucket = {
  normalizedCode: string;
  rawExamples: Set<string>;
  evidence: Evidence[];
  rosterOccurrenceCount: number;
  sourceDefinitionCount: number;
  rosterTypes: Set<RosterType>;
};

const buckets = new Map<string, CodeBucket>();
const scannedFiles = new Set<string>();

const provisionalEquivalents = new Set(['ED', 'P1', 'P7', 'P11', 'P15', 'RH1', 'BR1', 'C1']);
const sourceDefinedCodes = new Set([
  'R', 'EL', 'V', 'EF', 'EA', 'HL', 'ND', 'FD', 'RD', 'PB9', 'PB12',
  'SL', 'TO', 'OT', 'OR', 'PL', 'BL', 'STL', 'EXL', 'UL', 'DL', 'ML',
  'PTL', 'MTL', 'MTEL', 'ACL', 'MX', 'GSO', 'BLS', 'NRP', 'ACLS', 'PALS',
  'O', 'OFF', 'ED', 'DS', 'GDS', 'AD', 'PD', 'NS', 'GNS', 'AN', 'PN', 'P1', 'P7',
  'P11', 'P15', 'RH1', 'BR1', 'C1', 'AMB', 'CC', 'GC', 'DC', 'DG', 'NC', 'NG',
]);

const sourceFiles = [
  'app/useRoster.ts',
  'functions/rosterSync.js',
  'app/components/RosterImport.tsx',
  'app/OperationsDashboardScreen.tsx',
  'app/orienteeUtils.ts',
  'functions/orienteeMatching.js',
  'app/EventsScreen.tsx',
  'app/officialScheduleExport.ts',
];

function relative(file: string): string {
  return path.relative(repoRoot, file).replace(/\\/g, '/');
}

function normalizeCode(value: unknown): string {
  return String(value ?? '').trim().toUpperCase();
}

function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });
}

function addEvidence(rawValue: unknown, evidence: Omit<Evidence, 'raw'>): void {
  const raw = String(rawValue ?? '').trim();
  const normalizedCode = normalizeCode(raw);
  if (!normalizedCode || normalizedCode.length > 40) return;

  let bucket = buckets.get(normalizedCode);
  if (!bucket) {
    bucket = {
      normalizedCode,
      rawExamples: new Set(),
      evidence: [],
      rosterOccurrenceCount: 0,
      sourceDefinitionCount: 0,
      rosterTypes: new Set(),
    };
    buckets.set(normalizedCode, bucket);
  }
  bucket.rawExamples.add(raw);
  bucket.evidence.push({ ...evidence, raw });
  if (evidence.kind === 'source-definition') bucket.sourceDefinitionCount += 1;
  else bucket.rosterOccurrenceCount += 1;
  if (evidence.rosterType) bucket.rosterTypes.add(evidence.rosterType);
}

function walkFiles(root: string, extensions: Set<string>): string[] {
  if (!fs.existsSync(root)) return [];
  const results: string[] = [];
  const stack = [root];
  while (stack.length) {
    const current = stack.pop()!;
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (entry.name === '.git' || entry.name === 'node_modules') continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (extensions.has(path.extname(entry.name).toLowerCase())) results.push(full);
    }
  }
  return results.sort((a, b) => naturalCompare(relative(a), relative(b)));
}

function rosterTypeFromFile(file: string): RosterType | undefined {
  const name = path.basename(file).toLowerCase();
  if (name.includes('ambulatory')) return 'ambulatory';
  if (name.includes('admin')) return 'admin';
  if (/\bcc\b/i.test(name) || name.includes('(cc)')) return 'cc';
  if (/\bgc\b/i.test(name) || name.includes('(gc)')) return 'gc';
  return undefined;
}

function scanWorkbook(file: string): void {
  scannedFiles.add(relative(file));
  const workbook = XLSX.readFile(file, { cellDates: true });
  const rosterType = rosterTypeFromFile(file);

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const matrix = debug.sheetToCompactMatrix(sheet);
    const weekdayRow = debug.findRowIndex(matrix, 'WEEKDAYS');
    const gregorianRow = 8;
    if (weekdayRow < 0 || String(matrix[gregorianRow]?.[0] || '').trim().toUpperCase() !== 'GREGORIAN') continue;
    const dateColumns = debug.getDateColumns(matrix, gregorianRow, weekdayRow);
    if (!dateColumns.length) continue;

    for (let row = gregorianRow + 1; row < matrix.length; row += 1) {
      const employee = debug.parseEmployeeCell(matrix[row]?.[0]);
      if (!employee.employeeIdNormalized) continue;
      for (const item of dateColumns) {
        const col = typeof item === 'number' ? item : item.col;
        const raw = String(matrix[row]?.[col] ?? '').trim();
        if (!raw) continue;
        addEvidence(raw, {
          kind: 'roster-workbook',
          file: relative(file),
          sheet: sheetName,
          column: XLSX.utils.encode_col(col),
          cell: XLSX.utils.encode_cell({ r: row, c: col }),
          rosterType,
        });
      }
    }
  }
}

const codeHeaderPattern = /^(?:raw)?(?:shift|schedule|roster|excel|firestore|normalized)?_?codes?$/i;

function splitCodeCell(value: unknown): string[] {
  return String(value ?? '')
    .split(/[|,;]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function scanCsv(file: string): void {
  scannedFiles.add(relative(file));
  const workbook = XLSX.readFile(file, { raw: false });
  for (const sheetName of workbook.SheetNames) {
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[sheetName], { defval: '' });
    for (const row of rows) {
      const seen = new Set<string>();
      for (const [header, value] of Object.entries(row)) {
        if (!codeHeaderPattern.test(header.replace(/\s+/g, ''))) continue;
        for (const raw of splitCodeCell(value)) {
          const normalized = normalizeCode(raw);
          if (!normalized || seen.has(normalized)) continue;
          seen.add(normalized);
          addEvidence(raw, {
            kind: 'audit-csv',
            file: relative(file),
            sheet: sheetName,
            column: header,
            rosterType: rosterTypeFromFile(file),
          });
        }
      }
    }
  }
}

function scanJsonValue(value: unknown, file: string, keyPath = '$'): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => scanJsonValue(item, file, `${keyPath}[${index}]`));
    return;
  }
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const nextPath = `${keyPath}.${key}`;
    if (codeHeaderPattern.test(key.replace(/\s+/g, ''))) {
      for (const raw of splitCodeCell(child)) {
        addEvidence(raw, { kind: 'roster-json', file: relative(file), column: nextPath });
      }
    } else {
      scanJsonValue(child, file, nextPath);
    }
  }
}

function scanEligibleJson(file: string): void {
  const rel = relative(file).toLowerCase();
  const base = path.basename(file).toLowerCase();
  const isAuditOrFixture = rel.startsWith('audit-output/') || rel.includes('/fixture') || rel.includes('/testdata');
  const isRosterNamed = /(roster|schedule|coverage)/.test(base);
  if (!isAuditOrFixture || !isRosterNamed) return;
  scannedFiles.add(relative(file));
  scanJsonValue(JSON.parse(fs.readFileSync(file, 'utf8')), file);
}

function scanSourceDefinitions(): void {
  for (const rel of sourceFiles) {
    const file = path.join(repoRoot, rel);
    if (!fs.existsSync(file)) continue;
    scannedFiles.add(rel);
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    lines.forEach((line, index) => {
      for (const code of sourceDefinedCodes) {
        const escaped = code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        if (new RegExp(`['\"]${escaped}['\"]`).test(line)) {
          addEvidence(code, { kind: 'source-definition', file: rel, line: index + 1 });
        }
      }
    });
  }
}

function appShiftClassifier(code: string): string {
  const value = normalizeCode(code).replace(/\s+/g, '');
  const leave = new Set(['R', 'EL', 'V', 'EF', 'EA', 'HL', 'ND', 'FD', 'RD', 'PB9', 'PB12', 'SL', 'TO', 'OT', 'OR', 'PL', 'BL', 'STL', 'EXL', 'UL', 'DL', 'ML', 'PTL', 'MTL', 'MTEL', 'ACL', 'MX', 'GSO', 'BLS', 'NRP', 'ACLS', 'PALS']);
  if (!value || value === 'O' || value === 'OFF') return 'OFF';
  if (value === 'ED' || /^9D\d+$/i.test(value)) return 'DAY_SHIFT';
  if (leave.has(value)) return 'VACATION';
  if (['DS', 'GDS', 'AD', 'PD'].includes(value)) return 'SUPERVISOR_DAY';
  if (['NS', 'GNS', 'AN', 'PN'].includes(value)) return 'SUPERVISOR_NIGHT';
  if (value.includes('AMB') || provisionalEquivalents.has(value) || ['CC', 'GC', 'DC', 'DG'].includes(value) || /^D[CG]\d*$/.test(value)) return 'DAY_SHIFT';
  if (['NC', 'NG'].includes(value) || /^N[CG]\d*$/.test(value)) return 'NIGHT_SHIFT';
  if (value === 'D' || /^D\d+$/i.test(value)) return 'DAY_SHIFT';
  if (value === 'N' || /^N\d+$/i.test(value)) return 'NIGHT_SHIFT';
  if (value.startsWith('9')) return 'ADMIN_DAY';
  if (value.startsWith('6')) return 'SHORT_DAY';
  return 'OTHER';
}

function uiImporterAnalysis(code: string, rosterType: RosterType): string {
  const compact = normalizeCode(code).replace(/\s+|[-_/]/g, '');
  const leave = sourceDefinedCodes.has(compact) && !['ED', 'DS', 'GDS', 'AD', 'PD', 'NS', 'GNS', 'AN', 'PN', 'P1', 'P7', 'P11', 'P15', 'RH1', 'BR1', 'C1', 'CC', 'GC', 'DC', 'DG', 'NC', 'NG', 'AMB'].includes(compact);
  let shift = '';
  let area = '';
  let clinic = '';
  if (!compact || compact === 'O' || compact === 'OFF' || leave) return `${shift}|${area}|${clinic}`;
  if (compact === 'ED') shift = 'day';
  else if (compact.includes('AMB')) { shift = 'day'; clinic = 'ambulatory'; }
  else if (rosterType === 'ambulatory' && ['P1', 'P7', 'P11', 'P15'].includes(compact)) { shift = 'day'; clinic = 'pft'; }
  else if (rosterType === 'ambulatory' && compact === 'RH1') { shift = 'day'; clinic = 'pr'; }
  else if (rosterType === 'ambulatory' && compact === 'BR1') { shift = 'day'; clinic = 'bronchoscopy'; }
  else if (rosterType === 'ambulatory' && compact === 'C1') { shift = 'day'; clinic = 'racd'; }
  else if (compact === 'CC') { shift = 'day'; area = 'cc'; }
  else if (compact === 'GC') { shift = 'day'; area = 'gc'; }
  else if (['DS', 'GDS', 'AD', 'PD'].includes(compact)) { shift = 'day'; area = compact === 'GDS' ? 'gc' : rosterType === 'cc' || rosterType === 'gc' ? rosterType : ''; }
  else if (['NS', 'GNS', 'AN', 'PN'].includes(compact)) { shift = 'night'; area = compact === 'GNS' ? 'gc' : rosterType === 'cc' || rosterType === 'gc' ? rosterType : ''; }
  else if (/^[DN]\d+$/.test(compact) && Number(compact.slice(1)) >= 40) { shift = compact[0] === 'D' ? 'day' : 'night'; area = 'er'; }
  else if (/^DG\d*$/.test(compact)) { shift = 'day'; area = 'gc'; }
  else if (/^NG\d*$/.test(compact)) { shift = 'night'; area = 'gc'; }
  else if (/^DC\d*$/.test(compact)) { shift = 'day'; area = 'cc'; }
  else if (/^NC\d*$/.test(compact)) { shift = 'night'; area = 'cc'; }
  else if (compact === 'D' || /^D\d+$/.test(compact)) { shift = 'day'; area = rosterType === 'cc' || rosterType === 'gc' ? rosterType : ''; }
  else if (compact === 'N' || /^N\d+$/.test(compact)) { shift = 'night'; area = rosterType === 'cc' || rosterType === 'gc' ? rosterType : ''; }
  else if (compact.startsWith('9') || compact.startsWith('6')) shift = 'day';
  return `${shift}|${area}|${clinic}`;
}

function eventsArea(code: string): string {
  const value = normalizeCode(code).replace(/\s+/g, '');
  const number = Number((value.match(/\d+/) || [''])[0]);
  if (Number.isFinite(number) && ((number >= 40 && number <= 45) || number === 50)) return 'er';
  if (/^9D\d+/.test(value) || value === 'ED') return 'education';
  if (/^[96]/.test(value)) return 'admin';
  if (/^CC|^DC|^NC/.test(value)) return 'cc';
  if (/^GC|^DG|^NG/.test(value)) return 'gc';
  if (value.includes('AMB') || /^P\d+/.test(value) || /^RH\d*/.test(value) || /^BR\d*/.test(value) || /^C\d+/.test(value)) return 'ambulatory';
  return '';
}

function exportArea(code: string, hint = ''): string {
  const value = normalizeCode(code).replace(/\s+/g, '');
  if (/^O/.test(value)) return 'orientee';
  if (/^9D\d+$/.test(value) || value === 'ED') return 'education';
  if (/^(AMB|BR\d*|RH\d*|P\d+|PR\d+)$/.test(value)) return 'ambulatory';
  if (value.startsWith('9') || value.startsWith('6')) return 'admin';
  const match = value.match(/^[DN](\d{1,2})$/);
  if (match) {
    const number = Number(match[1]);
    if ((number >= 40 && number <= 45) || number === 50) return 'er';
    return hint === 'gc' ? 'gc' : 'cc';
  }
  if (value === 'CC') return 'cc';
  if (value === 'GC') return 'gc';
  return '';
}

function compactAnalysis(analysis: any): string {
  return `${analysis.shift || ''}|${analysis.area || ''}|${analysis.clinic || ''}`;
}

function unique<T>(items: T[]): T[] {
  return [...new Set(items)];
}

function classifyBucket(bucket: CodeBucket) {
  const code = bucket.normalizedCode;
  const contexts = bucket.rosterTypes.size ? [...bucket.rosterTypes] : (['cc', 'gc', 'ambulatory', 'admin'] as RosterType[]);
  const functionAnalysisObjects = contexts.map((rosterType) => ({ rosterType, analysis: debug.analyzeCoverageCode(code, rosterType) }));
  const functionAnalyses = functionAnalysisObjects.map(({ rosterType, analysis }) => ({ rosterType, value: compactAnalysis(analysis) }));
  const uiAnalyses = contexts.map((rosterType) => ({ rosterType, value: uiImporterAnalysis(code, rosterType) }));
  const functionValues = unique(functionAnalyses.map((item) => item.value));
  const uiValues = unique(uiAnalyses.map((item) => item.value));
  const shiftType = debug.classifyShift(code);
  const appShiftType = appShiftClassifier(code);
  const inferredShift = unique(functionAnalyses.map(({ value }) => value.split('|')[0]).filter(Boolean));
  const inferredArea = unique(functionAnalyses.map(({ value }) => value.split('|')[1]).filter(Boolean));
  const event = eventsArea(code);
  const exported = unique(contexts.map((context) => exportArea(code, context)));
  const recognized = shiftType !== 'OTHER' || functionAnalysisObjects.some(({ analysis }) => (
    analysis.isOff || analysis.isLeave || analysis.isOrientee || analysis.shift || analysis.area || analysis.clinic
  ));
  const conflicts: string[] = [];
  if (shiftType !== appShiftType) conflicts.push(`useRoster shift=${appShiftType}; rosterSync shift=${shiftType}`);
  if (JSON.stringify(functionAnalyses) !== JSON.stringify(uiAnalyses)) conflicts.push('RosterImport coverage analysis differs from rosterSync');
  if (/^O(?!FF)/.test(code)) conflicts.push('rosterSync parses orientee metadata; RosterImport coverage analyzer does not');
  if (event && inferredArea.length && !inferredArea.includes(event) && !(event === 'education' && inferredShift.includes('day'))) conflicts.push(`Events area=${event}; rosterSync area=${inferredArea.join('/') || 'none'}`);
  const exportConcrete = exported.filter(Boolean);
  if (exportConcrete.length && inferredArea.length && !exportConcrete.some((area) => inferredArea.includes(area)) && !exportConcrete.includes('education') && !exportConcrete.includes('orientee')) conflicts.push(`official export area=${exportConcrete.join('/')}; rosterSync area=${inferredArea.join('/')}`);
  if (/^[DN](?:46|47|48|49)$/.test(code)) conflicts.push('Legacy audit heuristic treats code >=40 as ER; production ER contract excludes 46-49');
  if (['DGC', 'NGC', 'DCC', 'NCC'].includes(code)) conflicts.push('rosterSync has explicit composite handling; RosterImport lacks the same exact branches');

  const ambiguityNotes: string[] = [];
  if (!recognized) ambiguityNotes.push('No current rosterSync shift/coverage classification');
  if (/^9D/.test(code) && !/^9D\d+$/.test(code)) ambiguityNotes.push('Starts with 9D but fails the approved numeric-suffix rule');
  if (['CC', 'GC'].includes(code)) ambiguityNotes.push('Can represent an area/day assignment; confirm whether it is a 9-duty equivalent');
  ambiguityNotes.push(...conflicts);

  return {
    normalizedCode: code,
    rawExamples: [...bucket.rawExamples].sort(naturalCompare),
    count: bucket.rosterOccurrenceCount + bucket.sourceDefinitionCount,
    rosterOccurrenceCount: bucket.rosterOccurrenceCount,
    sourceDefinitionCount: bucket.sourceDefinitionCount,
    sourceFiles: unique(bucket.evidence.map((item) => item.file)).sort(naturalCompare),
    sheetNames: unique(bucket.evidence.map((item) => item.sheet).filter(Boolean) as string[]).sort(naturalCompare),
    columns: unique(bucket.evidence.map((item) => item.column).filter(Boolean) as string[]).sort(naturalCompare),
    startsWith9: code.startsWith('9'),
    matchesNumeric9D: /^9D\d+$/.test(code),
    provisionalEquivalent: code.startsWith('9') || provisionalEquivalents.has(code),
    currentClassifierResult: shiftType,
    inferredShift,
    inferredArea,
    recognized,
    ambiguityNotes,
    classifiers: {
      useRoster: appShiftType,
      rosterSyncShift: shiftType,
      rosterSyncCoverage: functionAnalyses,
      rosterImportCoverage: uiAnalyses,
      eventsArea: event,
      officialScheduleExportArea: exported,
    },
    evidence: bucket.evidence,
  };
}

function csvEscape(value: unknown): string {
  const text = Array.isArray(value) ? value.join(' | ') : String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function chooseOutputPath(relativePath: string, stamp: string): string {
  const standard = path.join(repoRoot, relativePath);
  if (!fs.existsSync(standard)) return standard;
  const extension = path.extname(standard);
  return standard.slice(0, -extension.length) + `-${stamp}` + extension;
}

function candidateStatus(record: any): string[] {
  const statuses: string[] = [];
  if (record.currentClassifierResult !== 'OTHER') statuses.push('confirmed by existing code');
  if (record.rosterOccurrenceCount > 0) statuses.push('observed in roster');
  if (record.ambiguityNotes.length) statuses.push('ambiguous');
  if (!record.recognized) statuses.push('unknown');
  statuses.push('requires owner decision');
  return unique(statuses);
}

function main(): void {
  const workbookFiles = walkFiles(repoRoot, new Set(['.xlsx', '.xls']));
  workbookFiles.forEach(scanWorkbook);

  const auditRoot = path.join(repoRoot, 'audit-output');
  walkFiles(auditRoot, new Set(['.csv'])).forEach(scanCsv);
  walkFiles(repoRoot, new Set(['.json'])).forEach(scanEligibleJson);
  scanSourceDefinitions();

  const records = [...buckets.values()].map(classifyBucket).sort((a, b) => naturalCompare(a.normalizedCode, b.normalizedCode));
  const rosterObserved = records.filter((record) => record.rosterOccurrenceCount > 0);
  const startsWith9 = rosterObserved.filter((record) => record.startsWith9).map((record) => record.normalizedCode);
  const approximatelySevenToFour = rosterObserved.filter((record) => record.currentClassifierResult === 'ADMIN_DAY' || record.currentClassifierResult === 'SHORT_DAY' || record.normalizedCode === 'ED' || record.matchesNumeric9D || ['P1', 'P7', 'P11', 'P15', 'RH1', 'BR1', 'C1', 'CC', 'GC'].includes(record.normalizedCode)).map((record) => record.normalizedCode);
  const containsRequestedFragments = rosterObserved.filter((record) => /(ED|BR|RH|C|P)/.test(record.normalizedCode)).map((record) => record.normalizedCode);
  const unknown = rosterObserved.filter((record) => !record.recognized).map((record) => record.normalizedCode);
  const conflicts = records.filter((record) => record.ambiguityNotes.some((note: string) => note.includes('differs') || note.includes('range') || note.includes('explicit composite') || note.includes('parses orientee') || note.includes('Events area') || note.includes('official export')));
  const candidateCodes = records.filter((record) => record.startsWith9 || provisionalEquivalents.has(record.normalizedCode));
  const candidates = candidateCodes.map((record) => ({ code: record.normalizedCode, status: candidateStatus(record) }));

  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const jsonPath = chooseOutputPath('audit-output/dashboard-code-census.json', stamp);
  const csvPath = chooseOutputPath('audit-output/dashboard-code-census.csv', stamp);
  const reportPath = chooseOutputPath('docs/dashboard-code-census-report.md', stamp);
  [jsonPath, csvPath, reportPath].forEach((file) => fs.mkdirSync(path.dirname(file), { recursive: true }));

  const output = {
    generatedAt: new Date().toISOString(),
    scope: 'Project-local files only; no Firebase or OneDrive access',
    privacy: 'Only schedule-code values and source locations are retained; employee names and IDs are excluded',
    filesScanned: [...scannedFiles].sort(naturalCompare),
    fileCount: scannedFiles.size,
    workbookFileCount: workbookFiles.length,
    observedRosterCodeCount: rosterObserved.length,
    allUniqueCodeCount: records.length,
    startsWith9,
    approximatelySevenToFour,
    containsRequestedFragments,
    unknown,
    conflicts: conflicts.map((record) => ({ code: record.normalizedCode, notes: record.ambiguityNotes })),
    provisionalCandidates: candidates,
    records,
  };
  fs.writeFileSync(jsonPath, `${JSON.stringify(output, null, 2)}\n`, 'utf8');

  const headers = ['normalizedCode', 'rawExamples', 'count', 'rosterOccurrenceCount', 'sourceDefinitionCount', 'sourceFiles', 'sheetNames', 'columns', 'startsWith9', 'matchesNumeric9D', 'provisionalEquivalent', 'currentClassifierResult', 'inferredShift', 'inferredArea', 'recognized', 'ambiguityNotes'];
  const csvRows = [headers.join(',')];
  for (const record of records) csvRows.push(headers.map((header) => csvEscape((record as any)[header])).join(','));
  fs.writeFileSync(csvPath, `${csvRows.join('\n')}\n`, 'utf8');

  const report = `# Dashboard Roster Code Census\n\n` +
    `Generated: ${output.generatedAt}\n\n` +
    `Scope: project-local roster workbooks, audit CSV/eligible roster JSON files, and selected production code definitions. No Firebase or OneDrive access occurred. Employee names and IDs were not retained.\n\n` +
    `## Summary\n\n` +
    `- Files scanned: ${output.fileCount}\n` +
    `- Workbook files scanned: ${output.workbookFileCount}\n` +
    `- Unique codes observed in roster/audit data: ${output.observedRosterCodeCount}\n` +
    `- Unique codes including source-only definitions: ${output.allUniqueCodeCount}\n` +
    `- Unknown/unclassified observed codes: ${unknown.length}\n\n` +
    `## All Unique Codes\n\n${records.map((record) => `\`${record.normalizedCode}\``).join(', ')}\n\n` +
    `## Codes Beginning With 9\n\n${startsWith9.map((code) => `\`${code}\``).join(', ') || 'None'}\n\n` +
    `## Approximate 07:00-16:00 Codes\n\nDerived from current classifier behavior, not approved business meaning.\n\n${approximatelySevenToFour.map((code) => `\`${code}\``).join(', ') || 'None'}\n\n` +
    `## Requested Fragments\n\nCodes containing ED, BR, RH, C, or P:\n\n${containsRequestedFragments.map((code) => `\`${code}\``).join(', ') || 'None'}\n\n` +
    `## Unknown Or Unclassified\n\n${unknown.map((code) => `\`${code}\``).join(', ') || 'None'}\n\n` +
    `## Classification Conflicts\n\n${conflicts.length ? conflicts.map((record) => `- \`${record.normalizedCode}\`: ${record.ambiguityNotes.join('; ')}`).join('\n') : 'No conflicts detected.'}\n\n` +
    `## 9-Duty-Equivalent Candidates\n\nThese candidates are not automatically approved.\n\n| Code | Evidence status |\n|---|---|\n${candidates.map((item) => `| \`${item.code}\` | ${item.status.join('; ')} |`).join('\n')}\n\n` +
    `## Owner Decisions\n\n- Approve or reject every source/roster-observed code in the candidate table.\n` +
    `- Decide whether source-only \`P7\` is valid despite no roster occurrence in the scanned files.\n` +
    `- Resolve composite area-code and ER-range classifier conflicts before dashboard reorganization.\n`;
  fs.writeFileSync(reportPath, report, 'utf8');

  console.log(JSON.stringify({
    filesScanned: output.fileCount,
    workbookFilesScanned: output.workbookFileCount,
    observedUniqueCodes: output.observedRosterCodeCount,
    allUniqueCodes: output.allUniqueCodeCount,
    startsWith9,
    provisionalCandidates: candidates.map((item) => item.code),
    unknown,
    classificationConflictCount: conflicts.length,
    outputs: [relative(jsonPath), relative(csvPath), relative(reportPath)],
  }, null, 2));
}

main();
