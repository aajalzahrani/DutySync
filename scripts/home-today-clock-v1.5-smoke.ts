import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  getMillisecondsUntilNextHomeBoundary,
  resolveHomeTodaySnapshot,
} from '../app/home/homeTodayClock';
import type { RosterItem } from '../app/useRoster';

let checks = 0;
function check(condition: unknown, message: string) {
  assert.ok(condition, message);
  checks += 1;
  console.log(`PASS: ${message}`);
}

function atRiyadh(date: string, time: string) {
  return new Date(`${date}T${time}:00+03:00`);
}

function row(
  date: string,
  shiftCode: string,
  shiftType: RosterItem['shiftType'],
  startTime: string | null,
  endTime: string | null,
  extra: Partial<RosterItem> = {},
): RosterItem {
  return {
    id: `${date}_${shiftCode}_${shiftType}`,
    rosterType: 'cc',
    rosterSource: 'Critical Care',
    employeeId: '1234',
    employeeIdNormalized: '1234',
    employeeName: 'Test Employee',
    date,
    shiftCode,
    shiftType,
    shiftLabel: shiftCode,
    startTime,
    endTime,
    sourceDocId: 'schedule-test',
    uploadKey: 'schedule-test',
    scheduleSortTime: 100,
    ...extra,
  };
}

const previousDay = row('2026-08-19', 'D50', 'DAY_SHIFT', '07:00', '19:00');
const previousNight = row('2026-08-19', 'N50', 'NIGHT_SHIFT', '19:00', '07:00');
const currentDay = row('2026-08-20', 'D51', 'DAY_SHIFT', '07:00', '19:00');
const currentNight = row('2026-08-20', 'N51', 'NIGHT_SHIFT', '19:00', '07:00');
const nextDay = row('2026-08-21', 'D52', 'DAY_SHIFT', '07:00', '19:00');
const offDay = row('2026-08-22', 'OFF', 'OFF', null, null);
const leaveDay = row('2026-08-23', 'AL', 'VACATION', null, null);

{
  const snapshot = resolveHomeTodaySnapshot(
    [previousDay, currentDay, nextDay, offDay, leaveDay],
    atRiyadh('2026-08-20', '06:44'),
  );
  check(snapshot.calendarDateKey === '2026-08-20', '06:44 uses the Riyadh calendar date, not the prior operational service date.');
  check(snapshot.todayShift?.id === currentDay.id, '06:44 without an active previous Night shows the current calendar-day duty.');
  check(snapshot.todayShift?.id !== previousDay.id, '06:44 never falls back to the previous calendar-day Day shift.');
  check(snapshot.rosterSlot.date === '2026-08-20' && snapshot.rosterSlot.shift === 'DAY', 'Trainer/trainee lookup follows the displayed current-day Day duty.');
  check(snapshot.nextShift?.id === nextDay.id, 'Next Duty does not duplicate the shift already promoted into Today at 06:44.');
  check(snapshot.nextOff?.id === offDay.id, 'Nearest Off remains calendar-date aware after the live clock correction.');
  check(snapshot.nextVacation?.id === leaveDay.id, 'Nearest Leave remains calendar-date aware after the live clock correction.');
}

{
  const snapshot = resolveHomeTodaySnapshot(
    [previousNight, currentDay, nextDay],
    atRiyadh('2026-08-20', '00:01'),
  );
  check(snapshot.calendarDateKey === '2026-08-20', 'Midnight rolls the Home calendar date immediately.');
  check(snapshot.todayShift?.id === previousNight.id, 'An actually active overnight Night shift is preserved across midnight.');
  check(snapshot.isOvernightCarry === true, 'Active previous-date Night duty is explicitly marked as an overnight carry.');
  check(snapshot.rosterSlot.date === '2026-08-19' && snapshot.rosterSlot.shift === 'NIGHT', 'Overnight trainer/trainee coverage keeps the Night service slot.');
  check(/Aug 20, 2026/.test(snapshot.calendarDateLabel), 'Hero date label shows the new Riyadh calendar date during an overnight shift.');
  check(snapshot.nextShift?.id === currentDay.id, 'Overnight shift points Next Duty to the current calendar-day duty.');
}

{
  const snapshot = resolveHomeTodaySnapshot(
    [previousNight, currentDay, currentNight, nextDay],
    atRiyadh('2026-08-20', '07:00'),
  );
  check(snapshot.todayShift?.id === currentDay.id, '07:00 switches Home from overnight duty to the current Day slot exactly at boundary.');
  check(snapshot.isOvernightCarry === false, '07:00 clears the overnight carry marker.');
  check(snapshot.nextShift?.id === currentNight.id, '07:00 resolves the same-date Night duty as Next Duty when present.');
}

{
  const snapshot = resolveHomeTodaySnapshot(
    [currentDay, currentNight, nextDay],
    atRiyadh('2026-08-20', '18:59'),
  );
  check(snapshot.todayShift?.id === currentDay.id, '18:59 remains on the Day slot.');
}

