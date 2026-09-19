const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const ROOT = path.resolve(__dirname, '..');
const originalLoad = Module._load;

Module._load = function loadWithReactNativeStubs(request: string) {
  if (request === 'react') {
    return { useEffect() {}, useMemo: (factory: () => unknown) => factory(), useState: (value: unknown) => [value, () => {}] };
  }
  if (request === '@react-native-async-storage/async-storage') return { default: {}, __esModule: true };
  if (request === 'firebase/firestore') return {};
  if (request === './firebaseConfig') return { db: {} };
  if (request === './demoData') return { getDemoRosterItems: () => [], isDemoUser: () => false };
  if (request === './bookingScheduleImpact') return { normalizeBookingLeaveImpacts: () => [] };
  if (request === './currentRosterUploads') {
    return {
      buildRosterDocIdsForEmployee: () => [],
      buildRosterUploadScope: () => '',
      loadCurrentRosterUploads: async () => ({}),
    };
  }
  return originalLoad.apply(this, arguments as any);
};

let roster: any;
try {
  roster = require(path.join(ROOT, 'app/useRoster.ts'));
} finally {
  Module._load = originalLoad;
}

const { classifyShift, getNearestLeaveOrOff, getNextDuty, getShiftTime, getTodayDuty } = roster;
const { getOperationalShiftSlots } = require(path.join(ROOT, 'app/shiftTiming.ts'));
let passed = 0;

function test(name: string, run: () => void) {
  run();
  passed += 1;
  console.log(`PASS ${name}`);
}

function row(date: string, code: string, options: Record<string, unknown> = {}) {
  return {
    id: `${date}_${code}_${String(options.idSuffix || '')}`,
    rosterType: 'admin',
    employeeId: 'fixture',
    date,
    shiftCode: code,
    shiftType: classifyShift(code),
    shiftLabel: code,
    ...options,
  };
}

function at(hour: number) {
  return new Date(2026, 6, 16, hour, 0, 0, 0);
}

function selectNext(timeline: any[], now: Date) {
  return getNextDuty(timeline, getTodayDuty(timeline, now), now);
}

test('before 19:00 returns the valid next operational working slot', () => {
  const next = selectNext([row('2026-07-16', 'D1'), row('2026-07-16', 'N1')], at(12));
  assert.equal(next?.shiftCode, 'N1');
});

test('after 19:00 tomorrow OFF is not returned', () => {
  const next = selectNext([row('2026-07-16', 'N1'), row('2026-07-17', 'OFF'), row('2026-07-18', 'D1')], at(20));
  assert.equal(next?.date, '2026-07-18');
  assert.equal(next?.shiftCode, 'D1');
});

test('tomorrow OFF followed by Admin Day returns Admin Day', () => {
  const next = selectNext([row('2026-07-16', 'N1'), row('2026-07-17', 'OFF'), row('2026-07-18', '9')], at(20));
  assert.equal(next?.shiftType, 'ADMIN_DAY');
});

test('multiple consecutive OFF days are skipped', () => {
  const next = selectNext([
    row('2026-07-16', 'N1'),
    row('2026-07-17', 'OFF'),
    row('2026-07-18', 'OFF'),
    row('2026-07-19', 'D2'),
  ], at(20));
  assert.equal(next?.date, '2026-07-19');
});

test('OFF then leave then working duty returns the working duty', () => {
  const next = selectNext([
    row('2026-07-16', 'N1'),
    row('2026-07-17', 'OFF'),
    row('2026-07-18', 'V'),
    row('2026-07-19', 'D3'),
  ], at(20));
  assert.equal(next?.shiftCode, 'D3');
});

test('leave alone is not returned as Next Duty', () => {
  assert.equal(selectNext([row('2026-07-16', 'N1'), row('2026-07-17', 'V')], at(20)), null);
});

test('absence is not returned as Next Duty', () => {
  const absence = row('2026-07-17', 'ABSENCE', { shiftType: 'VACATION', shiftLabel: 'Absence' });
  assert.equal(selectNext([row('2026-07-16', 'N1'), absence], at(20)), null);
});

test('9 Admin Day remains a working duty', () => {
  const adminDay = row('2026-07-17', '9');
  assert.equal(adminDay.shiftType, 'ADMIN_DAY');
  assert.equal(selectNext([row('2026-07-16', 'N1'), adminDay], at(20))?.shiftCode, '9');
});

test('supervisor working shift remains eligible', () => {
  assert.equal(selectNext([row('2026-07-16', 'N1'), row('2026-07-17', 'DS')], at(20))?.shiftCode, 'DS');
});

test('day shift remains eligible', () => {
  assert.equal(selectNext([row('2026-07-16', 'N1'), row('2026-07-17', 'D4')], at(20))?.shiftCode, 'D4');
});

test('night shift remains eligible', () => {
  assert.equal(selectNext([row('2026-07-16', 'D1'), row('2026-07-16', 'N4')], at(12))?.shiftCode, 'N4');
});

test('no future working duty preserves the null empty result', () => {
  assert.equal(selectNext([row('2026-07-16', 'N1'), row('2026-07-17', 'OFF')], at(20)), null);
});

test('Nearest Off/Leave still returns the first OFF', () => {
  const timeline = [row('2026-07-16', 'N1'), row('2026-07-17', 'OFF'), row('2026-07-18', 'OFF')];
  assert.equal(getNearestLeaveOrOff(timeline, 'OFF', at(20))?.date, '2026-07-17');
});

