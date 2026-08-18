import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(__dirname, '..');
let passed = 0;

function read(relativePath: string) {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

function git(args: string[]) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' });
}

function test(name: string, run: () => void) {
  run();
  passed += 1;
  console.log(`PASS ${name}`);
}

const app = read('App.tsx');
const rosterUploads = read('app/currentRosterUploads.ts');
const calendar = read('app/useRosterCalendar.ts');
const publishedCalendar = read('app/schedulingPublishedCalendar.ts');
const bookings = read('app/BookingsScreen.tsx');
const dashboard = read('app/OperationsDashboardScreen.tsx');
const swap = read('app/SwapRequestScreen.tsx');
const employees = read('app/useEmployees.ts');

test('startup begins the force-update check before cached-user revalidation settles', () => {
  const promiseStart = app.indexOf('const forceUpdatePromise =');
  const revalidationStart = app.indexOf('await revalidateCachedUser(parsedUser)', promiseStart);
  const promiseAwait = app.indexOf('const updateState = await forceUpdatePromise', revalidationStart);
  assert.ok(promiseStart >= 0);
  assert.ok(revalidationStart > promiseStart);
  assert.ok(promiseAwait > revalidationStart);
});

test('startup keeps access revalidation, forced-update blocking, and final loading cleanup', () => {
  assert.match(app, /if \(revoked \|\| !refreshedUser\)/);
  assert.match(app, /if \(mounted && updateState\?\.required\) \{\s*setForceUpdateState\(updateState\)/);
  assert.match(app, /finally \{\s*if \(mounted\) setBooting\(false\)/);
});

test('roster top-level and historical authoritative reads start in the same wave', () => {
  const topStart = rosterUploads.indexOf('const topLevelPromise = Promise.all');
  const historicalStart = rosterUploads.indexOf('const historicalPromise = Promise.all');
  const combinedAwait = rosterUploads.indexOf("const [{ topLevelSnaps, latestSnaps }, historicalSnaps] = await Promise.all");
  assert.ok(topStart >= 0);
  assert.ok(historicalStart > topStart);
  assert.ok(combinedAwait > historicalStart);
});

test('latest roster recovery remains dependent on validated top-level metadata', () => {
  assert.match(rosterUploads, /const topLevelAndLatestPromise = topLevelPromise\.then\(async \(topLevelSnaps\) =>/);
  assert.match(rosterUploads, /parseUploadKey\(uploadKey\)/);
  assert.match(rosterUploads, /parsed\.rosterType !== rosterType/);
  assert.match(rosterUploads, /Promise\.all\(latestRefs\.map\(\(ref\) => getDoc\(ref\)\)\)/);
});

test('roster current, next, and previous period discovery remains present', () => {
  assert.match(rosterUploads, /const periodKeys = \[currentPeriod, nextPeriod, previousPeriod\]/);
  assert.match(rosterUploads, /pickBestMeta\(rosterType, byType\.get\(rosterType\) \|\| \[\], todayIso\)/);
});

test('published and legacy calendar discovery execute concurrently', () => {
  assert.match(calendar, /const \[publishedSchedule, currentUploads\] = await Promise\.all\(\[/);
  assert.match(calendar, /loadPublishedSchedulingCalendar\(/);
  assert.match(calendar, /loadCurrentRosterUploads\(new Date\(range\.startIso\)\)/);
  assert.match(calendar, /if \(loadSequence !== loadSequenceRef\.current\) return/);
});

test('published calendar remains an authoritative paged pointer and projection reader', () => {
  assert.match(publishedCalendar, /collection\(db, 'scheduleActivePeriods'\)/);
  assert.match(publishedCalendar, /doc\(db, 'scheduleVersions'/);
  assert.match(publishedCalendar, /schedulingEmployeeProjectionId\(employeeId\)/);
  assert.equal(git(['diff', '--', 'app/schedulingPublishedCalendar.ts']).trim(), '');
});

test('line-manager policy and authoritative scope resolve together', () => {
  assert.match(bookings, /const requestPolicyPromise = loadRequestPolicyForBookingPeriods\(\)/);
  assert.match(bookings, /const \[loadedRequestPolicy, managedEmployeeIds\] = await Promise\.all\(\[\s*requestPolicyPromise,\s*loadManagedEmployeeIds\(user, true\)/);
});

test('line-manager employee and booking reads share one post-scope wave', () => {
  assert.match(bookings, /const \[employeeSnaps, bookingSnaps\] = await Promise\.all\(\[/);
  assert.match(bookings, /collection\(db, 'employees'\), where\('employeeId', 'in', ids\), limit\(40\)/);
  assert.match(bookings, /collection\(db, 'bookings'\), where\('employeeId', 'in', ids\), limit\(80\)/);
  assert.match(bookings, /\.slice\(0, 160\)/);
});

test('owner-operation and employee booking query bounds remain unchanged', () => {
  assert.match(bookings, /collection\(db, 'employees'\), where\('isActive', '==', true\), limit\(700\)/);
  assert.match(bookings, /collection\(db, 'bookings'\), limit\(120\)/);
  assert.match(bookings, /collection\(db, 'bookings'\), where\('employeeId', '==', ownEmployeeId\), limit\(40\)/);
  assert.match(bookings, /collection\(db, 'employees'\), where\('employeeId', '==', ownEmployeeId\), limit\(1\)/);
});

test('dashboard request snapshot joins existing light and full enrichment waves', () => {
  assert.match(dashboard, /const \[loadStatsSnapshot, eventImpactsByDate, baseCoverageDocsByDate, liveRequestsSnapshot\] = await Promise\.all\(\[/);
  assert.match(dashboard, /const \[loadStatsSnapshot, eventImpactsByDate, liveRequestsSnapshot\] = await Promise\.all\(\[/);
  assert.match(dashboard, /loadLiveRequestsSnapshot\(usableCachedSummary\.requestsSnapshot\)/);
  assert.match(dashboard, /loadDashboardImpactMap\(eventDates\)/);
});

test('dashboard keeps live requests authoritative instead of trusting summary data alone', () => {
  assert.match(dashboard, /async function loadLiveRequestsSnapshot/);
  assert.match(dashboard, /requestsSnapshot:\s*liveRequestsSnapshot/);
  assert.doesNotMatch(dashboard, /const liveRequestsSnapshot = usableCachedSummary\.requestsSnapshot/);
});

test('Smart swap mode supplies local rows and therefore attaches no employee listener', () => {
  assert.match(swap, /mode === 'smart' \? \[\] : undefined/);
  assert.match(swap, /useEmployees\(true, employeeRowsOverride\)/);
  assert.match(employees, /if \(localRows\) \{[\s\S]*?return undefined;[\s\S]*?const q = activeOnly/);
});

test('Manual swap mode retains the existing authoritative employee listener', () => {
  assert.match(swap, /mode === 'smart' \? \[\] : undefined/);
  assert.match(employees, /onSnapshot\(q, snap =>/);
});

test('swap mode changes retain the authoritative requester schedule refresh', () => {
  assert.match(swap, /\}, \[demo, mode, user\?\.employeeId, yourDateTxt\]\);/);
  assert.match(swap, /if \(snapshot\.shiftType\) \{\s*setYourShiftType\(snapshot\.shiftType\);\s*if \(mode === 'smart'\) setColleagueShiftType\(snapshot\.shiftType\)/);
});

test('final swap submission continues through the protected decision service', () => {
  assert.match(swap, /import \{ createSwapRequest \} from '\.\/swapDecisionService'/);
  assert.match(swap, /const result = await createSwapRequest\(\{/);
});

test('Sprint 1 adds no Firestore write or listener operation', () => {
  const diff = git([
    'diff', '--unified=0', '--',
    'App.tsx',
    'app/currentRosterUploads.ts',
    'app/useRosterCalendar.ts',
    'app/BookingsScreen.tsx',
    'app/OperationsDashboardScreen.tsx',
    'app/SwapRequestScreen.tsx',
  ]);
  const additions = diff.split(/\r?\n/).filter((line) => line.startsWith('+') && !line.startsWith('+++')).join('\n');
  assert.doesNotMatch(additions, /\b(?:setDoc|addDoc|updateDoc|deleteDoc|writeBatch|runTransaction|onSnapshot)\s*\(/);
});

test('protected configuration and backend files have no working-tree diff', () => {
  const protectedDiff = git([
    'diff', '--name-only', '--',
    'app.json', 'app.config.js', 'app.config.ts', 'eas.json',
    'package.json', 'package-lock.json', 'firebase.json',
    'firestore.rules', 'firestore.indexes.json', 'functions', 'android', 'ios',
  ]).trim();
  assert.equal(protectedDiff, '');
});

test('the production change set is limited to approved Sprint 1 files', () => {
  const approved = new Set([
    'App.tsx',
    'app/BookingsScreen.tsx',
    'app/OperationsDashboardScreen.tsx',
    'app/SwapRequestScreen.tsx',
    'app/currentRosterUploads.ts',
    'app/useRosterCalendar.ts',
    'scripts/orientee-schedule-calendar-smoke.ts',
  ]);
  const changed = git(['diff', '--name-only']).trim().split(/\r?\n/).filter(Boolean);
  assert.deepEqual(new Set(changed), approved);
  assert.ok(fs.existsSync(path.join(ROOT, 'scripts/performance-sprint1-authoritative-path-smoke.ts')));
});

console.log(`Performance Sprint 1 authoritative-path smoke passed: ${passed} assertions.`);
