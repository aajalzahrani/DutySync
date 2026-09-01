const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
const backend = read('functions/operationsPulseReadModel.js');
const planBackend = read('functions/planBaselineService.js');
const index = read('functions/index.js');
const rules = read('firestore.rules');
let failures = 0;
function assert(condition, message) { if (condition) console.log(`PASS: ${message}`); else { failures += 1; console.error(`FAIL: ${message}`); } }
function includes(text, value, message) { assert(text.includes(value), message); }
function excludes(text, value, message) { assert(!text.includes(value), message); }

for (const collection of ['operationsPulseDays','operationsPulseDomains','operationsPulsePeriods']) includes(backend, `"${collection}"`, `Read model defines ${collection}`);
for (const collection of ['rosterPlanBaselinePeriods','rosterPlanBaselineVersions','rosterPlanBaselineDays','operationsCapacityPeriods']) includes(planBackend, `"${collection}"`, `Plan/Capacity defines isolated ${collection}`);
includes(rules, 'match /{collectionId}/{document=**}', 'Existing broad Firestore catch-all remains unchanged');
includes(backend, 'PULSE_SCHEMA_VERSION = 6', 'Read model is schema v6');
includes(backend, 'PULSE_API_SCHEMA_VERSION = 5', 'Client contract remains schema v5 during the storage rebuild');
includes(backend, 'requestedSchema >= PULSE_API_SCHEMA_VERSION', 'Backend preserves rolling compatibility for existing Pulse clients');
includes(backend, '{ ...bundle, schemaVersion: PULSE_API_SCHEMA_VERSION }', 'Storage schema v6 is not leaked as a breaking client contract');
includes(backend, '{ ...bundle, schemaVersion: 4 }', 'Older clients receive a schema-4-compatible envelope during rollout');
includes(backend, 'const PERIOD_DAYS = 42', 'Read model preserves 42-day periods');
includes(backend, 'Date.UTC(2026, 0, 11)', 'Backend preserves approved P1 2026 anchor');
includes(backend, 'DOMAIN_SHARD_COUNTS = Object.freeze({ requests: 4, swaps: 2, bookings: 2, education: 2 })', 'Domain shards stay bounded');
includes(backend, 'assertPulseViewer', 'Pulse callable checks server-side access');
includes(backend, 'value === "owner" || value === "operation"', 'Pulse server access remains Owner + Operation');
includes(backend, 'clean(group).toUpperCase()', 'Load Stats IDs use production uppercase group identity');
includes(backend, 'plan_baseline_managed', 'Operational roster completion never changes Plan or rebuilds the reporting model');
includes(backend, 'this completion signal requires no reads or writes', 'Operational upload completion adds zero Pulse Firestore I/O');
includes(backend, 'loadActiveBaselineForPeriod', 'Plan reads the active isolated baseline');
includes(backend, 'loadCapacitySettingsForPeriod', 'Need can use confirmed structural capacity');
includes(backend, 'syncOperationsPulseOnPlanBaselineWrite', 'Baseline activation rebuilds a materialized period');
includes(backend, 'syncOperationsPulseOnCapacityWrite', 'Capacity changes rebuild a materialized period');
includes(index, 'createPlanBaselineService', 'Functions index creates isolated Plan Baseline service');
includes(index, 'planBaseline: planBaselineService.helpers', 'Pulse receives Plan Baseline through read-only helpers');
excludes(index, 'operationsPulseReadModel.syncRosterImportResult(result)', 'Operational import flow does not synchronously depend on Pulse');

for (const name of [
  'loadOperationsPulseReadModel','syncOperationsPulseOnShiftEventWrite','syncOperationsPulseOnLoadStatsWrite',
  'syncOperationsPulseOnRequestWrite','syncOperationsPulseOnSwapWrite','syncOperationsPulseOnBookingWrite',
  'syncOperationsPulseOnEducationalActivityWrite','syncOperationsPulseOnRosterUploadWrite',
  'syncOperationsPulseOnPlanBaselineWrite','syncOperationsPulseOnCapacityWrite','syncOperationsPulseOnCoverageSettingsWrite'
]) includes(backend, name, `Pulse backend exports ${name}`);
for (const name of ['loadPlanBaselineControl','stagePlanBaselineOverride','activatePlanBaselineDraft','saveOperationsCapacityPeriod','capturePlanBaselineOnCoverageCreate','confirmPlanBaselineOnRosterUploadWrite']) includes(planBackend, name, `Plan backend exports ${name}`);

