import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { buildDashboardTimeContext } from '../app/dashboard/dashboardContext';
import {
  normalizeHomeRosterEmployeeId,
  resolveHomeRosterLink,
  type HomeCoverageDocument,
} from '../app/homeRosterLink';
import { buildRosterCacheScope } from '../app/rosterCacheScope';
import { normalizeRosterEmployeeId } from '../app/rosterIdentity';
import { isCoverageCode } from '../app/scheduleCodeContract';
import type { RosterItem } from '../app/useRoster';

let assertions = 0;

function check(condition: unknown, message: string) {
  assert.ok(condition, message);
  assertions += 1;
  console.log(`PASS ${message}`);
}

function item(overrides: Partial<RosterItem> = {}): RosterItem {
  return {
    id: 'ambulatory_A000123_2026_p5_2026-07-29',
    rosterType: 'ambulatory',
    employeeId: 'A000123',
    employeeIdNormalized: 'A000123',
    employeeName: 'TEST ORIENTEE',
    date: '2026-07-29',
    shiftCode: 'OFF',
    shiftType: 'OFF',
    shiftLabel: 'Off Duty',
    startTime: null,
    endTime: null,
    sourceFile: 'Production Shape.xlsx',
    uploadKey: 'ambulatory_2026_p5',
    ...overrides,
  };
}

function resolve(
  coverageDocuments: HomeCoverageDocument[],
  overrides: Partial<Parameters<typeof resolveHomeRosterLink>[0]> = {},
) {
  return resolveHomeRosterLink({
    employeeId: 'A000123',
    employeeName: 'TEST ORIENTEE',
    isOrientee: true,
    todayShift: item(),
    date: '2026-07-29',
    selectedShift: 'day',
    coverageDocuments,
    manualAssignments: [],
    ...overrides,
  });
}

const realShapeDay: HomeCoverageDocument[] = [
  {
    id: '2026-07-29_ambulatory',
    date: '2026-07-29',
    rosterType: 'ambulatory',
    orienteeStaff: [{
      employeeId: 'A000123',
      employeeIdNormalized: 'A000123',
      employeeName: 'TEST ORIENTEE',
      orienteeCode: 'OC44',
      rosterType: 'ambulatory',
      sourceRosterType: 'ambulatory',
      sourceSheetName: 'Ambulatory-ED-Tech',
      targetArea: 'cc',
      targetShift: 'day',
      trainerRosterType: 'cc',
      trainerShift: 'day',
      trainerNumber: '44',
      derivedTargetTrainerCode: 'D44',
    }],
  },
  {
    id: '2026-07-29_cc',
    date: '2026-07-29',
    rosterType: 'cc',
    coverageStaff: [{
      employeeId: '0044',
      employeeIdNormalized: '44',
      employeeName: 'TEST TRAINER DAY',
      rosterType: 'cc',
      area: 'cc',
      shift: 'day',
      shiftCode: 'D44',
    }],
  },
];

const day = resolve(realShapeDay);
check(day.displayShift?.shiftCode === 'OC44', 'Day orientee keeps the real roster code.');
check(day.displayShift?.shiftType === 'DAY_SHIFT', 'Day orientee projects to Day without entering coverage.');
check(day.displayShift?.startTime === '07:00' && day.displayShift?.endTime === '19:00', 'Day orientee receives the correct shift time.');
check(day.orienteeArea === 'cc', 'Day orientee shows the resolved target area.');
check(day.trainer?.name === 'TEST TRAINER DAY' && day.trainer.code === 'D44', 'Day orientee resolves the exact trainer.');

