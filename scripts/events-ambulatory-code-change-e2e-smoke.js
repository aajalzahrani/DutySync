'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  classifyScheduleCode,
  getAmbulatoryOperationalAssignments,
} = require('../functions/shared/domain/scheduleCodes');
const {
  eventLifecycleSchedule,
  eventTargetIdentity,
  isAssignableOperationalTarget,
} = require('../functions/shiftEventMutation');

const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
let passed = 0;
function check(label, fn) {
  fn();
  passed += 1;
  console.log(`PASS ${String(passed).padStart(2, '0')} ${label}`);
}

const assignments = getAmbulatoryOperationalAssignments();
const expected = ['P1', 'P7', 'P11', 'P15', 'RH1', 'BR1', 'C1'];
const rejected = ['OP1', 'OBR1', 'ORH1', 'OAC1', 'OZ9', '9P', '9DA', '9OL', 'AMB', 'AMBULATORY', 'UNKNOWN'];

check('canonical Ambulatory operational assignment list is exact and centrally derived', () => {
  assert.deepEqual(assignments.map((item) => item.code), expected);
});
check('all canonical Ambulatory Code Change targets are day 9-hour operational assignments', () => {
  assignments.forEach((item) => {
    assert.equal(item.area, 'ambulatory');
    assert.equal(item.shift, 'day');
    assert.equal(item.durationHours, 9);
    assert.equal(classifyScheduleCode(item.code).classification, 'clinic');
  });
});
check('PFT codes preserve pft subtype', () => {
  ['P1', 'P7', 'P11', 'P15'].forEach((code) => assert.equal(classifyScheduleCode(code).category, 'pft'));
});
check('RH1 BR1 C1 preserve PR Bronchoscopy RACD subtype', () => {
  assert.equal(classifyScheduleCode('RH1').category, 'pr');
  assert.equal(classifyScheduleCode('BR1').category, 'bronchoscopy');
  assert.equal(classifyScheduleCode('C1').category, 'racd');
});
check('server target validator accepts canonical Ambulatory targets for Code Change', () => {
  expected.forEach((code) => {
    const target = eventTargetIdentity({ eventType: 'code_change', newShiftCode: code, area: 'ambulatory' });
    assert.equal(isAssignableOperationalTarget(target, 'move'), true, code);
  });
});
check('server target validator rejects canonical Ambulatory targets for support add events', () => {
  expected.forEach((code) => {
    const target = eventTargetIdentity({ eventType: 'overtime', code, area: 'ambulatory' });
    assert.equal(isAssignableOperationalTarget(target, 'add'), false, code);
  });
});
check('server rejects trainee markers 9-prefix markers generic markers and unknowns', () => {
  rejected.forEach((code) => {
    const target = eventTargetIdentity({ eventType: 'code_change', newShiftCode: code, area: 'ambulatory' });
    assert.equal(isAssignableOperationalTarget(target, 'move'), false, code);
  });
});
check('server persistence canonicalizes move/add area from the validated target identity', () => {
  const mutationSource = read('functions/shiftEventMutation.js');
  assert.match(mutationSource, /area: \["move", "add"\]\.includes\(kind\) \? target\.group : cleanText\(event\.area\)\.toLowerCase\(\)/);
  assert.match(mutationSource, /area: \["move", "add"\]\.includes\(kind\) \? target\.group : cleanText\(next\.area\)\.toLowerCase\(\)/);
});
check('Ambulatory Code Change auto-close is scheduled for 16:00 Riyadh', () => {
  const schedule = eventLifecycleSchedule({
    eventType: 'code_change', status: 'approved_schedule_pending_update', startDate: '2026-09-27', endDate: '2026-09-27',
    shift: 'day', area: 'ambulatory', newShiftCode: 'P1',
  });
  assert.equal(schedule.lifecycleDueAt, '2026-09-27T13:00:00.000Z');
  assert.equal(schedule.lifecycleStage, 'auto_close_scheduled');
});
check('standard day Code Change keeps 19:00 Riyadh closure', () => {
  const schedule = eventLifecycleSchedule({
    eventType: 'code_change', status: 'approved_schedule_pending_update', startDate: '2026-09-27', endDate: '2026-09-27',
    shift: 'day', area: 'cc', newShiftCode: 'D2',
  });
  assert.equal(schedule.lifecycleDueAt, '2026-09-27T16:00:00.000Z');
});

const availability = read('app/events/shiftCodeAvailability.ts');
const eventsScreen = read('app/EventsScreen.tsx');
const dashboard = read('app/OperationsDashboardScreen.tsx');
const educator = read('app/educatorHub/EducationTrainerWorkspace.tsx');
const coverage = read('app/dashboard/coverage/coverageSelectors.ts');
const pulse = read('functions/operationsPulseReadModel.js');
const official = read('app/officialScheduleExport.ts');
const calendar = read('app/useRosterCalendar.ts');
const rules = read('firestore.rules');

