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

check('Duty context is roster-derived and read-only except bounded preceptor selection', () => {
  const source = read('app/EducatorSpotCheckScreen.tsx');

  // v2 intentionally mirrors the Summative context presentation:
  // date + shift are read-only, and section/category/unit collapse into one
  // canonical Clinical Placement surface. There is no free-text escape hatch.
  assert.match(source, /ReadOnlyContextField label=\"Date\"/);
  assert.match(source, /ReadOnlyContextField label=\"Shift\"/);
  assert.match(source, /ReadOnlyContextField label=\"Clinical Placement\"/);
  assert.match(source, /formatSummativeClinicalPlacement/);

  for (const label of ['Shift', 'Section', 'Category', 'Unit']) {
    assert.doesNotMatch(source, new RegExp(`<Field label=\\"${label}\\"`));
  }
  for (const label of ['Shift', 'Section', 'Category', 'Unit']) {
    assert.doesNotMatch(source, new RegExp(`<ChoiceField label=\\"${label}\\"`));
  }

  assert.match(source, /<PreceptorField/);
  assert.match(source, /dutyContext\?\.preceptorCandidates/);
  assert.doesNotMatch(source, /Field label=\"Preceptor Email\"/);
});

check('read-only v2 context still submits the roster-resolved canonical fields', () => {
  const source = read('app/EducatorSpotCheckScreen.tsx');
  assert.match(source, /shift:\s*shift\.trim\(\)/);
  assert.match(source, /section:\s*section\.trim\(\)/);
  assert.match(source, /category:\s*category\.trim\(\)/);
  assert.match(source, /unit:\s*unit\.trim\(\)/);
  assert.match(source, /dutyContextVersion:\s*1/);
});

check('Preceptor filtering is local over returned candidates', () => {
  const source = read('app/EducatorSpotCheckScreen.tsx');
  assert.match(source, /dutyContext\?\.preceptorCandidates/);
  assert.match(source, /visiblePreceptors/);
  assert.doesNotMatch(source, /onChangeText=.*httpsCallable|onChangeText=.*getDoc/);
});

check('duty source remains four same-day roster documents plus one bounded atomic operational-lock projection', () => {
  const source = read('functions/educatorHub.js');
  assert.match(source, /\['cc', 'gc', 'ambulatory', 'admin'\]/);
  assert.match(source, /db\.collection\('rosterDailyCoverage'\)\.doc\(id\)\.get\(\)/);
  assert.match(source, /db\.collection\('shiftEventOperationalLocks'\)/);
  assert.match(source, /\.where\('date', '==', dateKey\)/);
  assert.match(source, /\.limit\(DUTY_OPERATIONAL_LOCK_LIMIT \+ 1\)/);
});

check('9D authorization reuses the same lock-backed duty snapshot downstream', () => {
  const source = read('functions/educatorHub.js');
  assert.match(source, /return \{ \.\.\.actor, accessReason: decision\.reason, coverageDocs, operationalLocks, weekendEducationEligibility \}/);
  assert.match(source, /if \(Array\.isArray\(actor\.coverageDocs\)\) return actor\.coverageDocs/);
  assert.match(source, /dateKey === actor\.todayDateKey && Array\.isArray\(actor\.operationalLocks\)/);
  assert.match(source, /applyOperationalLocksToDutySnapshot/);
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

check('exact Orientee Directory lookup still avoids fallback search when exact active trainee is found', () => {
  const source = read('functions/educatorHub.js');
  assert.match(source, /if \(exact\.exists\)[\s\S]*rows\.set\(value\.directoryId, value\)/);
  assert.match(source, /if \(!rows\.size\) \{[\s\S]*searchTokens/);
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