const unavailableBlock = backend.match(/UNAVAILABLE_EVENT_TYPES = new Set\(\[[\s\S]*?\]\);/)?.[0] || '';
for (const type of ['sick_leave','emergency_leave','annual_leave','death_leave','accompany_leave','absence']) includes(unavailableBlock, `"${type}"`, `${type} changes Actual`);
for (const type of ['early_leave','late_coming','booking_leave']) excludes(unavailableBlock, type, `${type} does not reduce Actual`);
excludes(backend, 'shiftStaffAdjustments', 'Saved staff adjustments are not silently added to Actual');
includes(backend, 'const need = minimumNeed', 'Need remains the configured staffing requirement');
excludes(backend, 'loadOperationalRosterSourcesForPeriod', 'Missing Plan Baseline never falls back to mutable operational coverage');
includes(backend, 'planImpact: actualValue - planValue', 'Plan impact is Actual minus Plan');
includes(backend, 'gap: actualValue - need', 'Gap is Actual minus Need');
includes(backend, 'eventPlanBuckets', 'Event Report can infer area/shift membership from Plan');
includes(backend, '...(sequence > 0 ? { codeChangeSequence: sequence } : {})', 'Event Report omits absent optional codeChangeSequence instead of writing undefined');
assert((backend.match(/stableClone\(computeDayDocument\(/g) || []).length === 5, 'Every Operations Pulse day-document write sanitizes computed payloads at the Firestore boundary');

const pulse = require(path.join(root, 'functions', 'operationsPulseReadModel.js'));
const p1 = pulse.__debug.periodForDate('2026-01-11');
assert(p1.period === 1 && p1.start === '2026-01-11' && p1.end === '2026-02-21', 'P1 2026 boundaries are exact');
const p6 = pulse.__debug.periodForDate('2026-08-09');
assert(p6.period === 6 && p6.start === '2026-08-09' && p6.end === '2026-09-19', 'Period 6 matches uploaded roster files');

class FakeHttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
const fakeFunctions = { https: { HttpsError: FakeHttpsError } };
const fakeFunctionsV1 = { runWith: () => ({ https: { onCall: (handler) => handler }, firestore: { document: () => ({ onWrite: (handler) => handler }) } }) };
const fakeDb = { collection: () => ({ doc: () => ({}) }) };
const model = pulse.createOperationsPulseReadModel({
  functions: fakeFunctions, functionsV1: fakeFunctionsV1, admin: {}, db: fakeDb,
  normalizeRole: (v) => String(v || '').trim().toLowerCase(), evaluateEmployeeAccess: () => ({ allowed: true }),
  todayIsoRiyadh: () => '2026-08-09', normalizeCallableInvocation: (data, context) => ({ payload: data || {}, context: context || {} }), planBaseline: null,
});
const settings = { ccAreas: { GICU: { minDay: 1, minNight: 1 } }, gcAreas: {}, erArea: { minDay: 1, minNight: 1 }, ccIdealCount: 1, gcIdealCount: 1, erIdealCount: 1 };
const roster = { cc: { counts: { ccDay: 1, ccNight: 0, gcDay: 0, gcNight: 0, erDay: 0, erNight: 0 }, onDutyStaffDay: [{ employeeId: '001', employeeIdNormalized: '001', employeeName: 'A Staff', area: 'cc', category: 'cc', shift: 'day', shiftCode: 'D' }], onDutyStaffNight: [], coverageStaff: [] } };
const capacity = { saved: true, config: { scheduleDays: 42, areas: { cc: { dayNeed: 3, nightNeed: 2 }, gc: { dayNeed: 0, nightNeed: 0 }, er: { dayNeed: 0, nightNeed: 0 } } } };

const loadDay = model.__debug.computeDayDocument({ date: '2026-08-09', engine: { roster, events: {}, loadStats: { '2026-08-09_DAY_CC': { totalRequiredStaff: 4, totalHours: 48, updatedAtMillis: 100 } } } }, settings, capacity);
const loadPoint = loadDay.computed.coveragePoints.find((p) => p.group === 'cc' && p.shift === 'day');
assert(loadPoint.minimumNeed === 3 && loadPoint.loadNeed === 4 && loadPoint.need === 3, 'Load Stats remains separate and cannot change confirmed structural Need');

const noLoadDay = model.__debug.computeDayDocument({ date: '2026-08-09', engine: { roster, events: {}, loadStats: {} } }, settings, capacity);
const noLoadPoint = noLoadDay.computed.coveragePoints.find((p) => p.group === 'cc' && p.shift === 'day');
assert(noLoadPoint.need === 3 && noLoadPoint.loadNeed === null, 'Confirmed capacity supplies Need without Load Stats');

const early = model.__debug.computeDayDocument({ date: '2026-08-09', engine: { roster, loadStats: {}, events: { early: model.__debug.normalizeEvent('early', { employeeId: '001', employeeName: 'A Staff', eventType: 'early_leave', eventTypeLabel: 'Early Leave', status: 'operation_closed', startDate: '2026-08-09', endDate: '2026-08-09', affectedDates: ['2026-08-09'], shift: 'day', area: '' }) } } }, settings, capacity);
const earlyPoint = early.computed.coveragePoints.find((p) => p.group === 'cc' && p.shift === 'day');
const earlyReport = early.computed.eventReport.find((e) => e.id === 'early');
assert(earlyPoint.plan === 1 && earlyPoint.actual === 1 && earlyPoint.planImpact === 0, 'Early Leave does not change Actual');
assert(earlyReport && earlyReport.impactByBucket.cc_day === 0 && earlyReport.buckets.includes('cc_day'), 'Early Leave remains in filtered Event Report with zero impact');

const legacyEventWithoutSequence = {
  id: 'legacy-no-sequence',
  employeeId: '001',
  employeeIdNormalized: '1',
  employeeName: 'A Staff',
  eventType: 'early_leave',
  eventTypeLabel: 'Early Leave',
  status: 'operation_closed',
  startDate: '2026-08-09',
  endDate: '2026-08-09',
  affectedDates: ['2026-08-09'],
  shift: 'day',
  area: 'cc',
  originalShiftCode: 'D',
  newShiftCode: '',
  code: '',
  hours: 0,
  createdAtMillis: 1,
};
const legacyComputed = model.__debug.computeDayDocument({
  date: '2026-08-09',
  engine: { roster, loadStats: {}, events: { legacy: legacyEventWithoutSequence } },
}, settings, capacity);
const legacyReport = legacyComputed.computed.eventReport.find((item) => item.id === 'legacy-no-sequence');
assert(legacyReport && !Object.prototype.hasOwnProperty.call(legacyReport, 'codeChangeSequence'), 'Legacy event without codeChangeSequence produces a Firestore-safe Event Report item with the optional field omitted');
function containsUndefined(value) {
  if (value === undefined) return true;
  if (Array.isArray(value)) return value.some(containsUndefined);
  if (value && typeof value === 'object') return Object.values(value).some(containsUndefined);
  return false;
}
assert(!containsUndefined(legacyComputed), 'Operations Pulse computed day document contains no nested undefined values for the legacy failure case');

const late = model.__debug.computeDayDocument({ date: '2026-08-09', engine: { roster, loadStats: {}, events: { late: model.__debug.normalizeEvent('late', { employeeId: '001', employeeName: 'A Staff', eventType: 'late_coming', eventTypeLabel: 'Late Coming', status: 'operation_closed', startDate: '2026-08-09', endDate: '2026-08-09', affectedDates: ['2026-08-09'], shift: 'day' }) } } }, settings, capacity);
const latePoint = late.computed.coveragePoints.find((p) => p.group === 'cc' && p.shift === 'day');
assert(latePoint.actual === 1, 'Late Coming does not change Actual');

const sick = model.__debug.computeDayDocument({ date: '2026-08-09', engine: { roster, loadStats: {}, events: { sick: model.__debug.normalizeEvent('sick', { employeeId: '001', employeeName: 'A Staff', eventType: 'sick_leave', eventTypeLabel: 'Sick Leave', status: 'operation_closed', startDate: '2026-08-09', endDate: '2026-08-09', affectedDates: ['2026-08-09'], shift: 'day' }) } } }, settings, capacity);
const sickPoint = sick.computed.coveragePoints.find((p) => p.group === 'cc' && p.shift === 'day');
assert(sickPoint.plan === 1 && sickPoint.actual === 0 && sickPoint.planImpact === -1, 'Qualifying unavailable Event reduces Actual from immutable Plan');

const support = model.__debug.computeDayDocument({ date: '2026-08-09', engine: { roster, loadStats: {}, events: {
  supportA: model.__debug.normalizeEvent('supportA', { employeeId: '001', employeeName: 'A Staff', eventType: 'overtime', eventTypeLabel: 'Overtime', status: 'operation_closed', startDate: '2026-08-09', endDate: '2026-08-09', affectedDates: ['2026-08-09'], shift: 'day', area: 'cc', code: 'D7' }),
  supportB: model.__debug.normalizeEvent('supportB', { employeeId: '001', employeeName: 'A Staff', eventType: 'overtime', eventTypeLabel: 'Overtime', status: 'operation_closed', startDate: '2026-08-09', endDate: '2026-08-09', affectedDates: ['2026-08-09'], shift: 'day', area: 'cc', code: 'D9' }),
} } }, settings, capacity);
const supportPoint = support.computed.coveragePoints.find((p) => p.group === 'cc' && p.shift === 'day');
assert(supportPoint.actual === 1, 'Post-event dedupe prevents duplicate Overtime staffing from inflating Actual');

const moved = model.__debug.computeDayDocument({ date: '2026-08-09', engine: { roster, loadStats: {}, events: { move: model.__debug.normalizeEvent('move', { employeeId: '001', employeeName: 'A Staff', eventType: 'code_change', eventTypeLabel: 'Code Change', status: 'operation_closed', startDate: '2026-08-09', endDate: '2026-08-09', affectedDates: ['2026-08-09'], shift: 'day', area: 'gc', originalShiftCode: 'D', newShiftCode: 'D15' }) } } }, settings, capacity);
const movedCc = moved.computed.coveragePoints.find((p) => p.group === 'cc' && p.shift === 'day');
const movedGc = moved.computed.coveragePoints.find((p) => p.group === 'gc' && p.shift === 'day');
assert(movedCc.actual === 0 && movedGc.actual === 1, 'Code Change removes one employee from the Plan source area and adds one to the destination area');

assert(model.__debug.DOMAIN_SHARD_COUNTS.requests === 4 && model.__debug.DOMAIN_SHARD_COUNTS.swaps === 2 && model.__debug.DOMAIN_SHARD_COUNTS.bookings === 2 && model.__debug.DOMAIN_SHARD_COUNTS.education === 2, 'Domain shard counts stay bounded');
assert(42 + Object.values(model.__debug.DOMAIN_SHARD_COUNTS).reduce((sum, v) => sum + v, 0) === 52, 'A materialized period reads 52 day/domain docs plus metadata');

async function runDomainCheck() {
  const writes = [];
  const domainDb = {
    collection(name) { return { doc(id) { return { __collection: name, __id: id, async get() { if (name === 'operationsPulsePeriods') return { exists: true, data: () => ({ schemaVersion: 6, status: 'ready' }) }; return { exists: false, data: () => ({}) }; } }; } }; },
    async runTransaction(callback) { return callback({ async get() { return { exists: false, data: () => ({}) }; }, set(ref, data) { writes.push({ ref, data }); } }); },
  };
  const domainModel = pulse.createOperationsPulseReadModel({ functions: fakeFunctions, functionsV1: fakeFunctionsV1, admin: { firestore: { FieldValue: { serverTimestamp: () => ({}) } } }, db: domainDb, normalizeRole: (v) => String(v || '').trim().toLowerCase(), evaluateEmployeeAccess: () => ({ allowed: true }), todayIsoRiyadh: () => '2026-08-09', normalizeCallableInvocation: (d,c) => ({ payload:d||{}, context:c||{} }), planBaseline: null });
  await domainModel.__debug.mutateDomainForItem('requests', 'req-1', null, { id: 'req-1', createdDate: '2026-08-09' });
  assert(writes.length === 1 && writes[0]?.data?.shardCount === 4, 'Request trigger writes one deterministic shard with shardCount 4');
}
runDomainCheck().then(() => {
  if (failures) { console.error(`\nOPERATIONS PULSE READ MODEL BACKEND SMOKE: ${failures} failure(s)`); process.exit(1); }
  console.log('\nOPERATIONS PULSE READ MODEL BACKEND SMOKE: PASS');
}).catch((error) => { console.error('FAIL: Runtime backend smoke threw:', error); process.exit(1); });