check('client availability derives Ambulatory targets from canonical helper', () => {
  assert.match(availability, /getAmbulatoryOperationalAssignments\(\)/);
  assert.match(availability, /includeAmbulatoryCodeChange === true && shift === 'day'/);
});
check('Events form enables Ambulatory targets only for Code Change', () => {
  assert.match(eventsScreen, /includeAmbulatoryCodeChange: eventType === 'code_change'/);
  assert.match(eventsScreen, /'cctt_bronch', 'ambulatory'/);
});
check('Dashboard Quick Code Change enables the same Ambulatory target source', () => {
  assert.match(dashboard, /includeAmbulatoryCodeChange: true/);
});
check('Educator dashboard Quick Code Change enables the same Ambulatory target source', () => {
  assert.match(educator, /includeAmbulatoryCodeChange: true/);
});
check('coverage projection preserves canonical clinic category instead of flattening to ambulatory', () => {
  assert.match(coverage, /classified\.classification === 'clinic' && classified\.category/);
  assert.match(coverage, /racdCoverageDelta/);
});
check('Operations Pulse preserves canonical clinic category and RACD delta', () => {
  assert.match(pulse, /classifiedTarget\.classification === "clinic" && classifiedTarget\.category/);
  assert.match(pulse, /racdCoverageDelta/);
});
check('Official Schedule projection preserves canonical clinic category', () => {
  assert.match(official, /classifiedTarget\.classification === 'clinic' && classifiedTarget\.category/);
  assert.match(official, /'racd'/);
});
check('Roster Calendar derives timing from canonical schedule contract', () => {
  assert.match(calendar, /scheduleTimingForCode/);
  assert.match(calendar, /classified\.durationHours === 9 \? '16:00'/);
});
check('shiftEvents global operational read preserves self-read and denies direct writes', () => {
  // Keep the historical preimage pinned while checking the currently published
  // B138 rules separately. The old approved-delta receipt is not a B138 pin.
  const crypto = require('node:crypto');
  const {execFileSync} = require('node:child_process');
  const sha = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
  const delta = require('./b137-approved18/EXACT-APPROVED-DELTA.json')['firestore.rules'];
  const reviewed = execFileSync('git', ['show', 'b42990349e256642cf1ea98e9ccd55120fe169f7:firestore.rules']);
  assert.equal(sha(reviewed), delta.historicalSHA256);
  for (const edit of delta.edits) {
    const before = Buffer.from(edit.before, 'utf8');
    assert.deepEqual(reviewed.subarray(edit.offset, edit.offset + before.length), before);
  }
  assert.match(reviewed.toString('utf8'), /allow read: if rehearsalOperationalReader\(\)/);
  const activeB138 = execFileSync('git', ['show', '1bb6a31c032ff1059ffb10d485c4708a1ca31f67:firestore.rules']);
  assert.deepEqual(Buffer.from(rules.replace(/\r\n/g, '\n')), activeB138,
    'current rules must match active B138 semantically; this test does not authorize a rules change');
  const shiftEventMarker = '    match /shiftEvents/{eventId} {';
  assert.equal(rules.split(shiftEventMarker).length, 2, 'There must be exactly one shiftEvents event match');
  const match = rules.match(/^    match \/shiftEvents\/\{eventId\} \{\r?\n([\s\S]*?)^    \}/m);
  assert.ok(match, 'Expected an explicit top-level shiftEvents rules block');
  const eventRules = match[1];
  assert.match(eventRules,
    /allow read: if \(rehearsalAccess\(\)\s*&& currentAccessPrincipal\(\)\.data\.role in \['owner', 'operation', 'line_manager', 'supervisor'\]\)\s*\|\| rehearsalManagedOrSelf\(resource\.data\.get\('employeeIdNormalized', resource\.data\.get\('employeeId', ''\)\)\);/);
  assert.match(eventRules, /^\s*allow write: if false;\s*$/m);
  assert.equal((eventRules.match(/^\s*allow\s+/gm) || []).length, 2,
    'No other permissions can be introduced inside shiftEvents');
  assert.doesNotMatch(eventRules, /rehearsalOperationalReader\(\)/,
    'Old operational reader is not the approved global-read authority');
  assert.ok(/match \/\{document=\*\*\} \{\r?\n\s*allow read, write: if false;/.test(rules),
    'The fallback must deny unknown collections');
  assert.doesNotMatch(rules, /match \/\{collectionId\}\//,
    'No generic collection match may expose shiftEvents');
});
check('published B138 composite indexes preserve the Ambulatory query surface', () => {
  const {execFileSync} = require('node:child_process');
  const {indexKey} = require('./firebase-production-release-gate');
  const current = Buffer.from(read('firestore.indexes.json').replace(/\r\n/g, '\n'));
  const active = execFileSync('git', ['show', '1bb6a31c032ff1059ffb10d485c4708a1ca31f67:firestore.indexes.json']);
  assert.deepEqual(current, active, 'index definitions must match the active B138 source');
  const indexes = JSON.parse(current.toString('utf8')).indexes;
  const keys = indexes.map(indexKey);
  assert.equal(new Set(keys).size, keys.length, 'composite indexes must be unique');
  assert.ok(indexes.some((entry) => entry.collectionGroup === 'shiftEvents'
    && entry.fields.some((field) => field.fieldPath === 'endDate')),
  'shiftEvents endDate query must retain its composite index');
});

console.log(`AMBULATORY CODE CHANGE END-TO-END SMOKE: ${passed} PASS, 0 FAIL`);
