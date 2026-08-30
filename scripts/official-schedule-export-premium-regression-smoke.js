const fs = require('fs');
const path = require('path');
const assert = require('assert');
const Module = require('module');

const root = path.resolve(__dirname, '..');
const exportPath = path.join(root, 'app', 'officialScheduleExport.ts');
const modalPath = path.join(root, 'app', 'OfficialScheduleExportModal.tsx');
const exportSource = fs.readFileSync(exportPath, 'utf8');
const modalSource = fs.readFileSync(modalPath, 'utf8');

function count(source, token) {
  return source.split(token).length - 1;
}

function check(name, condition) {
  assert.ok(condition, name);
  console.log(`PASS: ${name}`);
}

check('official export keeps the 42-day production limit', /const MAX_EXPORT_DAYS = 42;/.test(exportSource));
check('official export remains A4 landscape without horizontal date chunking', /size: A4 landscape;/.test(exportSource) && !/dateChunks|chunkDates|21 \+ 21/.test(exportSource));
check('all-area export keeps one employee row across day, night, and orientee movements', /mergeExportRows\(\[\.\.\.dayRows, \.\.\.nightRows, \.\.\.orienteeRows\]\)/.test(exportSource));
check('daily area and shift metadata stay on the unified employee row', /cellAreas: Record<string, string\[\]>/.test(exportSource) && /cellShifts: Record<string, Array<'day' \| 'night'>>/.test(exportSource));
check('PDF keeps one combined Employee / ID identity column', /Employee \/ ID/.test(exportSource) && !/<th class="id">ID<\/th>/.test(exportSource));
check('long real codes remain preserved with visual-only size reduction', /code-long/.test(exportSource) && /code-xlong/.test(exportSource));
check('grid has no old first-three-code truncation', /function gridCellTokens/.test(exportSource) && /gridCellTokens\(codes\)\.map/.test(exportSource) && !/unique\.slice\(0, 3\)/.test(exportSource));

