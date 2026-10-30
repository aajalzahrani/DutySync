import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  buildDashboardContext,
  buildDashboardTimeContext,
  createDashboardLoadToken,
  getMillisecondsUntilNextRiyadhMidnight,
  isCurrentDashboardLoadToken,
} from '../app/dashboard/dashboardContext';
import { createClinicMidnightScheduler } from '../app/dashboard/clinicMidnightRollover';

let passed = 0;

function test(name: string, run: () => void) {
  run();
  passed += 1;
  console.log(`PASS ${name}`);
}

function atRiyadh(localIso: string) {
  return new Date(`${localIso}+03:00`);
}

const boundaryCases = [
  ['05:59', '2026-07-14T05:59:00', '2026-07-14', '2026-07-13', 'night', '2026-07-14', 'day'],
  ['06:00', '2026-07-14T06:00:00', '2026-07-14', '2026-07-13', 'night', '2026-07-14', 'day'],
  ['06:59:59', '2026-07-14T06:59:59', '2026-07-14', '2026-07-13', 'night', '2026-07-14', 'day'],
  ['07:00', '2026-07-14T07:00:00', '2026-07-14', '2026-07-14', 'day', '2026-07-14', 'night'],
  ['18:59:59', '2026-07-14T18:59:59', '2026-07-14', '2026-07-14', 'day', '2026-07-14', 'night'],
  ['19:00', '2026-07-14T19:00:00', '2026-07-14', '2026-07-14', 'night', '2026-07-15', 'day'],
  ['23:59:59', '2026-07-14T23:59:59', '2026-07-14', '2026-07-14', 'night', '2026-07-15', 'day'],
  ['midnight', '2026-07-15T00:00:00', '2026-07-15', '2026-07-14', 'night', '2026-07-15', 'day'],
] as const;

boundaryCases.forEach(([label, localIso, calendarDate, serviceDate, shift, nextDate, nextShift]) => {
  test(`Riyadh operational boundary ${label}`, () => {
    const context = buildDashboardTimeContext(atRiyadh(localIso));
    assert.equal(context.riyadhCalendarDateKey, calendarDate);
    assert.equal(context.operationalServiceDateKey, serviceDate);
    assert.equal(context.operationalShift, shift);
    assert.deepEqual(context.currentSlot, { dateKey: serviceDate, shift });
    assert.deepEqual(context.nextSlot, { dateKey: nextDate, shift: nextShift });
  });
});

test('selected card and Load Stats context stay independent', () => {
  const context = buildDashboardContext({
    now: atRiyadh('2026-07-14T10:00:00'),
    selectedDateKey: '2026-07-16',
    selectedShift: 'night',
    userRole: 'operation',
  });
  assert.deepEqual(context.currentSlot, { dateKey: '2026-07-14', shift: 'day' });
  assert.equal(context.selectedDateKey, '2026-07-16');
  assert.equal(context.selectedShift, 'night');
  assert.equal(context.loadStatsDateKey, '2026-07-16');
  assert.equal(context.loadStatsShift, 'night');
});

test('all time fields derive from the supplied instant', () => {
  const supplied = atRiyadh('2026-07-14T06:59:59');
  const context = buildDashboardContext({ now: supplied, userRole: 'owner' });
  assert.equal(context.capturedAtIso, supplied.toISOString());
  assert.equal(context.educationCalendarDateKey, '2026-07-14');
  assert.equal(context.operationalServiceDateKey, '2026-07-13');
});