const realShapeNight: HomeCoverageDocument[] = [
  {
    id: '2026-07-29_ambulatory',
    date: '2026-07-29',
    rosterType: 'ambulatory',
    orienteeStaff: [{
      employeeId: 'A000123',
      employeeIdNormalized: 'A000123',
      employeeName: 'TEST ORIENTEE',
      orienteeCode: 'ONG5',
      rosterType: 'ambulatory',
      sourceRosterType: 'ambulatory',
      targetArea: 'gc',
      targetShift: 'night',
      trainerRosterType: 'gc',
      trainerShift: 'night',
      trainerNumber: '5',
      derivedTargetTrainerCode: 'N5',
    }],
  },
  {
    id: '2026-07-29_gc',
    date: '2026-07-29',
    rosterType: 'gc',
    coverageStaff: [{
      employeeId: '0005',
      employeeIdNormalized: '5',
      employeeName: 'TEST TRAINER NIGHT',
      rosterType: 'gc',
      area: 'gc',
      shift: 'night',
      shiftCode: 'N5',
    }],
  },
];

const night = resolve(realShapeNight, { selectedShift: 'night' });
check(night.displayShift?.shiftType === 'NIGHT_SHIFT', 'Night orientee projects to Night.');
check(night.displayShift?.startTime === '19:00' && night.displayShift?.endTime === '07:00', 'Night orientee receives the correct shift time.');
check(night.orienteeArea === 'gc', 'Cross-area orientee uses the target table area.');
check(night.trainer?.code === 'N5', 'Cross-area night orientee resolves the target-table trainer.');

const missing = resolve([realShapeDay[0]]);
check(missing.trainer?.status === 'not_found', 'Missing scheduled trainer produces a clear not-found state.');
check(missing.trainer?.expectedCode === 'D44', 'Missing trainer state preserves the expected exact code.');

const normalDay = item({
  employeeId: '001306',
  employeeIdNormalized: '1306',
  shiftCode: 'D12',
  shiftType: 'DAY_SHIFT',
  shiftLabel: 'D12 Critical Care Day Shift',
  rosterType: 'cc',
});
const normalNight = item({
  employeeId: '001307',
  employeeIdNormalized: '1307',
  shiftCode: 'N12',
  shiftType: 'NIGHT_SHIFT',
  shiftLabel: 'N12 Critical Care Night Shift',
  rosterType: 'cc',
});
const normalOff = item({
  employeeId: '001308',
  employeeIdNormalized: '1308',
  shiftCode: '',
  shiftType: 'OFF',
  shiftLabel: 'Off Duty',
  rosterType: 'cc',
});
check(resolveHomeRosterLink({
  employeeId: '1306',
  isOrientee: false,
  todayShift: normalDay,
  date: '2026-07-29',
  selectedShift: 'day',
  coverageDocuments: [],
}).displayShift === normalDay, 'Normal Day duty remains unchanged.');
check(resolveHomeRosterLink({
  employeeId: '1307',
  isOrientee: false,
  todayShift: normalNight,
  date: '2026-07-29',
  selectedShift: 'night',
  coverageDocuments: [],
}).displayShift === normalNight, 'Normal Night duty remains unchanged.');
check(resolveHomeRosterLink({
  employeeId: '1308',
  isOrientee: false,
  todayShift: normalOff,
  date: '2026-07-29',
  selectedShift: 'day',
  coverageDocuments: [],
}).displayShift === normalOff, 'A real Off duty remains Off.');

const trainerDay = {
  ...normalDay,
  employeeId: '0044',
  employeeIdNormalized: '44',
  employeeName: 'TEST TRAINER DAY',
  shiftCode: 'D44',
};
const trainerView = resolveHomeRosterLink({
  employeeId: '44',
  employeeName: 'TEST TRAINER DAY',
  isOrientee: false,
  todayShift: trainerDay,
  date: '2026-07-29',
  selectedShift: 'day',
  coverageDocuments: realShapeDay,
});
check(trainerView.trainees.length === 1 && trainerView.trainees[0].code === 'OC44', 'Trainer sees the correctly linked orientee.');

check(normalizeRosterEmployeeId('001306') === '1306', 'Numeric leading zeros normalize to the canonical staff ID.');
check(normalizeHomeRosterEmployeeId('A001306') === 'A001306', 'Letter-prefixed orientee ID preserves significant zeros.');
check(normalizeRosterEmployeeId('A-001306') === 'A001306', 'Roster punctuation normalizes consistently with import IDs.');
check(normalizeRosterEmployeeId('٠٠١٣٠٦') === '1306', 'Arabic digits normalize to the canonical numeric ID.');

