'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const backend = require(path.join(root, 'functions', 'educatorHub'));
let passed = 0;
function check(name, fn) { fn(); passed += 1; console.log(`PASS ${name}`); }
function read(rel) { return fs.readFileSync(path.join(root, rel), 'utf8'); }

check('current production callable factory remains exported', () => {
  assert.equal(typeof backend.createEducatorHubCallable, 'function');
  assert.equal(typeof backend.createEducatorHubHandler, 'function');
});

check('8994 Home gate uses canonical employee identity with zero Firebase reads', () => {
  const source = read('app/educatorHub/EducatorHubHomeCard.tsx');
  assert.match(source, /canonicalEmployeeId/);
  assert.match(source, /employeeId === '8994'/);
  assert.doesNotMatch(source, /getDoc|getDocs|collection\(|query\(|onSnapshot|httpsCallable/);
});

check('Hub is roster-first and keeps bounded manual search', () => {
  const source = read('app/EducatorHubScreen.tsx');
  assert.match(source, /On Duty Today/);
  assert.match(source, /loadEducatorHubHome/);
  assert.match(source, /searchEducatorHubOrientees/);
  assert.match(source, /resolveOnDutyTrainee/);
});

check('Duty context has no free-text Shift Section Category Unit or Preceptor Email', () => {
  const source = read('app/EducatorSpotCheckScreen.tsx');
  for (const label of ['Shift', 'Section', 'Category', 'Unit']) {
    assert.match(source, new RegExp(`ChoiceField label=\\"${label}\\"`));
    assert.doesNotMatch(source, new RegExp(`<Field label=\\"${label}\\"`));
  }
  assert.match(source, /<PreceptorField/);
  assert.doesNotMatch(source, /Field label=\"Preceptor Email\"/);
  assert.match(source, /ReadOnlyContextField label=\"Date\"/);
});

check('Preceptor filtering is local over returned candidates', () => {
  const source = read('app/EducatorSpotCheckScreen.tsx');
  assert.match(source, /dutyContext\?\.preceptorCandidates/);
  assert.match(source, /visiblePreceptors/);
  assert.doesNotMatch(source, /onChangeText=.*httpsCallable|onChangeText=.*getDoc/);
});

check('coverage source remains exactly four same-day direct documents', () => {
  const source = read('functions/educatorHub.js');
  assert.match(source, /\['cc', 'gc', 'ambulatory', 'admin'\]/);
  assert.match(source, /db\.collection\('rosterDailyCoverage'\)\.doc\(id\)\.get\(\)/);
});

check('9D authorization coverage is reused by downstream actions', () => {
  const source = read('functions/educatorHub.js');
  assert.match(source, /return \{ \.\.\.actor, accessReason: decision\.reason, coverageDocs \}/);
  assert.match(source, /if \(Array\.isArray\(actor\.coverageDocs\)\) return actor\.coverageDocs/);
});

check('On Duty Today reads only authoritative orienteeStaff arrays', () => {
  const source = read('functions/educatorHub.js');
  assert.match(source, /coverageArray\(coverage, \['orienteeStaff'\]\)/);
  assert.doesNotMatch(source, /coverageDutyMembers|looksLikeDutyMember/);
});

check('preceptor pool reads named same-day staff arrays only', () => {
  const source = read('functions/educatorHub.js');
  for (const key of ['onDutyStaffDay', 'onDutyStaffNight', 'coverageStaff']) assert.match(source, new RegExp(key));
  assert.doesNotMatch(source, /function visit\(|depth > 4/);
});

check('Hub home has no Orientee Directory N+1 hydration', () => {
  const source = read('functions/educatorHub.js');
  const start = source.indexOf('async function handleHome(actor)');
  const end = source.indexOf('async function handleDutyContext', start);
  assert(start >= 0 && end > start);
  const block = source.slice(start, end);
  assert.match(block, /buildOnDutyTraineeOptions/);
  assert.doesNotMatch(block, /orienteeDirectory|where\(/);
});

check('exact Orientee Directory lookup returns before fallback query', () => {
  const source = read('functions/educatorHub.js');
  assert.match(source, /if \(value\.orienteeActive\) return \{ items: \[value\] \}/);
});

check('authoritative orienteeStaff produces one on-duty trainee with same-day staff preceptors', () => {
  const snapshot = backend.buildDutyRosterSnapshot([{
    id: '2026-08-31_ambulatory',
    orienteeStaff: [{ employeeId: 'OR-C1', employeeName: 'C1 Orientee', orienteeCode: 'OAC1', sourceRosterType: 'ambulatory', sourceShift: 'day', date: '2026-08-31' }],
    onDutyStaffDay: [{ employeeId: 'TR-C1', employeeName: 'C1 Trainer', shiftCode: 'C1', rosterType: 'ambulatory', area: 'racd', email: 'trainer@example.org' }],
  }]);
  const options = backend.buildOnDutyTraineeOptions(snapshot, '2026-08-31');
  assert.equal(options.length, 1);
  assert.equal(options[0].rosterIdentity, 'OR-C1');
  assert.equal(options[0].dutyContext.matched, true);
  assert.equal(options[0].dutyContext.shift, 'Day');
  assert.equal(options[0].dutyContext.section, 'Ambulatory');
  assert.equal(options[0].dutyContext.preceptorCandidates.length, 1);
  assert.equal(options[0].dutyContext.preceptorCandidates[0].employeeId, 'TR-C1');
  assert.equal(options[0].dutyContext.preceptorCandidates[0].unit, 'racd');
});

check('plain current O-code is not guessed as Day or Night', () => {
  const snapshot = backend.buildDutyRosterSnapshot([{
    id: '2026-08-31_cc',
    orienteeStaff: [{ employeeId: 'A100', employeeName: 'Trainee', orienteeCode: 'O31', targetShift: 'current', targetArea: 'cc' }],
  }]);
  const option = backend.buildOnDutyTraineeOptions(snapshot, '2026-08-31')[0];
  assert.equal(option.dutyContext.shift, '');
  assert.deepEqual(option.dutyContext.shiftOptions, []);
});

check('explicit sourceShift wins without inferring from unrelated data', () => {
  const snapshot = backend.buildDutyRosterSnapshot([{
    id: '2026-08-31_gc',
    orienteeStaff: [{ employeeId: 'A200', employeeName: 'Night Trainee', orienteeCode: 'O12', sourceShift: 'night', targetArea: 'gc' }],
  }]);
  const option = backend.buildOnDutyTraineeOptions(snapshot, '2026-08-31')[0];
  assert.equal(option.dutyContext.shift, 'Night');
  assert.equal(option.dutyContext.section, 'General Care');
});

check('nested arbitrary trainee arrays are intentionally ignored', () => {
  const snapshot = backend.buildDutyRosterSnapshot([{
    id: '2026-08-31_gc',
    assignmentGroups: { nightTrainees: [{ employeeId: 'BAD100', employeeName: 'Do Not Scan' }] },
  }]);
  assert.equal(backend.buildOnDutyTraineeOptions(snapshot, '2026-08-31').length, 0);
});

check('explicit preceptor auto-selects only when that employee is actually on duty', () => {
  const yes = backend.buildDutyRosterSnapshot([{
    id: '2026-08-31_cc',
    orienteeStaff: [{ employeeId: 'A300', employeeName: 'Trainee', sourceShift: 'day', targetArea: 'cc', trainerEmployeeId: '5001' }],
    onDutyStaffDay: [{ employeeId: '5001', employeeName: 'Trainer', shiftCode: 'D5' }],
  }]);
  assert.equal(backend.buildOnDutyTraineeOptions(yes, '2026-08-31')[0].dutyContext.preceptorEmployeeId, '5001');
  const no = backend.buildDutyRosterSnapshot([{
    id: '2026-08-31_cc',
    orienteeStaff: [{ employeeId: 'A300', employeeName: 'Trainee', sourceShift: 'day', targetArea: 'cc', trainerEmployeeId: '5001' }],
  }]);
  assert.equal(backend.buildOnDutyTraineeOptions(no, '2026-08-31')[0].dutyContext.preceptorEmployeeId, '');
});

check('submit is same-day roster-controlled and server-resolves preceptor identity', () => {
  const source = read('functions/educatorHub.js');
  assert.match(source, /Spot Check date must be today in Riyadh/);
  assert.match(source, /resolveControlledDutyChoice/);
  assert.match(source, /strictDutyContext/);
  assert.match(source, /Preceptor must be selected from today's on-duty staff/);
  assert.match(source, /preceptorName: preceptor\?\.displayName/);
});


check('new Spot Check client opts into strict duty-context validation', () => {
  const types = read('app/educatorHub/educatorHubTypes.ts');
  const screen = read('app/EducatorSpotCheckScreen.tsx');
  assert.match(types, /dutyContextVersion:\s*1/);
  assert.match(screen, /dutyContextVersion:\s*1/);
});

check('strict duty-context payload rejects values outside same-day roster options', () => {
  assert.throws(
    () => backend.resolveControlledDutyChoice({
      value: 'Free Text Shift',
      options: ['Day', 'Night'],
      preferred: 'Day',
      strict: true,
      fieldLabel: 'Shift',
      HttpsError: class FakeHttpsError extends Error { constructor(code, message) { super(message); this.code = code; } },
    }),
    /Shift must match today's roster options/,
  );
});

check('legacy published client remains callable-compatible while preferring roster truth', () => {
  class FakeHttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
  assert.equal(backend.resolveControlledDutyChoice({
    value: 'Legacy Free Text',
    options: [],
    preferred: '',
    strict: false,
    fieldLabel: 'Shift',
    HttpsError: FakeHttpsError,
  }), 'Legacy Free Text');
  assert.equal(backend.resolveControlledDutyChoice({
    value: 'Legacy Free Text',
    options: ['Day'],
    preferred: 'Day',
    strict: false,
    fieldLabel: 'Shift',
    HttpsError: FakeHttpsError,
  }), 'Day');
});

check('no listener polling or autosave is introduced', () => {
  const source = [read('app/EducatorHubScreen.tsx'), read('app/EducatorSpotCheckScreen.tsx'), read('app/educatorHub/educatorHubService.ts'), read('functions/educatorHub.js')].join('\n');
  assert.doesNotMatch(source, /onSnapshot|setInterval\(|watchQuery|subscribe\(/);
});

console.log(`EDUCATOR HUB SMART DUTY CONTEXT SMOKE: ${passed} checks passed`);
