const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const backend = fs.readFileSync(path.join(root, 'functions', 'operationsPulseReadModel.js'), 'utf8');
const pulse = require(path.join(root, 'functions', 'operationsPulseReadModel.js'));
let failures = 0;
function assert(condition, message) { if (condition) console.log(`PASS: ${message}`); else { failures += 1; console.error(`FAIL: ${message}`); } }

assert(pulse.PULSE_SCHEMA_VERSION === 6, 'Read model exports schema v6');
assert(pulse.PULSE_API_SCHEMA_VERSION === 5, 'Read model preserves the schema v5 client contract');
assert(backend.includes('`${date}_${shiftKey}_${clean(group).toUpperCase()}`'), 'Load Stats IDs match production uppercase group IDs');

class FakeHttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
const fakeFunctions = { https: { HttpsError: FakeHttpsError } };
const fakeFunctionsV1 = {
  runWith: () => ({
    https: { onCall: (handler) => handler },
    firestore: { document: () => ({ onWrite: (handler) => handler }) },
  }),
};
const fakeDb = { collection: () => ({ doc: () => ({}) }) };
const model = pulse.createOperationsPulseReadModel({
  functions: fakeFunctions,
  functionsV1: fakeFunctionsV1,
  admin: {},
  db: fakeDb,
  normalizeRole: (value) => String(value || '').trim().toLowerCase(),
  evaluateEmployeeAccess: () => ({ allowed: true }),
  todayIsoRiyadh: () => '2026-08-09',
  normalizeCallableInvocation: (data, context) => ({ payload: data || {}, context: context || {} }),
  planBaseline: null,
});
const settings = { ccAreas: { GICU: { minDay: 1, minNight: 1 } }, gcAreas: {}, erArea: { minDay: 1, minNight: 1 }, ccIdealCount: 1, gcIdealCount: 1, erIdealCount: 1 };
const roster = { cc: { counts: { ccDay: 1, ccNight: 0, gcDay: 0, gcNight: 0, erDay: 0, erNight: 0 }, onDutyStaffDay: [{ employeeId: '001', employeeIdNormalized: '001', employeeName: 'A Staff', area: 'cc', category: 'cc', shift: 'day', shiftCode: 'D' }], onDutyStaffNight: [], coverageStaff: [] } };
const capacity = { saved: true, config: { scheduleDays: 42, areas: { cc: { dayNeed: 3, nightNeed: 2 }, gc: { dayNeed: 0, nightNeed: 0 }, er: { dayNeed: 0, nightNeed: 0 } } } };

const loadDay = model.__debug.computeDayDocument({ date: '2026-08-09', engine: { roster, events: {}, loadStats: { '2026-08-09_DAY_CC': { totalRequiredStaff: 4, totalHours: 48, updatedAtMillis: 100 } } } }, settings, capacity);
const loadPoint = loadDay.computed.coveragePoints.find((point) => point.group === 'cc' && point.shift === 'day');
assert(loadPoint.minimumNeed === 3 && loadPoint.loadNeed === 4 && loadPoint.need === 3 && loadPoint.loadHours === 48, 'Configured staffing sets Need while Load Stats remains separate workload intelligence');

const exactLoadStats = model.__debug.normalizeExactLoadStatsDocument('2026-08-09_DAY_CC', { date: '2026-08-09', shift: 'DAY', group: 'cc', totalHours: 0, totalRequiredStaff: 0, areas: {} });
assert(exactLoadStats && exactLoadStats.totalHours === 0 && exactLoadStats.totalRequiredStaff === 0, 'Exact Load Stats identity preserves a legitimate submitted zero');
['CC', 'GC', 'ER'].forEach((group) => {
  const normalized = model.__debug.normalizeExactLoadStatsDocument(`2026-08-09_NIGHT_${group}`, {
    date: '2026-08-09',
    shift: 'NIGHT',
    group: group.toLowerCase(),
    totalHours: 12,
    totalRequiredStaff: 1,
    areas: {},
  });
  assert(normalized?.group === group.toLowerCase() && normalized?.shift === 'NIGHT', `Exact ${group} Load Stats identity is accepted`);
});
assert(model.__debug.normalizeExactLoadStatsDocument('2026-08-09_DAY_CC', { date: '2026-08-09', shift: 'NIGHT', group: 'cc', areas: {} }) === null, 'Mismatched Load Stats fields are rejected instead of appearing as submitted zero');
assert(model.__debug.normalizeExactLoadStatsDocument('2026-08-09_day_cc', { date: '2026-08-09', shift: 'DAY', group: 'cc', areas: {} }) === null, 'Non-canonical Load Stats document IDs are rejected');

const noLoadDay = model.__debug.computeDayDocument({ date: '2026-08-09', engine: { roster, events: {}, loadStats: {} } }, settings, capacity);
const noLoadPoint = noLoadDay.computed.coveragePoints.find((point) => point.group === 'cc' && point.shift === 'day');
assert(noLoadPoint.need === 3 && noLoadPoint.loadNeed === null, 'Confirmed capacity provides Need when Load Stats is not submitted');

const early = model.__debug.computeDayDocument({ date: '2026-08-09', engine: { roster, loadStats: {}, events: { early: model.__debug.normalizeEvent('early', { employeeId: '001', employeeName: 'A Staff', eventType: 'early_leave', eventTypeLabel: 'Early Leave', status: 'operation_closed', startDate: '2026-08-09', endDate: '2026-08-09', affectedDates: ['2026-08-09'], shift: 'day', area: 'cc' }) } } }, settings, capacity);
const earlyPoint = early.computed.coveragePoints.find((point) => point.group === 'cc' && point.shift === 'day');
const earlyReport = early.computed.eventReport.find((event) => event.id === 'early');
assert(earlyPoint.plan === 1 && earlyPoint.actual === 1 && earlyPoint.planImpact === 0, 'Early Leave does not change Actual');
assert(earlyReport && earlyReport.impactByBucket.cc_day === 0, 'Early Leave remains in Event Report with zero headcount impact');
assert(earlyReport && earlyReport.buckets.includes('cc_day'), 'Event Report can infer the employee operational bucket from Plan membership');

const sick = model.__debug.computeDayDocument({ date: '2026-08-09', engine: { roster, loadStats: {}, events: { sick: model.__debug.normalizeEvent('sick', { employeeId: '001', employeeName: 'A Staff', eventType: 'sick_leave', eventTypeLabel: 'Sick Leave', status: 'operation_closed', startDate: '2026-08-09', endDate: '2026-08-09', affectedDates: ['2026-08-09'], shift: 'day', area: 'cc' }) } } }, settings, capacity);
const sickPoint = sick.computed.coveragePoints.find((point) => point.group === 'cc' && point.shift === 'day');
assert(sickPoint.plan === 1 && sickPoint.actual === 0 && sickPoint.planImpact === -1, 'Qualifying unavailable Event changes Actual from the immutable Plan');

if (failures) { console.error(`\nOPERATIONS PULSE V3 BACKEND SMOKE: ${failures} failure(s)`); process.exit(1); }
console.log('\nOPERATIONS PULSE V3 BACKEND SMOKE: PASS');