const scopeBefore = buildRosterCacheScope(['ambulatory'], {
  ambulatory: { uploadKey: 'ambulatory_2026_p5', uploadedAtMs: 100 },
});
const scopeAfter = buildRosterCacheScope(['ambulatory'], {
  ambulatory: { uploadKey: 'ambulatory_2026_p5', uploadedAtMs: 200 },
});
check(scopeBefore !== scopeAfter, 'A newer upload for the same period changes the roster cache scope.');
check(scopeAfter.includes(':200'), 'The cache key carries authoritative upload freshness.');

const beforeSevenRiyadh = buildDashboardTimeContext(new Date('2026-07-28T22:30:00.000Z'));
check(
  beforeSevenRiyadh.currentSlot.dateKey === '2026-07-28' && beforeSevenRiyadh.currentSlot.shift === 'night',
  'Before 07:00 Riyadh uses the previous Night service date.',
);
const afterSevenRiyadh = buildDashboardTimeContext(new Date('2026-07-29T04:30:00.000Z'));
check(
  afterSevenRiyadh.currentSlot.dateKey === '2026-07-29' && afterSevenRiyadh.currentSlot.shift === 'day',
  'At 07:30 Riyadh the current roster slot is the new Day service date.',
);

check(isCoverageCode('OC44', {
  rosterType: 'ambulatory',
  sourceRosterType: 'ambulatory',
}) === false, 'Orientee projection does not make the orientee a coverage employee.');

const manual = resolveHomeRosterLink({
  employeeId: 'A000123',
  employeeName: 'TEST ORIENTEE',
  isOrientee: true,
  todayShift: item(),
  date: '2026-07-29',
  selectedShift: 'day',
  coverageDocuments: [
    ...realShapeDay,
    {
      id: '2026-07-29_cc_extra',
      coverageStaff: [{
        employeeId: '0099',
        employeeIdNormalized: '99',
        employeeName: 'TEST MANUAL TRAINER',
        rosterType: 'cc',
        area: 'cc',
        shift: 'day',
        shiftCode: 'D99',
      }],
    },
  ],
  manualAssignments: [{
    date: '2026-07-29',
    status: 'active',
    orienteeEmployeeIdNormalized: 'A000123',
    targetArea: 'cc',
    targetShift: 'day',
    trainerEmployeeIdNormalized: '99',
    trainerName: 'TEST MANUAL TRAINER',
    trainerShiftCode: 'D99',
  }],
});
check(manual.trainer?.status === 'manual' && manual.trainer.code === 'D99', 'Manual trainer assignment overrides automatic matching by employee ID.');

const projectRoot = path.resolve(__dirname, '..');
const homeSource = fs.readFileSync(path.join(projectRoot, 'app', 'HomeScreen.tsx'), 'utf8');
const rosterSource = fs.readFileSync(path.join(projectRoot, 'app', 'useRoster.ts'), 'utf8');
check(
  homeSource.includes('resolveHomeRosterLink({') && homeSource.includes('item={displayedTodayShift}'),
  'Rendered Home card uses the tested production resolver path.',
);
check(
  homeSource.includes('const activeHomeRosterLink = linkedDisplaySlot')
    && homeSource.includes('linkedDisplaySlot.date === homeTodaySnapshot.rosterSlot.date')
    && homeSource.includes('linkedDisplaySlot.shift === homeTodaySnapshot.rosterSlot.shift'),
  'Rendered Home link is gated to the live Home-visible date and Day/Night slot.',
);
check(
  homeSource.includes('orienteeTrainer={activeHomeRosterLink?.trainer}'),
  'Rendered Home card receives the tested trainer result only from the active live-slot link.',
);
check(
  homeSource.includes('const displayedTodayShift = activeHomeRosterLink?.displayShift || homeTodayShift;'),
  'Rendered Home shift and trainer link share the same live-slot gate.',
);
check(
  rosterSource.includes('return normalizeRosterEmployeeId(value);'),
  'Production useRoster uses the tested alphanumeric identity normalizer.',
);

console.log(`Home roster link smoke passed: ${assertions} assertions.`);
