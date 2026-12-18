#!/usr/bin/env node
'use strict';
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.resolve(__dirname, '..');
// Use the actual production shift deadline policy in the isolated VM.
const { canonicalShiftEnd } = require(path.join(ROOT, 'functions/educationTimingPolicy.js'));
const source = fs.readFileSync(path.join(ROOT, 'functions/educatorHub.js'), 'utf8');
const { resolveTargetContext, findUniqueTrainerMatch } = require(path.join(ROOT, 'functions/orienteeMatching.js'));

function sourceFunction(name) {
  const start = source.indexOf(`function ${name}(`);
  assert(start >= 0, `Missing production function ${name}`);
  const end = source.indexOf('\n}', start + 9) + 2;
  assert(end > start, `Cannot safely isolate production function ${name}`);
  return source.slice(start, end);
}
const names = [
  'clean', 'cleanEmail', 'dutyPrimaryIdentity', 'uniqueStrings', 'normalizeIdentityList',
  'rowMatchesIdentities', 'publicDutyStaff', 'preceptorScore', 'buildDutyContextForTrainee',
];
const code = `${names.map(sourceFunction).join('\n\n')}\nmodule.exports = { buildDutyContextForTrainee };`;
const sandbox = { module: { exports: {} }, resolveTargetContext, findUniqueTrainerMatch, canonicalShiftEnd };
vm.runInNewContext(code, sandbox, { filename: 'educatorHub-selected-production-functions.js', timeout: 1000 });
const { buildDutyContextForTrainee } = sandbox.module.exports;
const DATE = '2026-10-08';
const trainee = (code = '9OL', override = {}) => ({
  employeeId: 'ORIENTEE', identities: ['ORIENTEE'], displayName: 'Synthetic Orientee',
  shift: 'Day', shiftCode: code, section: 'Ambulatory', category: 'ambulatory', unit: 'PFT',
  coverageArea: 'ambulatory',
  sourceMember: { employeeId: 'ORIENTEE', orienteeCode: code, shiftCode: code,
    sourceRosterType: 'ambulatory', rosterType: 'ambulatory', sourceShift: 'day', shift: 'day' },
  ...override,
});
const staff = (id, code, { area = 'ambulatory', shift = 'day', high = false } = {}) => ({
  employeeId: id, identities: [id], displayName: `Synthetic ${id}`,
  shift: shift === 'day' ? 'Day' : 'Night', shiftCode: code,
  section: high ? 'Ambulatory' : area === 'ambulatory' ? 'Ambulatory' : 'Critical Care',
  category: area, unit: high ? 'PFT' : '', email: high ? `${id.toLowerCase()}@example.invalid` : '',
  coverageArea: area,
  sourceMember: { employeeId: id, employeeIdNormalized: id, employeeName: `Synthetic ${id}`,
    shiftCode: code, rosterType: area, category: area, sourceShift: shift, shift },
});
const high = Array.from({ length: 41 }, (_, i) => staff(`STAFF-${String(i + 1).padStart(3, '0')}`, 'P1', { high: true }));
const low = Array.from({ length: 61 }, (_, i) => staff(`LOW-${String(i + 1).padStart(3, '0')}`, 'G1', { area: 'cc', shift: 'night' }));
let passed = 0;
function check(label, action) { action(); passed += 1; console.log(`PASS ${String(passed).padStart(2, '0')} ${label}`); }
function resolve({ traineeRow = trainee(), staffRows = [...high, staff('PFT-PRECEPTOR', '9P'), ...low] } = {}) {
  return buildDutyContextForTrainee({ trainees: [traineeRow], staff: staffRows }, ['ORIENTEE'], DATE);
}

check('9OL is canonically mapped to Ambulatory 9P day', () => {
  const result = resolve();
  assert.equal(result.expectedTrainerCode, '9P');
  assert.equal(result.targetArea, 'ambulatory');
  assert.equal(result.targetShift, 'day');
});
check('9P ranked 42/103 is automatically selected from the complete effective roster', () => {
  const result = resolve();
  assert.equal(result.preceptorEmployeeId, 'PFT-PRECEPTOR');
  assert.equal(result.trainerMatchStatus, 'matched');
});
check('outside-limit 9P is present exactly once in the <=40 published candidates', () => {
  const result = resolve();
  assert.equal(result.preceptorCandidates.length, 40);
  assert.equal(result.preceptorCandidates.filter(row => row.employeeId === 'PFT-PRECEPTOR').length, 1);
});
check('outside-limit pin replaces only one lower-priority picker entry', () => {
  const result = resolve();
  assert.equal(result.preceptorCandidates[0].employeeId, 'PFT-PRECEPTOR');
  assert.equal(result.preceptorCandidates[1].employeeId, high[0].employeeId);
  assert.equal(result.preceptorCandidates[39].employeeId, high[38].employeeId);
});
check('9P already inside first 40 retains original candidate ordering', () => {
  const result = resolve({ staffRows: [staff('PFT-PRECEPTOR', '9P', { high: true }), ...high.slice(0, 39)] });
  assert.equal(result.preceptorEmployeeId, 'PFT-PRECEPTOR');
  assert.equal(result.preceptorCandidates.length, 40);
  const ids = result.preceptorCandidates.map(row => row.employeeId);
  assert.equal(ids[0], 'PFT-PRECEPTOR');
  assert.equal(new Set(ids).size, 40);
});
check('two distinct matching 9P employees fail closed', () => {
  const result = resolve({ staffRows: [...high, staff('PFT-PRECEPTOR', '9P'), staff('PFT-OTHER', '9P'), ...low] });
  assert.equal(result.preceptorEmployeeId, '');
  assert.equal(result.trainerMatchStatus, 'unmatched');
});
check('a night 9P never matches 9OL day', () => {
  const result = resolve({ staffRows: [...high, staff('PFT-PRECEPTOR', '9P', { shift: 'night' }), ...low] });
  assert.equal(result.preceptorEmployeeId, '');
});
check('an out-of-area 9P never matches 9OL Ambulatory', () => {
  const result = resolve({ staffRows: [...high, staff('PFT-PRECEPTOR', '9P', { area: 'cc' }), ...low] });
  assert.equal(result.preceptorEmployeeId, '');
});
check('a roster-sourced explicit preceptor beyond rank 40 remains selectable', () => {
  const result = resolve({ traineeRow: trainee('9OL', { preceptorEmployeeId: 'PFT-PRECEPTOR' }) });
  assert.equal(result.preceptorEmployeeId, 'PFT-PRECEPTOR');
  assert.equal(result.preceptorCandidates.length, 40);
});
check('invalid explicit selection is not replaced by an automatic match', () => {
  const result = resolve({ traineeRow: trainee('9OL', { preceptorEmployeeId: 'NONEXISTENT' }) });
  assert.equal(result.preceptorEmployeeId, '');
});
check('9OS remains independent without a fabricated preceptor', () => {
  const result = resolve({ traineeRow: trainee('9OS') });
  assert.equal(result.preceptorEmployeeId, '');
});
console.log(`9OL/9P TOP-40 EFFECTIVE ROSTER REGRESSION: ${passed}/${passed} PASS`);