check('grid source uses imported daily schedule contexts', /swapAvailabilityIndex/.test(exportSource) && /_context/.test(exportSource));
check('grid source reads the four imported roster contexts only', /const ROSTER_CONTEXT_TYPES = \['cc', 'gc', 'admin', 'ambulatory'\] as const;/.test(exportSource));
check('grid no longer depends on rosterDailyCoverage for schedule cells', !/rosterDailyCoverage/.test(exportSource));
check('imported leave is retained as employee-level schedule data', /adjustmentStatus: isImportedLeave \? 'imported_leave'/.test(exportSource));
check('shared schedule code contract decides imported leave semantics', /classifyScheduleCode\(shiftCode/.test(exportSource) && /analysis\.isLeave/.test(exportSource));
check('effective employee roster type is preserved for imported leave grouping', /const employeeRosterType = normalizeExportArea\(item\?\.rosterType\) \|\| sourceRosterType;/.test(exportSource));
check('imported leave remains visible under day/night filters instead of being dropped', /member\.adjustmentStatus === 'imported_leave' \|\| classifyScheduleCode\(member\.shiftCode\)\.isLeave/.test(exportSource));

check('planned leave and sick-exception use distinct print-safe treatments', /cell-leave-planned/.test(exportSource) && /cell-leave-alert/.test(exportSource));
check('PDF adds compact month bands above the 42-day header', /function buildMonthBandHtml/.test(exportSource) && /month-row/.test(exportSource));
check('PDF adds weekly scan rhythm without splitting the period', /week-start/.test(exportSource) && /week-alt/.test(exportSource));
check('operational groups have premium print-safe section bands', /group-ccer/.test(exportSource) && /group-gc/.test(exportSource) && /group-education/.test(exportSource) && /group-orientee/.test(exportSource));
check('Respiratory Assistance label is human-readable', /Respiratory Assistance/.test(exportSource));
check('Event Appendix keeps semantic row accents', /function eventAppendixClass/.test(exportSource) && /event-planned/.test(exportSource) && /event-alert/.test(exportSource) && /event-change/.test(exportSource));
check('code changes keep final grid code and complete appendix audit trail', /raw\.includes\('->'\)/.test(exportSource) && /cell-change::after/.test(exportSource) && /Event Appendix/.test(exportSource));
check('Excel retains compact no-truncation schedule text', /formatGridCellText\(row\.cells\[date\] \|\| \[\]\)/.test(exportSource));
check('Excel remains A4 landscape fit-to-width', /fitToWidth: 1/.test(exportSource));

check('export modal still uses the unified DutySync date range calendar', /DutySyncDateRangeCalendar/.test(modalSource) && !/SemanticDateTimePicker/.test(modalSource));
check('export modal still enforces the 42-day range', /Maximum 42 days/.test(modalSource) && /dayCount > 42/.test(modalSource));
check('export modal retains keyboard-safe behavior', /KeyboardAvoidingView/.test(modalSource) && /keyboardShouldPersistTaps="handled"/.test(modalSource));

check('export keeps one Firestore getDoc call site while fan-out drops to four contexts per date', count(exportSource, 'getDoc(') === 1 && /ROSTER_CONTEXT_TYPES\.map\(\(type\) => getDoc/.test(exportSource));
check('event query getDocs call site is unchanged', count(exportSource, 'getDocs(') === 1);
check('official export audit write call site is unchanged', count(exportSource, 'setDoc(') === 1);
check('modal Firestore read call site is unchanged', count(modalSource, 'getDocs(') === 1);
check('modal still adds no Firestore writes', count(modalSource, 'setDoc(') === 0);
check('no new export rendering dependency was introduced', !/react-native-view-shot|html-to-pdf|pdf-lib/.test(exportSource));

// Runtime regression for the critical production bug: imported leave must survive
// between normal day/night codes on one employee row and retain effective roster area.
let ts;
try {
  ts = require(path.join(root, 'node_modules', 'typescript'));
} catch (firstError) {
  ts = require('typescript');
}

let runtimeSource = exportSource + `\nexport const __officialExportPrivateRegression = { buildCoverageDay, buildScheduleSections, exportCellVisualKind, buildMonthBandHtml };\n`;
const compiled = ts.transpileModule(runtimeSource, {
  fileName: exportPath,
  compilerOptions: {
    target: ts.ScriptTarget.ES2020,
    module: ts.ModuleKind.CommonJS,
    esModuleInterop: true,
  },
}).outputText;

const originalLoad = Module._load;
function classifyScheduleCode(code, ctx = {}) {
  const normalizedCode = String(code || '').trim().toUpperCase();
  const rosterType = String(ctx.rosterType || '').trim().toLowerCase();
  if (normalizedCode === 'V' || normalizedCode === 'SL') {
    return {
      normalizedCode,
      classification: 'leave',
      isLeave: true,
      isWorking: false,
      isOrientee: false,
      isOutOfService: false,
      area: '',
      category: 'leave',
      shift: '',
    };
  }
  if (/^D/.test(normalizedCode)) {
    return {
      normalizedCode,
      classification: 'standard_shift',
      isLeave: false,
      isWorking: true,
      isOrientee: false,
      isOutOfService: false,
      area: rosterType === 'gc' ? 'gc' : 'cc',
      category: 'standard_shift',
      shift: 'day',
    };
  }
  if (/^N/.test(normalizedCode)) {
    return {
      normalizedCode,
      classification: 'standard_shift',
      isLeave: false,
      isWorking: true,
      isOrientee: false,
      isOutOfService: false,
      area: rosterType === 'gc' ? 'gc' : 'cc',
      category: 'standard_shift',
      shift: 'night',
    };
  }
  return {
    normalizedCode,
    classification: normalizedCode ? 'coverage' : 'off',
    isLeave: false,
    isWorking: !!normalizedCode,
    isOrientee: false,
    isOutOfService: false,
    area: rosterType,
    category: 'coverage',
    shift: '',
  };
}

Module._load = function(request, parent, isMain) {
  if (request === 'expo-file-system/legacy') return { documentDirectory: '/tmp/', EncodingType: { Base64: 'base64' } };
  if (request === 'expo-mail-composer') return {};
  if (request === 'expo-print') return {};
  if (request === 'expo-sharing') return {};
  if (request === 'firebase/firestore') return { collection(){}, doc(){}, getDoc(){}, getDocs(){}, limit(){}, query(){}, serverTimestamp(){}, where(){} };
  if (request === 'xlsx') return {};
  if (request === './firebaseConfig') return { db: {} };
  if (request === './shiftTiming') return { getOperationalShiftSlots: () => ({ current: { date: '2026-06-28', shift: 'DAY' } }) };
  if (request === './orienteeUtils') return { isOrienteeShiftCode: () => false };
  if (request === './bookingScheduleImpact') return { loadConfirmedBookingLeaveImpactMap: async () => ({}) };
  if (request === './scheduleCodeContract') return { classifyScheduleCode };
  if (request === './viewAs/guardedFirestore') return { setDoc: async () => {} };
  return originalLoad.apply(this, arguments);
};

try {
  const runtimeModule = new Module(path.join(root, 'app', '__official_export_regression_runtime.js'), module);
  runtimeModule.filename = path.join(root, 'app', '__official_export_regression_runtime.js');
  runtimeModule.paths = Module._nodeModulePaths(path.join(root, 'app'));
  runtimeModule._compile(compiled, runtimeModule.filename);
  const priv = runtimeModule.exports.__officialExportPrivateRegression;
  assert.ok(priv, 'private runtime regression functions are available');

  const employee = { employeeId: '00123', employeeIdNormalized: '123', employeeName: 'TEST EMPLOYEE' };
  const context = (sourceRosterType, shiftCode, shift = '', employeeRosterType = sourceRosterType) => ([{
    rosterType: sourceRosterType,
    employees: [{ ...employee, rosterType: employeeRosterType, shiftCode, shift }],
  }]);

  const day1 = priv.buildCoverageDay('2026-06-28', context('cc', 'D5', 'day'));
  const day2 = priv.buildCoverageDay('2026-06-29', context('cc', 'V'));
  const day3 = priv.buildCoverageDay('2026-06-30', context('gc', 'N3', 'night'));
  const sections = priv.buildScheduleSections([day1, day2, day3], { area: 'all', shift: 'both' });
  assert.strictEqual(sections.length, 1, 'all-area schedule should render one logical section');
  assert.strictEqual(sections[0].rows.length, 1, 'same employee should remain one row');
  const row = sections[0].rows[0];
  assert.deepStrictEqual(
    [row.cells['2026-06-28'][0], row.cells['2026-06-29'][0], row.cells['2026-06-30'][0]],
    ['D5', 'V', 'N3'],
    'imported leave must remain between day/night codes',
  );
  assert.strictEqual(priv.exportCellVisualKind(['V']), 'leave-planned', 'imported V should use planned-leave print treatment');

  const educationLeave = priv.buildCoverageDay('2026-07-01', context('admin', 'V', '', 'education'));
  assert.strictEqual(educationLeave.coverageStaff[0].area, 'education', 'effective roster area must survive imported leave');

  const monthBand = priv.buildMonthBandHtml(['2026-06-28', '2026-06-29', '2026-06-30', '2026-07-01']);
  assert.ok(monthBand.includes('JUN 2026') && monthBand.includes('JUL'), 'month band should span cross-month periods');
  console.log('PASS: runtime imported-leave + one-row + month-band regression');
} finally {
  Module._load = originalLoad;
}

console.log('');
console.log('============================================================');
console.log(' PASS: OFFICIAL SCHEDULE EXPORT PREMIUM V1.1 REGRESSION');
console.log('============================================================');
