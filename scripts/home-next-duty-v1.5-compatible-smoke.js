const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const useRosterSource = fs.readFileSync(path.join(ROOT, 'app/useRoster.ts'), 'utf8');
const homeSource = fs.readFileSync(path.join(ROOT, 'app/HomeScreen.tsx'), 'utf8');
const clockSource = fs.readFileSync(path.join(ROOT, 'app/home/homeTodayClock.ts'), 'utf8');

let passed = 0;
function check(name, run) {
  run();
  passed += 1;
  console.log(`PASS: ${name}`);
}

const nextDutySource = useRosterSource.match(/export function getNextDuty[\s\S]*?\r?\n}\r?\n\r?\nexport function getNearestLeaveOrOff/)?.[0] || '';
const homeNextDutySource = clockSource.match(/function resolveHomeNextDuty[\s\S]*?\r?\n}\r?\n\r?\nfunction resolveHomeNearest/)?.[0] || '';

check('shared useRoster still computes its historical nextShift selector', () => {
  assert.match(useRosterSource, /const nextShift = getNextDuty\(timeline, todayShift, now\)/);
});

check('Home consumes roster items while preserving operational todayShift/nextShift for non-hero contracts', () => {
  assert.match(
    homeSource,
    /const\s*\{\s*loading,\s*items:\s*rosterItems,\s*todayShift,\s*nextShift\s*\}\s*=\s*useRoster\(employeeId,\s*\{\s*includePreviousOperationalDay:\s*true\s*\}\)/,
  );
});

check('Home no longer destructures stale nextOff/nextVacation from useRoster', () => {
  assert.doesNotMatch(
    homeSource,
    /const\s*\{[^}]*\bnextOff\b[^}]*\}\s*=\s*useRoster|const\s*\{[^}]*\bnextVacation\b[^}]*\}\s*=\s*useRoster/,
  );
});

check('Home derives a timeline from the already-loaded roster items', () => {
  assert.match(homeSource, /buildEmployeeScheduleTimeline\(rosterItems\)/);
});

check('Home derives its visible clock snapshot from the live Home clock', () => {
  assert.match(homeSource, /resolveHomeTodaySnapshot\(homeTimeline,\s*homeClockNow\)/);
});

check('rendered Next Duty card uses the live Home snapshot', () => {
  assert.match(homeSource, /title="Next Duty"\s+item=\{homeTodaySnapshot\.nextShift\}/);
});

check('rendered Next Duty card does not use the operational useRoster nextShift directly', () => {
  assert.doesNotMatch(homeSource, /title="Next Duty"\s+item=\{nextShift\}/);
});

check('Home nearest Off/Leave uses live Home snapshot values', () => {
  assert.match(homeSource, /chooseNearestOffLeave\(homeTodaySnapshot\.nextVacation,\s*homeTodaySnapshot\.nextOff\)/);
});

check('Home clock snapshot owns nextShift, nextOff and nextVacation', () => {
  assert.match(clockSource, /nextShift:\s*resolveHomeNextDuty\(/);
  assert.match(clockSource, /nextOff:\s*resolveHomeNearest\([^\n]*'OFF'\)/);
  assert.match(clockSource, /nextVacation:\s*resolveHomeNearest\([^\n]*'VACATION'\)/);
});

check('historical shared selector still uses the existing working predicate', () => {
  assert.match(nextDutySource, /directNextShift && isRealWorkShift\(directNextShift\)/);
});

check('historical shared selector remains outside Coverage and Load Stats', () => {
  assert.doesNotMatch(nextDutySource, /coverage|loadStats|LoadStats/i);
});

check('historical shared selector remains outside supervisor and account-deletion flows', () => {
  assert.doesNotMatch(nextDutySource, /supervisorSelectors|OnDutySupervisorsCard|accountDeletion|deleteMyAccount/);
});

check('historical shared selector adds no Firebase reads', () => {
  assert.doesNotMatch(nextDutySource, /getDoc|getDocs|collection\(|query\(|where\(/);
});

check('historical shared selector adds no Firebase writes', () => {
  assert.doesNotMatch(nextDutySource, /setDoc|updateDoc|addDoc|deleteDoc|writeBatch/);
});

check('historical shared selector adds no listeners or timers', () => {
  assert.doesNotMatch(nextDutySource, /onSnapshot|addListener|setInterval|setTimeout/);
});

check('Home-specific Next Duty resolver remains local and read-free', () => {
  assert.match(homeNextDutySource, /isRealWorkShift\(directNext\)/);
  assert.doesNotMatch(homeNextDutySource, /getDoc|getDocs|collection\(|query\(|where\(|onSnapshot|setDoc|updateDoc|addDoc|deleteDoc|writeBatch/);
});

check('Home-specific Next Duty resolver excludes the duty already shown as Today', () => {
  assert.match(homeNextDutySource, /!sameRosterItem\(directNext,\s*todayShift\)/);
  assert.match(homeNextDutySource, /!sameRosterItem\(daily,\s*todayShift\)/);
});

console.log(`PASS: Home Next Duty v1.5 compatible smoke (${passed}/${passed}).`);