{
  const snapshot = resolveHomeTodaySnapshot(
    [currentDay, currentNight, nextDay],
    atRiyadh('2026-08-20', '19:00'),
  );
  check(snapshot.todayShift?.id === currentNight.id, '19:00 switches Home to the current Night slot exactly at boundary.');
  check(snapshot.rosterSlot.shift === 'NIGHT', '19:00 trainer/trainee lookup follows the Night slot.');
  check(snapshot.nextShift?.id === nextDay.id, '19:00 Next Duty advances beyond the active Night duty.');
}

{
  const snapshot = resolveHomeTodaySnapshot(
    [currentNight, nextDay],
    atRiyadh('2026-08-20', '23:59'),
  );
  check(snapshot.todayShift?.id === currentNight.id, '23:59 keeps the current-date Night shift.');
}

{
  const currentDateNightOnly = resolveHomeTodaySnapshot(
    [currentNight, nextDay],
    atRiyadh('2026-08-20', '06:44'),
  );
  check(currentDateNightOnly.todayShift?.id === currentNight.id, 'Before 07:00 with no active previous Night, a Night-only duty scheduled for today is shown as Today.');
  check(currentDateNightOnly.isOvernightCarry === false, 'A future same-date Night duty is not mislabeled as an overnight carry.');
  check(currentDateNightOnly.rosterSlot.date === '2026-08-20' && currentDateNightOnly.rosterSlot.shift === 'NIGHT', 'Night-only Today uses the correct future same-date trainer/trainee slot.');
}

{
  const beforeSeven = getMillisecondsUntilNextHomeBoundary(atRiyadh('2026-08-20', '06:44'));
  const beforeNineteen = getMillisecondsUntilNextHomeBoundary(atRiyadh('2026-08-20', '18:59'));
  const beforeMidnight = getMillisecondsUntilNextHomeBoundary(atRiyadh('2026-08-20', '23:59'));
  check(beforeSeven > 15 * 60_000 && beforeSeven < 17 * 60_000, 'Home clock schedules the next reevaluation at the 07:00 Riyadh boundary.');
  check(beforeNineteen > 60_000 && beforeNineteen < 2 * 60_000, 'Home clock schedules the next reevaluation at the 19:00 Riyadh boundary.');
  check(beforeMidnight > 60_000 && beforeMidnight < 2 * 60_000, 'Home clock schedules the next reevaluation at Riyadh midnight.');
}

const root = process.cwd();
const homeSource = fs.readFileSync(path.join(root, 'app', 'HomeScreen.tsx'), 'utf8');
const clockSource = fs.readFileSync(path.join(root, 'app', 'home', 'homeTodayClock.ts'), 'utf8');

check(homeSource.includes('resolveHomeTodaySnapshot(homeTimeline, homeClockNow)'), 'Home derives its visible Today state from the live Riyadh Home clock.');
check(homeSource.includes('getMillisecondsUntilNextHomeBoundary(now)'), 'Home schedules boundary-only reevaluation without polling Firestore.');
check(homeSource.includes("navigation?.addListener?.('focus', syncHomeClock)"), 'Home refreshes its clock on navigation focus.');
check(homeSource.includes("if (state === 'active') syncHomeClock();"), 'Home refreshes its clock after returning from background.');
check(homeSource.includes('calendarDateLabel={homeTodaySnapshot.calendarDateLabel}'), 'Hero receives a Riyadh calendar-date label independent of the roster service date.');
check(/<Text style=\{s\.heroDate\}[^>]*>\{calendarDateLabel\}<\/Text>/.test(homeSource), 'Hero renders the live calendar date rather than item.date.');
check(homeSource.includes("const shiftInfo = getHomeShiftInfo('this');"), 'Load Stats retains the original operational current-slot clock.');
check(homeSource.includes('const shiftInfo = homeTodaySnapshot.rosterSlot;'), 'Trainer/trainee resolution follows the Home-visible duty slot.');
check(homeSource.includes('todayShift: homeTodayShift'), 'Home roster linking receives the live Home-visible shift.');
check(homeSource.includes('item={homeTodaySnapshot.nextShift}'), 'Next Duty follows the same live Home clock and cannot remain stale across boundaries.');
check(!/firebase|firestore|getDoc|getDocs|onSnapshot|collection\(/i.test(clockSource), 'Home Today Clock helper adds zero Firebase/Firestore operations.');
check(!clockSource.includes('setInterval'), 'Home Today Clock uses exact boundaries rather than a recurring polling interval.');
check(clockSource.includes("timeZone: HOME_TIMEZONE") && clockSource.includes("'Asia/Riyadh'"), 'Home date and greeting are explicitly anchored to Asia/Riyadh.');

console.log(`PASS: Home Today Clock v1.5 smoke (${checks} assertions).`);