test('Next Duty and Nearest Off/Leave do not return the same OFF record', () => {
  const timeline = [row('2026-07-16', 'N1'), row('2026-07-17', 'OFF'), row('2026-07-18', 'D5')];
  const next = selectNext(timeline, at(20));
  const nearestOff = getNearestLeaveOrOff(timeline, 'OFF', at(20));
  assert.equal(next?.shiftCode, 'D5');
  assert.equal(nearestOff?.shiftCode, 'OFF');
  assert.notEqual(next?.id, nearestOff?.id);
});

test('19:00 operational boundary remains unchanged', () => {
  assert.deepEqual(getOperationalShiftSlots(new Date(2026, 6, 16, 18, 59, 59)).next, { date: '2026-07-16', shift: 'NIGHT' });
  assert.deepEqual(getOperationalShiftSlots(new Date(2026, 6, 16, 19, 0, 0)).next, { date: '2026-07-17', shift: 'DAY' });
});

test('canonical schedule classifications remain unchanged', () => {
  assert.equal(classifyShift('OFF'), 'OFF');
  assert.equal(classifyShift('V'), 'VACATION');
  assert.equal(classifyShift('9'), 'ADMIN_DAY');
  assert.equal(classifyShift('DS'), 'SUPERVISOR_DAY');
  assert.equal(classifyShift('NS'), 'SUPERVISOR_NIGHT');
});

test('CC Day orientee is a working Day shift, not OFF', () => {
  assert.equal(classifyShift('O31', 'cc', { sourceShift: 'day' }), 'DAY_SHIFT');
  assert.deepEqual(
    getShiftTime('O31', 'cc', { sourceShift: 'day' }),
    { startTime: '07:00', endTime: '19:00' },
  );
});

test('GC Night orientee is a working Night shift, not OFF', () => {
  assert.equal(classifyShift('O12', 'gc', { sourceShift: 'night' }), 'NIGHT_SHIFT');
  assert.deepEqual(
    getShiftTime('O12', 'gc', { sourceShift: 'night' }),
    { startTime: '19:00', endTime: '07:00' },
  );
});

test('Ambulatory explicit night orientee is a working Night shift', () => {
  assert.equal(classifyShift('ONC31', 'ambulatory'), 'NIGHT_SHIFT');
});

test('unresolved orientee remains visible as training, never Rest day', () => {
  assert.equal(classifyShift('O31', 'cc'), 'OTHER');
  assert.notEqual(classifyShift('O31', 'cc'), 'OFF');
});

const useRosterSource = fs.readFileSync(path.join(ROOT, 'app/useRoster.ts'), 'utf8');
const homeSource = fs.readFileSync(path.join(ROOT, 'app/HomeScreen.tsx'), 'utf8');
const homeClockSource = fs.readFileSync(path.join(ROOT, 'app/home/homeTodayClock.ts'), 'utf8');
const nextDutySource = useRosterSource.match(/export function getNextDuty[\s\S]*?\r?\n}\r?\n\r?\nexport function getNearestLeaveOrOff/)?.[0] || '';

test('smoke exercises the live snapshot used by the rendered Home card', () => {
  assert.match(useRosterSource, /const nextShift = getNextDuty\(timeline, todayShift, now\)/);
  assert.match(
    homeSource,
    /const\s*\{\s*loading,\s*items:\s*rosterItems,\s*todayShift,\s*nextShift\s*\}\s*=\s*useRoster\(employeeId,\s*\{\s*includePreviousOperationalDay:\s*true\s*\}\)/,
  );
  assert.doesNotMatch(
    homeSource,
    /const\s*\{[^}]*\bnextOff\b[^}]*\}\s*=\s*useRoster|const\s*\{[^}]*\bnextVacation\b[^}]*\}\s*=\s*useRoster/,
  );
  assert.match(homeSource, /buildEmployeeScheduleTimeline\(rosterItems\)/);
  assert.match(homeSource, /resolveHomeTodaySnapshot\(homeTimeline,\s*homeClockNow\)/);
  assert.match(homeSource, /title="Next Duty"\s+item=\{homeTodaySnapshot\.nextShift\}/);
  assert.doesNotMatch(homeSource, /title="Next Duty"\s+item=\{nextShift\}/);
  assert.match(homeSource, /chooseNearestOffLeave\(homeTodaySnapshot\.nextVacation,\s*homeTodaySnapshot\.nextOff\)/);
  assert.match(homeClockSource, /nextShift:\s*resolveHomeNextDuty\(/);
  assert.match(homeClockSource, /nextOff:\s*resolveHomeNearest\([^\n]*'OFF'\)/);
  assert.match(homeClockSource, /nextVacation:\s*resolveHomeNearest\([^\n]*'VACATION'\)/);
});

test('direct result uses the existing working predicate', () => {
  assert.match(nextDutySource, /directNextShift && isRealWorkShift\(directNextShift\)/);
});

test('Coverage and Load Stats are outside the selector correction', () => {
  assert.doesNotMatch(nextDutySource, /coverage|loadStats|LoadStats/i);
});

test('supervisor card and account deletion are outside the selector correction', () => {
  assert.doesNotMatch(nextDutySource, /supervisorSelectors|OnDutySupervisorsCard|accountDeletion|deleteMyAccount/);
});

test('Next Duty selector adds no Firebase reads', () => {
  assert.doesNotMatch(nextDutySource, /getDoc|getDocs|collection\(|query\(|where\(/);
});

test('Next Duty selector adds no Firebase writes', () => {
  assert.doesNotMatch(nextDutySource, /setDoc|updateDoc|addDoc|deleteDoc|writeBatch/);
});

test('Next Duty selector adds no listeners', () => {
  assert.doesNotMatch(nextDutySource, /onSnapshot|addListener|setInterval|setTimeout/);
});

console.log(`Home Next Duty smoke: ${passed}/${passed} passed`);
