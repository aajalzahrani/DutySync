import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  buildEducationMatchedOrienteesByStaffKey,
  educationOrienteeKeyForEntry,
  getMatchedEducationOrienteesForMember,
} from '../app/educationOperations/educationTrainerDomain';
import { coverageStaffKey } from '../app/dashboard/coverage/coverageSelectors';
import type {
  OnDutyStaffMember,
  OrienteeManualAssignment,
  OrienteeStaffMember,
  SelectedCoverageTile,
} from '../app/dashboard/coverage/coverageTypes';

const root = process.cwd();
const screen = fs.readFileSync(path.join(root, 'app', 'OperationsDashboardScreen.tsx'), 'utf8');

function count(source: string, needle: string) {
  return source.split(needle).length - 1;
}

function normalize(entries: OrienteeStaffMember[]) {
  return entries.map((entry) => ({
    employeeName: entry.employeeName,
    orienteeCode: entry.orienteeCode,
    trainerNumber: entry.trainerNumber || '',
  }));
}

function compareProjection(
  label: string,
  members: OnDutyStaffMember[],
  tile: SelectedCoverageTile,
  orientees: OrienteeStaffMember[],
  assignments: OrienteeManualAssignment[],
) {
  const batch = buildEducationMatchedOrienteesByStaffKey(
    members,
    tile.area,
    orientees,
    tile.shift,
    assignments,
    tile,
  );

  for (const member of members) {
    const legacy = getMatchedEducationOrienteesForMember(
      member,
      tile.area,
      orientees,
      tile.shift,
      assignments,
      tile,
    );
    const optimized = batch.get(coverageStaffKey(member)) || [];
    assert.deepEqual(normalize(optimized), normalize(legacy), `${label}: ${member.employeeName}`);
  }
}

const date = '2026-09-09';
const trainer1: OnDutyStaffMember = {
  employeeId: '1001',
  employeeIdNormalized: '1001',
  employeeName: 'Trainer One',
  rosterType: 'cc',
  area: 'cc',
  category: 'cc',
  shift: 'day',
  shiftCode: 'D1',
  date,
};
const trainer2: OnDutyStaffMember = {
  employeeId: '1002',
  employeeIdNormalized: '1002',
  employeeName: 'Trainer Two',
  rosterType: 'cc',
  area: 'cc',
  category: 'cc',
  shift: 'day',
  shiftCode: 'D2',
  date,
};
const orientee: OrienteeStaffMember = {
  employeeId: '2001',
  employeeIdNormalized: '2001',
  employeeName: 'Trainee One',
  orienteeCode: 'OC1',
  shiftCode: 'OC1',
  sourceRosterType: 'cc',
  sourceShift: 'day',
  targetArea: 'cc',
  targetShift: 'day',
  derivedTargetTrainerCode: 'D1',
  trainerNumber: '1',
};

function makeTile(members: OnDutyStaffMember[]): SelectedCoverageTile {
  return {
    title: 'CC Day',
    area: 'cc',
    shift: 'day',
    value: members.length,
    ideal: 1,
    date,
    staff: members,
    allShiftStaff: members,
    orienteeStaff: [orientee],
    coverageDay: {
      date,
      activeShift: 'day',
      onDutyStaffDay: members,
      onDutyStaffNight: [],
      coverageStaff: [],
      orienteeStaff: [orientee],
    } as any,
  };
}

const baseMembers = [trainer1, trainer2];
const baseTile = makeTile(baseMembers);
compareProjection('automatic unique match parity', baseMembers, baseTile, [orientee], []);

const manualAssignment: OrienteeManualAssignment = {
  date,
  status: 'active',
  orienteeKey: educationOrienteeKeyForEntry(orientee, baseTile),
  orienteeName: orientee.employeeName,
  orienteeCode: orientee.orienteeCode,
  orienteeEmployeeIdNormalized: orientee.employeeIdNormalized,
  sourceArea: 'cc',
  targetArea: 'cc',
  targetShift: 'day',
  trainerEmployeeIdNormalized: trainer2.employeeIdNormalized,
  trainerName: trainer2.employeeName,
  trainerShiftCode: trainer2.shiftCode,
};
compareProjection('manual override parity', baseMembers, baseTile, [orientee], [manualAssignment]);

const ambiguousTrainer: OnDutyStaffMember = {
  ...trainer1,
  employeeId: '1003',
  employeeIdNormalized: '1003',
  employeeName: 'Trainer Three',
};
const ambiguousMembers = [trainer1, ambiguousTrainer, trainer2];
compareProjection('ambiguous automatic match parity', ambiguousMembers, makeTile(ambiguousMembers), [orientee], []);

