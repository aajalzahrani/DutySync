const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const { resolveAmbulatoryTrack } = require('../functions/shared/domain/dailyClinicalProgress');
const { resolveOrienteeTrainerTarget } = require('../functions/shared/domain/scheduleCodes');
const { resolveTargetContext, findUniqueTrainerMatch } = require('../functions/orienteeMatching');

let pass = 0;
function check(name, fn) { fn(); pass += 1; console.log(`PASS ${String(pass).padStart(2, '0')} ${name}`); }
const hub = fs.readFileSync(path.join(root, 'functions/educatorHub.js'), 'utf8');

const orientee = {
  employeeId: 'A9OLTEST',
  employeeIdNormalized: 'A9OLTEST',
  employeeName: '9OL Test Orientee',
  orienteeCode: '9OL',
  shiftCode: '9OL',
  rosterType: 'ambulatory',
  sourceRosterType: 'ambulatory',
  shift: 'day',
  sourceShift: 'day',
};
const preceptor = {
  employeeId: 'P9TEST',
  employeeIdNormalized: 'P9TEST',
  employeeName: '9P Test Preceptor',
  shiftCode: '9P',
  rosterType: 'ambulatory',
  sourceRosterType: 'ambulatory',
  category: 'ambulatory',
  area: 'ambulatory',
  shift: 'day',
};

check('9OL resolves to PFT Daily Statistics track', () => {
  const track = resolveAmbulatoryTrack('9OL');
  assert.equal(track?.id, 'pft');
  assert.equal(track?.trainerScheduleCode, '9P');
  assert.equal(track?.requiresTrainer, true);
});

check('9OL canonical target is Ambulatory 9P day duty', () => {
  const target = resolveOrienteeTrainerTarget({ orienteeCode: '9OL', sourceRosterType: 'ambulatory', sourceShift: 'day' });
  assert.equal(target.valid, true);
  assert.equal(target.derivedTargetTrainerCode, '9P');
  assert.equal(target.targetArea, 'ambulatory');
  assert.equal(target.targetShift, 'day');
  assert.equal(target.targetDurationHours, 9);
});

check('Daily Stats target context keeps the same 9OL to 9P link', () => {
  const context = resolveTargetContext(orientee, '2026-10-08', 'day', 'ambulatory');
  assert.equal(context.derivedTargetTrainerCode, '9P');
  assert.equal(context.targetArea, 'ambulatory');
  assert.equal(context.targetShift, 'day');
});

check('Unique Ambulatory 9P preceptor is matched for 9OL', () => {
  const match = findUniqueTrainerMatch([preceptor], orientee, 'ambulatory', 'day');
  assert.equal(match?.employeeId, 'P9TEST');
});

check('Daily Statistics entry does not require current preceptor resolution before opening', () => {
  assert.match(hub, /const eligible = matched && !!template && \(area !== 'ambulatory' \|\| !!track\);/);
  assert.doesNotMatch(hub, /const eligible = matched && !!template && \(area !== 'ambulatory' \|\| !!track\) && \(!requiresTrainer/);
});

check('PFT submission still requires the canonical 9P preceptor code', () => {
  assert.match(hub, /getDailyProgressAmbulatoryTrack\(current\.trackId\)\?\.trainerScheduleCode/);
  assert.match(hub, /resolvedTrainerScheduleCode !== expectedTrainerCode/);
  assert.match(hub, /submitContext\.trainerMatchStatus !== 'matched'/);
});

check('manual preceptor assignment remains a supported same-day override', () => {
  const attendance = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'functions', 'traineeAttendance.js'), 'utf8');
  assert.match(attendance, /orienteeManualAssignments/);
  assert.match(hub, /readEffectivePreceptorAuthority\(dateKey\)/);
  assert.match(hub, /uniqueEffectiveRelationship\(authority, trainee\.orienteeId \|\| actor\.employeeId\)/);
  assert.match(hub, /assertEffectivePreceptorAuthority\(transaction, submissionResolution\.effectiveRelationship\)/);
});

console.log(`\nDAILY STATISTICS 9OL -> 9P LINKAGE v1.0.0: ${pass}/${pass} PASS`);
