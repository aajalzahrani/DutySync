#!/usr/bin/env node
'use strict';
// In-memory client-code test: transpile the exact TypeScript source, execute its
// exported picker, and ensure a Dashboard-only candidate is never authoritative.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const source = path.join(__dirname, '../app/educationOperations/educationTrainerDomain.ts');
const compile = ts.transpileModule(fs.readFileSync(source, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  reportDiagnostics: true,
});
assert.deepEqual((compile.diagnostics || []).filter(x => x.category === ts.DiagnosticCategory.Error), []);
const norm = value => String(value || '').trim().toLowerCase();
const stub = {
  extractTrainerNumber: () => '',
  formatOrienteeAreaLabel: x => String(x || ''),
  formatOrienteeShiftLabel: x => String(x || ''),
  isOrienteeShiftCode: () => false,
  normalizeOrienteeAreaKey: norm,
  normalizeOrienteeCode: x => String(x || ''),
  normalizeOrienteeShiftKey: norm,
  orienteeMatchesTrainer: (member, trainee) => member.shiftCode === 'D36',
  resolveOrienteeTargetContext: () => ({targetArea: 'cc', targetShift: 'day'}),
  trainerMatchesOrienteeShift: (member, shift) => norm(member.shift) === norm(shift),
};
const dependencies = {
  '../orienteeUtils': stub,
  '../dashboard/educationCalendarContext': { selectEducationOrienteesForCoverageDay: () => [] },
  '../dashboard/coverage/coverageSelectors': { coverageStaffKey: x => x.employeeId || '' },
};
const loaded = { exports: {} };
const code = new Function('require', 'module', 'exports', compile.outputText);
code(dep => {
  assert(Object.hasOwn(dependencies, dep), 'unexpected runtime dependency: '+dep);
  return dependencies[dep];
}, loaded, loaded.exports);
const {selectAvailableEducationTrainersForOrientee: select} = loaded.exports;
assert.equal(typeof select, 'function');
const tile = { date: '2026-11-17', area: 'educator9d', shift: 'night',
  coverageDay: {onDutyStaffDay:[{employeeId:'DASHBOARD_ONLY',employeeName:'Unverified',shiftCode:'D36',shift:'day'}]} };
const row = {authorityVerified: true, orienteeName:'Trainee',orienteeCode:'OC36',trainerName:'Not assigned',
  trainerEmployeeId:'',trainerNumber:'36',sourceArea:'cc',targetArea:'cc',targetShift:'day',attendanceExpected:true};
const verified = [
  {employeeId:'VERIFIED_DAY',employeeName:'Verified Day',shiftCode:'D36',shift:'day',area:'cc'},
  {employeeId:'VERIFIED_NIGHT',employeeName:'Verified Night',shiftCode:'N36',shift:'night',area:'cc'},
];
const labels = xs => xs.map(x=>x.employeeId);
assert.deepEqual(labels(select(row,tile,verified)), ['VERIFIED_DAY']);
assert.deepEqual(labels(select(row,tile,[])), []);
assert.deepEqual(labels(select(row,tile,null)), []);
assert.deepEqual(labels(select({...row,authorityVerified:false},tile,verified)), []);
assert.deepEqual(labels(select({...row,eventCoverageActive:true},tile,verified)), []);
assert.deepEqual(labels(select({...row,selfAttendanceAllowed:true},tile,verified)), []);
assert.deepEqual(labels(select({...row,attendanceExpected:false},tile,verified)), []);
assert.deepEqual(labels(select({...row,targetShift:'night'},tile,verified)), ['VERIFIED_NIGHT']);
console.log('EDUCATION_ASSIGNMENT_VERIFIED_PICKER=8_PASS_NO_NETWORK');