test('pure context builder does not sample another clock', () => {
  const source = fs.readFileSync(new URL('../app/dashboard/dashboardContext.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /new Date\s*\(/);
  assert.doesNotMatch(source, /Date\.now\s*\(/);
});

test('context and nested slots are frozen', () => {
  const context = buildDashboardContext({ now: atRiyadh('2026-07-14T10:00:00') });
  assert.equal(Object.isFrozen(context), true);
  assert.equal(Object.isFrozen(context.currentSlot), true);
  assert.equal(Object.isFrozen(context.nextSlot), true);
});

const clinicCases = [
  ['Thursday before midnight', '2026-07-16T23:59:59', '2026-07-16', '2026-07-19'],
  ['Friday midnight', '2026-07-17T00:00:00', '2026-07-19', '2026-07-20'],
  ['Saturday', '2026-07-18T12:00:00', '2026-07-19', '2026-07-20'],
  ['Sunday', '2026-07-19T12:00:00', '2026-07-19', '2026-07-20'],
  ['weekday before 07:00', '2026-07-20T06:00:00', '2026-07-20', '2026-07-21'],
] as const;

clinicCases.forEach(([label, localIso, clinicDate, nextClinicDate]) => {
  test(`clinic calendar ${label}`, () => {
    const context = buildDashboardTimeContext(atRiyadh(localIso));
    assert.equal(context.clinicCalendarDateKey, clinicDate);
    assert.equal(context.nextClinicCalendarDateKey, nextClinicDate);
  });
});

test('clinic date does not use the prior Night service date before 07:00', () => {
  const context = buildDashboardTimeContext(atRiyadh('2026-07-20T06:00:00'));
  assert.equal(context.operationalServiceDateKey, '2026-07-19');
  assert.equal(context.clinicCalendarDateKey, '2026-07-20');
});

test('midnight delay is Riyadh-based and independent of device timezone', () => {
  const previousTimezone = process.env.TZ;
  process.env.TZ = 'America/Los_Angeles';
  try {
    assert.equal(
      getMillisecondsUntilNextRiyadhMidnight(new Date('2026-07-16T20:59:59.000Z')),
      1_000,
    );
    assert.equal(
      getMillisecondsUntilNextRiyadhMidnight(new Date('2026-07-16T12:00:00.000Z')),
      32_400_000,
    );
  } finally {
    if (previousTimezone === undefined) delete process.env.TZ;
    else process.env.TZ = previousTimezone;
  }
});

test('Thursday 23:59:59 to Friday midnight rolls clinic date to Sunday', () => {
  const before = buildDashboardTimeContext(atRiyadh('2026-07-16T23:59:59'));
  const after = buildDashboardTimeContext(atRiyadh('2026-07-17T00:00:00'));
  assert.equal(before.clinicCalendarDateKey, '2026-07-16');
  assert.equal(after.clinicCalendarDateKey, '2026-07-19');
});

test('Friday to Saturday keeps Sunday clinic date', () => {
  const friday = buildDashboardTimeContext(atRiyadh('2026-07-17T23:59:59'));
  const saturday = buildDashboardTimeContext(atRiyadh('2026-07-18T00:00:00'));
  assert.equal(friday.clinicCalendarDateKey, '2026-07-19');
  assert.equal(saturday.clinicCalendarDateKey, '2026-07-19');
});

test('Saturday to Sunday keeps Sunday clinic date', () => {
  const saturday = buildDashboardTimeContext(atRiyadh('2026-07-18T23:59:59'));
  const sunday = buildDashboardTimeContext(atRiyadh('2026-07-19T00:00:00'));
  assert.equal(saturday.clinicCalendarDateKey, '2026-07-19');
  assert.equal(sunday.clinicCalendarDateKey, '2026-07-19');
});

test('normal weekday midnight resolves the new weekday clinic date', () => {
  const monday = buildDashboardTimeContext(atRiyadh('2026-07-20T23:59:59'));
  const tuesday = buildDashboardTimeContext(atRiyadh('2026-07-21T00:00:00'));
  assert.equal(monday.clinicCalendarDateKey, '2026-07-20');
  assert.equal(tuesday.clinicCalendarDateKey, '2026-07-21');
  assert.equal(tuesday.operationalServiceDateKey, '2026-07-20');
  assert.equal(tuesday.operationalShift, 'night');
});

test('one-shot scheduler keeps one timer, reschedules, and clears cleanup', () => {
  let nextHandle = 0;
  let now = atRiyadh('2026-07-16T23:59:59');
  const pending = new Map<number, () => void>();
  const delays: number[] = [];
  const rollovers: string[] = [];
  const scheduler = createClinicMidnightScheduler({
    getNow: () => now,
    onMidnight: (capturedNow) => rollovers.push(capturedNow.toISOString()),
    scheduleTimeout: (callback, delayMs) => {
      nextHandle += 1;
      pending.set(nextHandle, callback);
      delays.push(delayMs);
      return nextHandle as unknown as ReturnType<typeof setTimeout>;
    },
    clearScheduledTimeout: (handle) => pending.delete(handle as unknown as number),
  });

  scheduler.schedule();
  scheduler.schedule();
  assert.equal(pending.size, 1);
  assert.equal(scheduler.hasScheduledTimer(), true);
  assert.equal(delays.at(-1), 1_000);

  const callback = [...pending.values()][0];
  pending.clear();
  now = atRiyadh('2026-07-17T00:00:00');
  callback();
  assert.deepEqual(rollovers, [now.toISOString()]);
  assert.equal(pending.size, 1);
  assert.equal(scheduler.hasScheduledTimer(), true);

  scheduler.clear();
  assert.equal(pending.size, 0);
  assert.equal(scheduler.hasScheduledTimer(), false);
});

test('dashboard clears the midnight scheduler on blur and effect cleanup', () => {
  const source = fs.readFileSync(new URL('../app/OperationsDashboardScreen.tsx', import.meta.url), 'utf8');
  const schedulerSource = fs.readFileSync(new URL('../app/dashboard/clinicMidnightRollover.ts', import.meta.url), 'utf8');
  assert.match(source, /addListener\?\.\('blur', scheduler\.clear\)/);
  assert.match(source, /return \(\) => \{[\s\S]*?scheduler\.clear\(\);/);
  assert.equal(source.match(/setInterval\s*\(/g)?.length, 2, 'One legacy refresh and one bounded visible-slot refresh only');
  assert.match(source, /if \(!enableManpowerCoverage\) return undefined/);
  assert.match(source, /dashboardFocusActiveRef\.current && AppState\.currentState === 'active'/);
  assert.match(source, /60_000/);
  assert.doesNotMatch(schedulerSource, /setInterval\s*\(/);
});

test('post-midnight load identity rejects a stale pre-midnight token', () => {
  const before = buildDashboardContext({ now: atRiyadh('2026-07-16T23:59:59') });
  const after = buildDashboardContext({ now: atRiyadh('2026-07-17T00:00:00') });
  const preMidnightToken = createDashboardLoadToken(0, before);
  const postMidnightToken = createDashboardLoadToken(preMidnightToken.id, after);
  assert.equal(isCurrentDashboardLoadToken(postMidnightToken, preMidnightToken), false);
  assert.equal(isCurrentDashboardLoadToken(postMidnightToken, postMidnightToken), true);
});

console.log(`Dashboard context smoke: ${passed}/${passed} passed`);