const excludedMembers = [{ ...trainer1, isExcluded: true }, trainer2];
compareProjection('excluded trainer parity', excludedMembers, makeTile(excludedMembers), [orientee], []);

assert.match(screen, /buildEducationMatchedOrienteesByStaffKey\(/, 'Dashboard uses one batch trainer/orientee projection.');
assert.match(screen, /renderItem=\{renderStaffMember\}/, 'Staff FlatList uses a stable renderItem callback.');
assert.match(screen, /keyExtractor=\{staffListKeyExtractor\}/, 'Staff FlatList uses a stable keyExtractor callback.');
assert.match(screen, /initialNumToRender=\{staffInitialNumToRender\}/, 'Initial staff rendering is viewport-bounded instead of hard-coded to 40.');
assert.match(screen, /maxToRenderPerBatch=\{staffMaxToRenderPerBatch\}/, 'Staff render batches are bounded.');
assert.match(screen, /windowSize=\{9\}/, 'Staff virtualization window is reduced from the legacy oversized value.');
assert.doesNotMatch(screen, /initialNumToRender=\{40\}/, 'Legacy 40-row initial render is removed.');
assert.doesNotMatch(screen, /maxToRenderPerBatch=\{40\}/, 'Legacy 40-row batch render is removed.');
assert.doesNotMatch(screen, /windowSize=\{21\}/, 'Legacy oversized staff window is removed.');
assert.doesNotMatch(screen, /getMatchedOrienteesForMember\(member/, 'Row render no longer recomputes all trainer matches per employee.');

// Firestore/query and write-site counts must remain exactly unchanged by Wave A.
const authorizedStart=screen.indexOf('if (requiresAuthorizedCoverage && !demo) {');
const authorizedEnd=screen.indexOf('const authoritativeLoadStatsPromise',authorizedStart);
assert.ok(authorizedStart>0&&authorizedEnd>authorizedStart,'R3 authorized load is isolated before all legacy fallbacks');
const authorizedRead=screen.slice(authorizedStart,authorizedEnd);
assert.equal(count(authorizedRead,'getDoc('),1,'R3 uses one existing coverage-settings read only on metadata refresh');
assert.equal(count(screen.slice(0,authorizedStart)+screen.slice(authorizedEnd), 'getDoc('), 5, 'All five original point-read sites remain unchanged outside the reviewed authorized branch.');
assert.match(authorizedRead,
  /const cachedAuxiliary = authorizedAuxiliaryRef\.current\?\.contextKey === contextKey\s*&& !loadStatsRefreshOptions\?\.authoritative\s*\? authorizedAuxiliaryRef\.current : null;/,
  'Cached metadata reuse is scoped to the same dashboard context and excludes authoritative Load Stats refreshes');
assert.match(authorizedRead,
  /const useCachedAuxiliary = cachedAuxiliary && priorProjection\?\.rosterVersion === projection\.rosterVersion;\s*if \(useCachedAuxiliary\) \{\s*const \{ settings, scheduleStatus, onCall \} = cachedAuxiliary;/,
  'Event revisions reuse scoped metadata only for the same roster version');
const reuseStart = authorizedRead.indexOf('if (useCachedAuxiliary) {');
const reuseEnd = authorizedRead.indexOf('} else {', reuseStart);
assert.ok(reuseStart >= 0 && reuseEnd > reuseStart,
  'Cached metadata reuse must retain a separate fallback read branch');
assert.equal(count(authorizedRead.slice(reuseStart, reuseEnd), 'getDoc('), 0,
  'Reusing verified metadata cannot issue a redundant settings point-read');
assert.equal(count(authorizedRead,'getDocs('),0,'Authorized Dashboard never reads raw global Event/Booking queries');
assert.equal(count(screen, 'getDocs('), 2, 'Dashboard getDocs call-site count unchanged.');
assert.equal(count(screen, 'onSnapshot('), 2, 'Dashboard onSnapshot call-site count unchanged.');
assert.equal(count(screen, 'collection(db,'), 3, 'Dashboard collection query-site count unchanged.');
assert.equal(count(screen, 'setDoc('), 1, 'Dashboard setDoc call-site count unchanged.');
assert.equal(count(screen, 'createOperationalShiftEvent({'), 1, 'Atomic quick Code Change path remains present exactly once.');
assert.equal(count(screen, 'loadOrienteeManualAssignmentsForDate('), 1, 'Manual trainee assignment read path count unchanged.');

console.log('PASS: Dashboard Staff Grid Performance Wave A regression');
